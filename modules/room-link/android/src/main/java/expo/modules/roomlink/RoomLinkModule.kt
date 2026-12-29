package expo.modules.roomlink

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.net.wifi.WifiManager
import android.os.Build
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.Socket
import kotlin.concurrent.thread

private const val SERVICE_TYPE = "_pulforsroom._tcp."
private const val CONNECT_TIMEOUT_MS = 2500

class RoomLinkModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val core = RoomLinkCore { name, body -> sendEvent(name, body) }
  private var wifiLock: WifiManager.WifiLock? = null
  private val published = mutableListOf<NsdManager.RegistrationListener>()
  private var browsing: NsdManager.DiscoveryListener? = null

  override fun definition() = ModuleDefinition {
    Name("RoomLink")
    Events("peerOpen", "peerText", "peerClosed", "hostText", "hostClosed", "download", "found", "lost")

    Function("nowMs") { RoomLinkCore.nowMs() }
    Function("clock") { core.clock() }
    Function("localAddresses") { localAddresses() }

    AsyncFunction("startHost") { ports: List<Int> ->
      val room = core.startHost(ports)
      holdWifi()
      room
    }
    AsyncFunction("stopHost") { -> unpublish(); core.stopHost(); releaseWifi() }
    AsyncFunction("publish") { names: List<String>, port: Int -> publish(names, port) }
    AsyncFunction("startBrowsing") { -> browse() }
    AsyncFunction("stopBrowsing") { -> stopBrowsing() }
    Function("offerFile") { id: String, uri: String -> core.offerFile(id, path(uri)) }
    Function("withdrawFile") { id: String -> core.withdrawFile(id) }
    Function("sendToPeer") { peerId: String, text: String -> core.sendToPeer(peerId, text) }
    Function("dropPeer") { peerId: String -> core.dropPeer(peerId) }

    AsyncFunction("join") { address: String, port: Int, promise: Promise ->
      background("room-link-join", promise) {
        core.join(address, port, CONNECT_TIMEOUT_MS, sockets())
        holdWifi()
        null
      }
    }
    AsyncFunction("leave") { -> core.leave(); releaseWifi() }
    Function("sendToHost") { text: String -> core.sendToHost(text) }
    AsyncFunction("download") {
      address: String, port: Int, token: String, fileId: String, uri: String, maxBytes: Double, promise: Promise ->
      background("room-link-download", promise) {
        core.download(address, port, token, fileId, path(uri), maxBytes.toLong(), CONNECT_TIMEOUT_MS, sockets()).toDouble()
      }
    }

    OnDestroy {
      stopBrowsing()
      unpublish()
      core.close()
      releaseWifi()
    }
  }

  private fun background(name: String, promise: Promise, action: () -> Any?) {
    thread(name = name, isDaemon = true) {
      try { promise.resolve(action()) } catch (error: Exception) {
        promise.reject("ERR_ROOM_LINK", error.message ?: "Room link failed", error)
      }
    }
  }

  private fun path(uri: String): String = Uri.parse(uri).path ?: throw IllegalArgumentException("Bad file")

  /** A hotspot without internet is not the default route, so its network is tried by name first. */
  @Suppress("DEPRECATION")
  private fun sockets(): List<() -> Socket> {
    val manager = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
    val local = manager.allNetworks.filter { network ->
      val able = manager.getNetworkCapabilities(network)
      able != null && !able.hasTransport(NetworkCapabilities.TRANSPORT_VPN) &&
        (able.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) || able.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET))
    }.map { network -> { network.socketFactory.createSocket() } }
    return local + listOf({ Socket() })
  }

  private fun localAddresses(): List<String> {
    val mobile = Regex("^(rmnet|r_rmnet|ccmni|pdp|ppp|tun|v4-|clat|dummy|seth|wwan).*")
    return NetworkInterface.getNetworkInterfaces()?.toList().orEmpty()
      .filter { try { it.isUp && !it.isLoopback && !mobile.matches(it.name) } catch (_: Exception) { false } }
      .sortedBy { if (it.name.startsWith("wlan") || it.name.startsWith("ap") || it.name.startsWith("swlan")) 0 else 1 }
      .flatMap { it.inetAddresses.toList() }
      .filter { it is Inet4Address && it.isSiteLocalAddress }
      .mapNotNull { it.hostAddress }
      .distinct()
  }

  /** Power saving holds back small packets, which would blur the clock reading. */
  @Suppress("DEPRECATION")
  @Synchronized private fun holdWifi() {
    if (wifiLock?.isHeld == true) return
    try {
      val manager = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
      val mode = if (Build.VERSION.SDK_INT >= 29) WifiManager.WIFI_MODE_FULL_LOW_LATENCY else WifiManager.WIFI_MODE_FULL_HIGH_PERF
      wifiLock = manager.createWifiLock(mode, "pulfors:room").apply { setReferenceCounted(false); acquire() }
    } catch (_: Exception) {}
  }

  @Synchronized private fun releaseWifi() {
    try { wifiLock?.let { if (it.isHeld) it.release() } } catch (_: Exception) {}
    wifiLock = null
  }

  private val nsd get() = context.getSystemService(Context.NSD_SERVICE) as NsdManager

  /** The name carries the room code, so nothing needs to be looked up afterwards. */
  @Synchronized private fun publish(names: List<String>, port: Int) {
    unpublish()
    for (name in names) {
      val listener = object : NsdManager.RegistrationListener {
        override fun onServiceRegistered(info: NsdServiceInfo) {}
        override fun onRegistrationFailed(info: NsdServiceInfo, code: Int) {}
        override fun onServiceUnregistered(info: NsdServiceInfo) {}
        override fun onUnregistrationFailed(info: NsdServiceInfo, code: Int) {}
      }
      try {
        nsd.registerService(NsdServiceInfo().apply {
          serviceName = name
          serviceType = SERVICE_TYPE
          setPort(port)
        }, NsdManager.PROTOCOL_DNS_SD, listener)
        published += listener
      } catch (_: Exception) {}
    }
  }

  @Synchronized private fun unpublish() {
    published.forEach { try { nsd.unregisterService(it) } catch (_: Exception) {} }
    published.clear()
  }

  @Synchronized private fun browse() {
    stopBrowsing()
    val listener = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(type: String) {}
      override fun onDiscoveryStopped(type: String) {}
      override fun onStartDiscoveryFailed(type: String, code: Int) {}
      override fun onStopDiscoveryFailed(type: String, code: Int) {}
      override fun onServiceFound(info: NsdServiceInfo) = sendEvent("found", mapOf("name" to info.serviceName))
      override fun onServiceLost(info: NsdServiceInfo) = sendEvent("lost", mapOf("name" to info.serviceName))
    }
    nsd.discoverServices(SERVICE_TYPE, NsdManager.PROTOCOL_DNS_SD, listener)
    browsing = listener
  }

  @Synchronized private fun stopBrowsing() {
    browsing?.let { try { nsd.stopServiceDiscovery(it) } catch (_: Exception) {} }
    browsing = null
  }
}
