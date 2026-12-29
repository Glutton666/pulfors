package expo.modules.roomlink

import java.io.BufferedInputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.EOFException
import java.io.File
import java.io.IOException
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread

/**
 * Phone-to-phone link over the local network, with no server.
 * Frame: 4-byte big-endian length, 1-byte type, payload. RoomLinkCore.swift
 * speaks the same protocol; change both together.
 */
internal class RoomLinkCore(private val emit: (String, Map<String, Any>) -> Unit) {
  companion object {
    const val TEXT = 1
    const val PING = 2
    const val PONG = 3
    const val FILE = 4
    const val MAX_TEXT = 1024 * 1024
    private const val MAX_PEERS = 16
    private const val MAX_SOCKETS = 48
    private const val QUIET_LIMIT_MS = 6000
    private const val PING_BURST = 20
    private const val PING_BURST_GAP_MS = 20L
    private const val PING_GAP_MS = 500L
    private const val CLOCK_SAMPLES = 60
    fun nowMs(): Double = System.nanoTime() / 1e6
  }

  /** One control connection. Text leaves on its own thread so a stalled phone holds up nobody. */
  private inner class Link(val socket: Socket) {
    val id: String = UUID.randomUUID().toString()
    val input = DataInputStream(BufferedInputStream(socket.getInputStream()))
    private val output = DataOutputStream(socket.getOutputStream())
    private val sender = ThreadPoolExecutor(1, 1, 0, TimeUnit.SECONDS, LinkedBlockingQueue(512)) { task ->
      Thread(task, "room-link-send").apply { isDaemon = true }
    }

    fun write(type: Int, payload: ByteArray) = synchronized(output) {
      val frame = java.nio.ByteBuffer.allocate(5 + payload.size)
      frame.putInt(payload.size).put(type.toByte()).put(payload)
      output.write(frame.array())
      output.flush()
    }

    /** The reading is taken last, so waiting for the writer does not count as travel. */
    fun writeTimed(type: Int, echoed: Double?) = synchronized(output) {
      val frame = java.nio.ByteBuffer.allocate(if (echoed == null) 13 else 21)
      frame.putInt(frame.capacity() - 5).put(type.toByte())
      echoed?.let { frame.putDouble(it) }
      frame.putDouble(nowMs())
      output.write(frame.array())
      output.flush()
    }

    fun send(text: String): Boolean {
      val payload = text.toByteArray(Charsets.UTF_8)
      if (payload.size > MAX_TEXT) return false
      return try {
        sender.execute { try { write(TEXT, payload) } catch (_: IOException) { close() } }
        true
      } catch (_: RejectedExecutionException) { close(); false }
    }

    fun close() {
      sender.shutdownNow()
      try { socket.close() } catch (_: IOException) {}
    }
  }

  private class Frame(val type: Int, val payload: ByteArray)
  private fun DataInputStream.readFrame(): Frame {
    val size = readInt()
    val type = readUnsignedByte()
    if (size < 0 || size > MAX_TEXT || (type != TEXT && size > 1024)) throw IOException("Bad frame")
    return Frame(type, ByteArray(size).also { readFully(it) })
  }
  private fun prepare(socket: Socket) {
    socket.tcpNoDelay = true
    socket.soTimeout = QUIET_LIMIT_MS
  }

  // Host side

  private inner class Host(val server: ServerSocket) {
    val token: String = UUID.randomUUID().toString()
    val peers = ConcurrentHashMap<String, Link>()
    val files = ConcurrentHashMap<String, String>()
    val open: MutableSet<Socket> = ConcurrentHashMap.newKeySet()
    val sockets = AtomicInteger()
  }
  @Volatile private var host: Host? = null

  /** Opens the room on the first free port and returns its index. */
  @Synchronized fun startHost(ports: List<Int>): Map<String, Any> {
    stopHost()
    var failure: IOException? = null
    for ((index, port) in ports.withIndex()) {
      val server = ServerSocket()
      try {
        server.reuseAddress = true
        server.bind(InetSocketAddress(port), 16)
      } catch (error: IOException) {
        server.close(); failure = error; continue
      }
      val room = Host(server)
      host = room
      thread(name = "room-link-accept", isDaemon = true) { accept(room) }
      return mapOf("portIndex" to index, "token" to room.token)
    }
    throw failure ?: IOException("No port")
  }

