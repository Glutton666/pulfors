import ExpoModulesCore
import Foundation

private let serviceType = "_pulforsroom._tcp."
private let connectTimeoutMs = 4000

/// The name carries the room code, so nothing needs to be looked up afterwards.
private final class RoomBrowser: NSObject, NetServiceBrowserDelegate {
  private let browser = NetServiceBrowser()
  private let onChange: (String, String) -> Void
  init(onChange: @escaping (String, String) -> Void) {
    self.onChange = onChange
    super.init()
    browser.delegate = self
    browser.searchForServices(ofType: serviceType, inDomain: "local.")
  }
  func stop() { browser.delegate = nil; browser.stop() }
  func netServiceBrowser(_ browser: NetServiceBrowser, didFind service: NetService, moreComing: Bool) {
    onChange("found", service.name)
  }
  func netServiceBrowser(_ browser: NetServiceBrowser, didRemove service: NetService, moreComing: Bool) {
    onChange("lost", service.name)
  }
}

public final class RoomLinkModule: Module {
  private lazy var core = RoomLinkCore { [weak self] name, body in self?.sendEvent(name, body) }
  private var published: [NetService] = []
  private var browser: RoomBrowser?
  private let work = DispatchQueue(label: "room-link-work", qos: .userInitiated, attributes: .concurrent)

  public func definition() -> ModuleDefinition {
    Name("RoomLink")
    Events("peerOpen", "peerText", "peerClosed", "hostText", "hostClosed", "download", "found", "lost")

    Function("nowMs") { () -> Double in RoomLinkCore.nowMs() }
    Function("clock") { () -> [String: Any]? in self.core.clock() }
    Function("localAddresses") { () -> [String] in Self.localAddresses() }

    AsyncFunction("startHost") { (ports: [Int]) throws -> [String: Any] in try self.core.startHost(ports) }
    AsyncFunction("stopHost") { () -> Void in
      self.unpublish()
      self.core.stopHost()
    }.runOnQueue(.main)
    AsyncFunction("publish") { (names: [String], port: Int) -> Void in
      self.unpublish()
      self.published = names.map { NetService(domain: "local.", type: serviceType, name: $0, port: Int32(port)) }
      self.published.forEach { $0.publish() }
    }.runOnQueue(.main)
    AsyncFunction("startBrowsing") { () -> Void in
      self.browser?.stop()
      self.browser = RoomBrowser { [weak self] event, name in self?.sendEvent(event, ["name": name]) }
    }.runOnQueue(.main)
    AsyncFunction("stopBrowsing") { () -> Void in
      self.browser?.stop()
      self.browser = nil
    }.runOnQueue(.main)
    Function("offerFile") { (id: String, uri: String) throws -> Void in self.core.offerFile(id, try Self.path(uri)) }
    Function("withdrawFile") { (id: String) -> Void in self.core.withdrawFile(id) }
    Function("sendToPeer") { (peerId: String, text: String) -> Bool in self.core.sendToPeer(peerId, text) }
    Function("dropPeer") { (peerId: String) -> Void in self.core.dropPeer(peerId) }

    AsyncFunction("join") { (address: String, port: Int, promise: Promise) in
      self.background(promise) {
        try self.core.join(address, port, connectTimeoutMs)
        return nil
      }
    }
    AsyncFunction("leave") { () -> Void in self.core.leave() }
    Function("sendToHost") { (text: String) -> Bool in self.core.sendToHost(text) }
    AsyncFunction("download") {
      (address: String, port: Int, token: String, fileId: String, uri: String, maxBytes: Double, promise: Promise) in
      self.background(promise) {
        Double(try self.core.download(address, port, token, fileId, try Self.path(uri), Int64(maxBytes), connectTimeoutMs))
      }
    }

    OnDestroy {
      self.core.closeAll()
      DispatchQueue.main.async { [published = self.published, browser = self.browser] in
        published.forEach { $0.stop() }
        browser?.stop()
      }
    }
  }

  private func background(_ promise: Promise, _ action: @escaping () throws -> Any?) {
    work.async {
      do { promise.resolve(try action()) } catch {
        promise.reject("ERR_ROOM_LINK", error.localizedDescription)
      }
    }
  }

  private func unpublish() {
    published.forEach { $0.stop() }
    published = []
  }

  private static func path(_ uri: String) throws -> String {
    guard let url = URL(string: uri), url.isFileURL else { throw RoomLinkError("Bad file") }
    return url.path
  }

  /// Wi-Fi and the phone's own hotspot only; mobile data and VPN cannot reach the other phones.
  private static func localAddresses() -> [String] {
    var first: UnsafeMutablePointer<ifaddrs>?
    guard getifaddrs(&first) == 0 else { return [] }
    defer { freeifaddrs(first) }
    var found: [(name: String, address: String)] = []
    var next = first
    while let item = next?.pointee {
      next = item.ifa_next
      guard let address = item.ifa_addr, address.pointee.sa_family == UInt8(AF_INET),
        item.ifa_flags & UInt32(IFF_UP) != 0, item.ifa_flags & UInt32(IFF_LOOPBACK) == 0 else { continue }
      let name = String(cString: item.ifa_name)
      guard name.hasPrefix("en") || name.hasPrefix("bridge") || name.hasPrefix("ap") else { continue }
      var text = [CChar](repeating: 0, count: Int(NI_MAXHOST))
      guard getnameinfo(address, socklen_t(address.pointee.sa_len), &text, socklen_t(text.count), nil, 0, NI_NUMERICHOST) == 0 else { continue }
      let value = String(cString: text)
      if !value.hasPrefix("169.254.") { found.append((name, value)) }
    }
    return found.sorted { $0.name.hasPrefix("en") && !$1.name.hasPrefix("en") }.map { $0.address }
  }
}
