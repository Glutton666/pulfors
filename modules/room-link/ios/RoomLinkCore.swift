import Foundation

struct RoomLinkError: Error, LocalizedError {
  let message: String
  init(_ message: String) { self.message = message }
  var errorDescription: String? { message }
}

/// Phone-to-phone link over the local network, with no server.
/// Frame: 4-byte big-endian length, 1-byte type, payload. RoomLinkCore.kt
/// speaks the same protocol; change both together.
final class RoomLinkCore {
  static let text: UInt8 = 1
  static let ping: UInt8 = 2
  static let pong: UInt8 = 3
  static let file: UInt8 = 4
  static let maxText = 1024 * 1024
  private static let maxPeers = 16
  private static let maxSockets = 48
  private static let quietLimit = 6
  private static let pingBurst = 20
  private static let clockSamples = 60

  static func nowMs() -> Double {
    var time = timespec()
    #if os(Linux)
    clock_gettime(CLOCK_MONOTONIC, &time)
    #else
    clock_gettime(CLOCK_UPTIME_RAW, &time)
    #endif
    return Double(time.tv_sec) * 1000 + Double(time.tv_nsec) / 1e6
  }

  typealias Emit = (String, [String: Any]) -> Void
  private let emit: Emit
  init(emit: @escaping Emit) { self.emit = emit }