  @Synchronized fun stopHost() {
    val room = host ?: return
    host = null
    try { room.server.close() } catch (_: IOException) {}
    room.peers.values.forEach { it.close() }
    room.open.forEach { try { it.close() } catch (_: IOException) {} }
  }

  fun offerFile(id: String, path: String) { host?.files?.set(id, path) }
  fun withdrawFile(id: String) { host?.files?.remove(id) }
  fun sendToPeer(peerId: String, text: String): Boolean = host?.peers?.get(peerId)?.send(text) ?: false
  fun dropPeer(peerId: String) { host?.peers?.get(peerId)?.close() }

  private fun accept(room: Host) {
    while (host === room) {
      val socket = try { room.server.accept() } catch (_: IOException) {
        if (room.server.isClosed) return
        try { Thread.sleep(50) } catch (_: InterruptedException) { return }
        continue
      }
      if (room.sockets.incrementAndGet() > MAX_SOCKETS) {
        room.sockets.decrementAndGet()
        try { socket.close() } catch (_: IOException) {}
        continue
      }
      room.open.add(socket)
      thread(name = "room-link-peer", isDaemon = true) {
        try { prepare(socket); serve(room, socket) } catch (_: Exception) {} finally {
          room.open.remove(socket)
          room.sockets.decrementAndGet()
          try { socket.close() } catch (_: IOException) {}
        }
      }
    }
  }

  private fun serve(room: Host, socket: Socket) {
    val link = Link(socket)
    val first = link.input.readFrame()
    if (first.type == FILE) return serveFile(room, socket, String(first.payload, Charsets.UTF_8))
    if (room.peers.size >= MAX_PEERS || host !== room) { link.close(); return }
    room.peers[link.id] = link
    try {
      emit("peerOpen", mapOf("peerId" to link.id))
      var frame = first
      while (true) {
        when (frame.type) {
          PING -> link.writeTimed(PONG, java.nio.ByteBuffer.wrap(frame.payload).double)
          TEXT -> emit("peerText", mapOf("peerId" to link.id, "text" to String(frame.payload, Charsets.UTF_8)))
          else -> throw IOException("Bad frame")
        }
        frame = link.input.readFrame()
      }
    } finally {
      link.close()
      room.peers.remove(link.id)
      if (host === room) emit("peerClosed", mapOf("peerId" to link.id))
    }
  }

  private fun serveFile(room: Host, socket: Socket, request: String) {
    val output = DataOutputStream(socket.getOutputStream())
    val parts = request.split('\n')
    val file = if (parts.size == 2 && parts[0] == room.token) room.files[parts[1]]?.let { File(it) } else null
    if (file == null || !file.isFile) { output.writeLong(-1); output.flush(); return }
    file.inputStream().use { source ->
      output.writeLong(file.length())
      source.copyTo(output, 64 * 1024)
      output.flush()
    }
    // Let the last bytes arrive before the socket closes.
    socket.shutdownOutput()
    try { socket.getInputStream().read() } catch (_: IOException) {}
  }

  // Member side

  private class ClockSample(val rtt: Double, val offset: Double)
  private inner class Joined(val link: Link) {
    val samples = ArrayDeque<ClockSample>()
  }
  @Volatile private var joined: Joined? = null
  private val joinEpoch = AtomicInteger()
  private val downloads = ConcurrentHashMap<String, Socket>()

  private fun open(address: String, port: Int, timeoutMs: Int, sockets: List<() -> Socket>): Socket {
    var failure: Exception? = null
    for (create in sockets) {
      var socket: Socket? = null
      try {
        socket = create()
        socket.connect(InetSocketAddress(address, port), timeoutMs)
        prepare(socket)
        return socket
      } catch (error: Exception) {
        failure = error
        try { socket?.close() } catch (_: IOException) {}
      }
    }
    throw IOException("Could not reach the room", failure)
  }