  /// A socket closed once, and only after nobody can still be using its number.
  private final class Wire {
    private let descriptor: Int32
    private let writing = NSLock()
    private let state = NSLock()
    private var down = false
    init(_ descriptor: Int32) {
      self.descriptor = descriptor
      var on: Int32 = 1
      setsockopt(descriptor, Int32(IPPROTO_TCP), TCP_NODELAY, &on, socklen_t(MemoryLayout<Int32>.size))
      #if !os(Linux)
      setsockopt(descriptor, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
      #endif
      var limit = timeval()
      limit.tv_sec = numericCast(RoomLinkCore.quietLimit)
      setsockopt(descriptor, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
      setsockopt(descriptor, SOL_SOCKET, SO_SNDTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
    }
    deinit { close(descriptor) }

    func shut() {
      state.lock(); defer { state.unlock() }
      if down { return }
      down = true
      shutdown(descriptor, Int32(shutdownBoth))
    }
    func finishWriting() { shutdown(descriptor, Int32(shutdownWrite)) }

    func read(into buffer: UnsafeMutableRawPointer, count: Int) -> Int {
      while true {
        let got = recv(descriptor, buffer, count, 0)
        if got < 0 && errno == EINTR { continue }
        return got
      }
    }
    func read(_ count: Int) throws -> Data {
      if count == 0 { return Data() }
      var data = Data(count: count)
      try data.withUnsafeMutableBytes { (raw: UnsafeMutableRawBufferPointer) in
        var at = 0
        while at < count {
          let got = read(into: raw.baseAddress! + at, count: count - at)
          if got <= 0 { throw RoomLinkError("Connection ended") }
          at += got
        }
      }
      return data
    }
    /// The bytes are made once this writer's turn has come, so a clock reading in them is fresh.
    func write(_ make: () -> Data) throws {
      writing.lock(); defer { writing.unlock() }
      let data = make()
      #if os(Linux)
      let flags = Int32(MSG_NOSIGNAL)
      #else
      let flags: Int32 = 0
      #endif
      try data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
        var at = 0
        while at < raw.count {
          let sent = send(descriptor, raw.baseAddress! + at, raw.count - at, flags)
          if sent < 0 && errno == EINTR { continue }
          if sent <= 0 { throw RoomLinkError("Connection ended") }
          at += sent
        }
      }
    }
  }
  #if os(Linux)
  private static let shutdownBoth = SHUT_RDWR
  private static let shutdownWrite = SHUT_WR
  private static let stream = Int32(SOCK_STREAM.rawValue)
  #else
  private static let shutdownBoth = SHUT_RDWR
  private static let shutdownWrite = SHUT_WR
  private static let stream = SOCK_STREAM
  #endif

  private static func bytes(_ value: UInt32) -> Data { withUnsafeBytes(of: value.bigEndian) { Data($0) } }
  private static func bytes(_ value: Double) -> Data { withUnsafeBytes(of: value.bitPattern.bigEndian) { Data($0) } }
  private static func number(_ data: Data) -> UInt64 { data.reduce(0) { $0 << 8 | UInt64($1) } }
  private static func double(_ data: Data) -> Double { Double(bitPattern: number(data)) }
  private static func frame(_ type: UInt8, _ payload: Data) -> Data {
    var data = bytes(UInt32(payload.count))
    data.append(type)
    data.append(payload)
    return data
  }
  private static func readFrame(_ wire: Wire) throws -> (type: UInt8, payload: Data) {
    let head = try wire.read(5)
    let size = Int(number(head.prefix(4)))
    let type = head[head.startIndex + 4]
    if size > maxText || (type != text && size > 1024) { throw RoomLinkError("Bad frame") }
    return (type, try wire.read(size))
  }

  /// One control connection. Text leaves on its own queue so a stalled phone holds up nobody.
  private final class Link {
    let id = UUID().uuidString.lowercased()
    let wire: Wire
    private let sender = DispatchQueue(label: "room-link-send")
    private let lock = NSLock()
    private var waiting = 0
    init(_ wire: Wire) { self.wire = wire }
    func send(_ text: String) -> Bool {
      let payload = Data(text.utf8)
      if payload.count > RoomLinkCore.maxText { return false }
      lock.lock()
      waiting += 1
      let full = waiting > 512
      lock.unlock()
      if full { wire.shut(); return false }
      sender.async {
        do { try self.wire.write { RoomLinkCore.frame(RoomLinkCore.text, payload) } } catch { self.wire.shut() }
        self.lock.lock(); self.waiting -= 1; self.lock.unlock()
      }
      return true
    }
  }

  private static func run(_ name: String, _ body: @escaping () -> Void) {
    let thread = Thread(block: body)
    thread.name = name
    thread.qualityOfService = .userInteractive
    thread.start()
  }

  // MARK: Host side

  private final class Host {
    let token = UUID().uuidString.lowercased()
    let server: Int32
    var peers: [String: Link] = [:]
    var files: [String: String] = [:]
    var open: [ObjectIdentifier: Wire] = [:]
    init(server: Int32) { self.server = server }
  }
  private let lock = NSRecursiveLock()
  private var host: Host?
  private func locked<T>(_ body: () throws -> T) rethrows -> T {
    lock.lock(); defer { lock.unlock() }
    return try body()
  }

  private static func address(_ text: String?, _ port: Int) throws -> sockaddr_in {
    var address = sockaddr_in()
    address.sin_family = sa_family_t(AF_INET)
    guard let small = UInt16(exactly: port) else { throw RoomLinkError("Bad port") }
    address.sin_port = small.bigEndian
    if let text = text {
      if inet_pton(AF_INET, text, &address.sin_addr) != 1 { throw RoomLinkError("Bad address") }
    }
    return address
  }
  private static func withAddress<T>(_ value: sockaddr_in, _ body: (UnsafePointer<sockaddr>, socklen_t) -> T) -> T {
    var value = value
    return withUnsafePointer(to: &value) {
      $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { body($0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
    }
  }

  /// Opens the room on the first free port and returns its index.
  func startHost(_ ports: [Int]) throws -> [String: Any] {
    stopHost()
    for (index, port) in ports.enumerated() {
      let server = socket(AF_INET, RoomLinkCore.stream, 0)
      if server < 0 { continue }
      var on: Int32 = 1
      setsockopt(server, SOL_SOCKET, SO_REUSEADDR, &on, socklen_t(MemoryLayout<Int32>.size))
      let address = try RoomLinkCore.address(nil, port)
      if RoomLinkCore.withAddress(address, { bind(server, $0, $1) }) != 0 || listen(server, 16) != 0 {
        close(server)
        continue
      }
      let room = Host(server: server)
      locked { host = room }
      RoomLinkCore.run("room-link-accept") { self.accept(room) }
      return ["portIndex": index, "token": room.token]
    }
    throw RoomLinkError("No port")
  }

  func stopHost() {
    let wires: [Wire] = locked {
      guard let room = host else { return [] }
      host = nil
      return Array(room.open.values)
    }
    wires.forEach { $0.shut() }
  }

  func offerFile(_ id: String, _ path: String) { locked { host?.files[id] = path } }
  func withdrawFile(_ id: String) { locked { _ = host?.files.removeValue(forKey: id) } }
  func sendToPeer(_ peerId: String, _ text: String) -> Bool { locked { host?.peers[peerId] }?.send(text) ?? false }
  func dropPeer(_ peerId: String) { locked { host?.peers[peerId] }?.wire.shut() }

  private func accept(_ room: Host) {
    // Only this thread closes the listening socket, so its number is never reused under it.
    defer { close(room.server) }
    while locked({ host === room }) {
      var ready = pollfd(fd: room.server, events: Int16(POLLIN), revents: 0)
      if poll(&ready, 1, 200) <= 0 { continue }
      let descriptor = RoomLinkCore.acceptSocket(room.server)
      if descriptor < 0 { usleep(50_000); continue }
      let wire = Wire(descriptor)
      let key = ObjectIdentifier(wire)
      let taken: Bool = locked {
        if host !== room || room.open.count >= RoomLinkCore.maxSockets { return false }
        room.open[key] = wire
        return true
      }
      if !taken { wire.shut(); continue }
      RoomLinkCore.run("room-link-peer") {
        try? self.serve(room, wire)
        wire.shut()
        self.locked { _ = room.open.removeValue(forKey: key) }
      }
    }
  }
  private static func acceptSocket(_ server: Int32) -> Int32 {
    #if os(Linux)
    return Glibc.accept(server, nil, nil)
    #else
    return Darwin.accept(server, nil, nil)
    #endif
  }

  private func serve(_ room: Host, _ wire: Wire) throws {
    var frame = try RoomLinkCore.readFrame(wire)
    if frame.type == RoomLinkCore.file {
      return try serveFile(room, wire, String(decoding: frame.payload, as: UTF8.self))
    }
    let link = Link(wire)
    let taken: Bool = locked {
      if host !== room || room.peers.count >= RoomLinkCore.maxPeers { return false }
      room.peers[link.id] = link
      return true
    }
    if !taken { return }
    defer {
      let active: Bool = locked { room.peers[link.id] = nil; return host === room }
      if active { emit("peerClosed", ["peerId": link.id]) }
    }
    emit("peerOpen", ["peerId": link.id])
    while true {
      switch frame.type {
      case RoomLinkCore.ping:
        guard frame.payload.count == 8 else { throw RoomLinkError("Bad frame") }
        let echoed = frame.payload
        try wire.write { RoomLinkCore.frame(RoomLinkCore.pong, echoed + RoomLinkCore.bytes(RoomLinkCore.nowMs())) }
      case RoomLinkCore.text:
        emit("peerText", ["peerId": link.id, "text": String(decoding: frame.payload, as: UTF8.self)])
      default: throw RoomLinkError("Bad frame")
      }
      frame = try RoomLinkCore.readFrame(wire)
    }
  }

  private func serveFile(_ room: Host, _ wire: Wire, _ request: String) throws {
    let parts = request.components(separatedBy: "\n")
    let path: String? = parts.count == 2 && parts[0] == room.token ? locked { room.files[parts[1]] } : nil
    guard let path = path, let source = FileHandle(forReadingAtPath: path) else {
      try wire.write { withUnsafeBytes(of: Int64(-1).bigEndian) { Data($0) } }
      return
    }
    defer { source.closeFile() }
    let size = source.seekToEndOfFile()
    source.seek(toFileOffset: 0)
    try wire.write { withUnsafeBytes(of: Int64(size).bigEndian) { Data($0) } }
    var left = Int(size)
    while left > 0 {
      let chunk = try Self.pooled { () throws -> Int in
        let data = source.readData(ofLength: min(left, 64 * 1024))
        if data.isEmpty { throw RoomLinkError("File ended early") }
        try wire.write { data }
        return data.count
      }
      left -= chunk
    }
    // Let the last bytes arrive before the socket closes.
    wire.finishWriting()
    _ = try? wire.read(1)
  }
  private static func pooled<T>(_ body: () throws -> T) rethrows -> T {
    #if os(Linux)
    return try body()
    #else
    return try autoreleasepool(invoking: body)
    #endif
  }

  // MARK: Member side

  private final class Joined {
    let link: Link
    var samples: [(rtt: Double, offset: Double)] = []
    init(_ link: Link) { self.link = link }
  }
  private var joined: Joined?
  private var joinEpoch = 0
  private var downloads: [String: Wire] = [:]

  private func open(_ address: String, _ port: Int, _ timeoutMs: Int) throws -> Wire {
    let target = try RoomLinkCore.address(address, port)
    let descriptor = socket(AF_INET, RoomLinkCore.stream, 0)
    if descriptor < 0 { throw RoomLinkError("Could not open a socket") }
    let wire = Wire(descriptor)
    let flags = fcntl(descriptor, F_GETFL, 0)
    _ = fcntl(descriptor, F_SETFL, flags | O_NONBLOCK)
    if RoomLinkCore.withAddress(target, { connect(descriptor, $0, $1) }) != 0 {
      var ready = pollfd(fd: descriptor, events: Int16(POLLOUT), revents: 0)
      if errno != EINPROGRESS || poll(&ready, 1, Int32(timeoutMs)) <= 0 { throw RoomLinkError("Could not reach the room") }
      var failure: Int32 = 0
      var size = socklen_t(MemoryLayout<Int32>.size)
      if getsockopt(descriptor, SOL_SOCKET, SO_ERROR, &failure, &size) != 0 || failure != 0 {
        throw RoomLinkError("Could not reach the room")
      }
    }
    _ = fcntl(descriptor, F_SETFL, flags)
    return wire
  }

  /// Blocks until connected.
  func join(_ address: String, _ port: Int, _ timeoutMs: Int) throws {
    leave()
    let epoch = locked { joinEpoch }
    let member = Joined(Link(try open(address, port, timeoutMs)))
    try locked {
      if epoch != joinEpoch { throw RoomLinkError("Cancelled") }
      joined = member
    }
    RoomLinkCore.run("room-link-read") { self.read(member) }
    RoomLinkCore.run("room-link-ping") { self.pinging(member) }
  }

  func leave() {
    let wires: [Wire] = locked {
      joinEpoch += 1
      let all = [joined?.link.wire].compactMap { $0 } + Array(downloads.values)
      joined = nil
      return all
    }
    wires.forEach { $0.shut() }
  }

  func sendToHost(_ text: String) -> Bool { locked { joined }?.link.send(text) ?? false }

  private func read(_ member: Joined) {
    do {
      while true {
        let frame = try RoomLinkCore.readFrame(member.link.wire)
        let arrived = RoomLinkCore.nowMs()
        switch frame.type {
        case RoomLinkCore.pong:
          guard frame.payload.count == 16 else { throw RoomLinkError("Bad frame") }
          let sent = RoomLinkCore.double(frame.payload.prefix(8))
          let hostAt = RoomLinkCore.double(frame.payload.suffix(8))
          locked {
            member.samples.append((rtt: arrived - sent, offset: hostAt - (sent + arrived) / 2))
            if member.samples.count > RoomLinkCore.clockSamples { member.samples.removeFirst() }
          }
        case RoomLinkCore.text:
          if locked({ joined === member }) { emit("hostText", ["text": String(decoding: frame.payload, as: UTF8.self)]) }
        default: throw RoomLinkError("Bad frame")
        }
      }
    } catch {}
    member.link.wire.shut()
    let active: Bool = locked {
      if joined !== member { return false }
      joined = nil
      return true
    }
    if active { emit("hostClosed", [:]) }
  }

  private func pinging(_ member: Joined) {
    var count = 0
    while locked({ joined === member }) {
      do { try member.link.wire.write { RoomLinkCore.frame(RoomLinkCore.ping, RoomLinkCore.bytes(RoomLinkCore.nowMs())) } } catch {
        member.link.wire.shut()
        return
      }
      count += 1
      usleep(count < RoomLinkCore.pingBurst ? 20_000 : 500_000)
    }
  }

  /// Host clock = this clock + offsetMs. The quickest round trip is the least skewed.
  func clock() -> [String: Any]? {
    locked {
      guard let member = joined, member.samples.count >= 5,
        let best = member.samples.min(by: { $0.rtt < $1.rtt }) else { return nil }
      return ["offsetMs": best.offset, "rttMs": best.rtt]
    }
  }

  /// Blocks until the whole file is stored. A part file never takes the final name.
  func download(
    _ address: String, _ port: Int, _ token: String, _ fileId: String, _ path: String, _ maxBytes: Int64, _ timeoutMs: Int
  ) throws -> Int64 {
    let wire = try open(address, port, timeoutMs)
    locked { let old = downloads[fileId]; downloads[fileId] = wire; return old }?.shut()
    let part = path + ".part"
    let files = FileManager.default
    defer {
      wire.shut()
      locked { if downloads[fileId] === wire { downloads[fileId] = nil } }
      try? files.removeItem(atPath: part)
    }
    try wire.write { RoomLinkCore.frame(RoomLinkCore.file, Data("\(token)\n\(fileId)".utf8)) }
    let size = Int64(bitPattern: RoomLinkCore.number(try wire.read(8)))
    if size < 0 { throw RoomLinkError("File is not available") }
    if size > maxBytes { throw RoomLinkError("File is too large") }
    try files.createDirectory(atPath: (path as NSString).deletingLastPathComponent, withIntermediateDirectories: true)
    guard files.createFile(atPath: part, contents: nil), let output = FileHandle(forWritingAtPath: part) else {
      throw RoomLinkError("Could not store the file")
    }
    var closed = false
    defer { if !closed { output.closeFile() } }
    var left = size
    var reported: Int64 = 0
    while left > 0 {
      let count = try Self.pooled { () throws -> Int in
        let data = try wire.read(Int(min(left, 64 * 1024)))
        try output.write(contentsOf: data)
        return data.count
      }
      left -= Int64(count)
      if size - left - reported >= 512 * 1024 {
        reported = size - left
        emit("download", ["fileId": fileId, "received": Double(reported), "total": Double(size)])
      }
    }
    output.closeFile()
    closed = true
    try? files.removeItem(atPath: path)
    try files.moveItem(atPath: part, toPath: path)
    return size
  }

  func closeAll() { stopHost(); leave() }
}