  /** Blocks until connected. Each entry of `sockets` is one network to try. */
  fun join(address: String, port: Int, timeoutMs: Int, sockets: List<() -> Socket> = listOf({ Socket() })) {
    leave()
    val epoch = joinEpoch.get()
    val member = Joined(Link(open(address, port, timeoutMs, sockets)))
    synchronized(this) {
      if (epoch != joinEpoch.get()) { member.link.close(); throw IOException("Cancelled") }
      joined = member
    }
    thread(name = "room-link-read", isDaemon = true) { read(member) }
    thread(name = "room-link-ping", isDaemon = true) { ping(member) }
  }

  fun leave() {
    joinEpoch.incrementAndGet()
    val member = synchronized(this) { joined.also { joined = null } }
    member?.link?.close()
    downloads.values.forEach { try { it.close() } catch (_: IOException) {} }
  }

  fun sendToHost(text: String): Boolean = joined?.link?.send(text) ?: false

  private fun read(member: Joined) {
    try {
      while (true) {
        val frame = member.link.input.readFrame()
        val arrived = nowMs()
        when (frame.type) {
          PONG -> {
            val times = java.nio.ByteBuffer.wrap(frame.payload)
            val sent = times.double
            val hostAt = times.double
            synchronized(member.samples) {
              member.samples.addLast(ClockSample(arrived - sent, hostAt - (sent + arrived) / 2))
              while (member.samples.size > CLOCK_SAMPLES) member.samples.removeFirst()
            }
          }
          TEXT -> if (joined === member) emit("hostText", mapOf("text" to String(frame.payload, Charsets.UTF_8)))
          else -> throw IOException("Bad frame")
        }
      }
    } catch (_: Exception) {
    } finally {
      member.link.close()
      val active = synchronized(this) { (joined === member).also { if (it) joined = null } }
      if (active) emit("hostClosed", emptyMap())
    }
  }

  private fun ping(member: Joined) {
    var count = 0
    try {
      while (joined === member) {
        member.link.writeTimed(PING, null)
        Thread.sleep(if (++count < PING_BURST) PING_BURST_GAP_MS else PING_GAP_MS)
      }
    } catch (_: Exception) { member.link.close() }
  }

  /** Host clock = this clock + offsetMs. The quickest round trip is the least skewed. */
  fun clock(): Map<String, Any>? {
    val member = joined ?: return null
    val best = synchronized(member.samples) {
      if (member.samples.size < 5) null else member.samples.minByOrNull { it.rtt }
    } ?: return null
    return mapOf("offsetMs" to best.offset, "rttMs" to best.rtt)
  }

  /** Blocks until the whole file is stored. A part file never takes the final name. */
  fun download(
    address: String, port: Int, token: String, fileId: String, path: String, maxBytes: Long,
    timeoutMs: Int, sockets: List<() -> Socket> = listOf({ Socket() }),
  ): Long {
    val target = File(path)
    val part = File("$path.part")
    val socket = open(address, port, timeoutMs, sockets)
    downloads[fileId]?.let { try { it.close() } catch (_: IOException) {} }
    downloads[fileId] = socket
    try {
      Link(socket).let { it.write(FILE, "$token\n$fileId".toByteArray(Charsets.UTF_8)) }
      val input = DataInputStream(BufferedInputStream(socket.getInputStream()))
      val size = input.readLong()
      if (size < 0) throw IOException("File is not available")
      if (size > maxBytes) throw IOException("File is too large")
      target.parentFile?.mkdirs()
      part.outputStream().use { output ->
        val buffer = ByteArray(64 * 1024)
        var left = size
        var reported = 0L
        while (left > 0) {
          val count = input.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
          if (count < 0) throw EOFException()
          output.write(buffer, 0, count)
          left -= count
          if (size - left - reported >= 512 * 1024) {
            reported = size - left
            emit("download", mapOf("fileId" to fileId, "received" to reported.toDouble(), "total" to size.toDouble()))
          }
        }
      }
      target.delete()
      if (!part.renameTo(target)) throw IOException("Could not store the file")
      return size
    } finally {
      downloads.remove(fileId, socket)
      try { socket.close() } catch (_: IOException) {}
      part.delete()
    }
  }

  fun close() { stopHost(); leave() }
}
