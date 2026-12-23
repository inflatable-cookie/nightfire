// The system WebKit in a window nobody sees, which is what a Tauri app runs in. Reads one
// JSON command a line and answers each with one line. It has an input method and a
// clipboard of its own, so it changes nothing of the person's.
import AppKit
import WebKit

final class InputMethod: NSTextInputContext {
  /// What the next keys do: marked text to show, text to put in, or a command to run.
  var script: [(mark: String?, insert: String?, command: String?)] = []

  // WebKit asks this before it handles a key itself.
  @objc(handleEventByInputMethod:completionHandler:)
  func handleEventByInputMethod(_ event: NSEvent, completionHandler done: @escaping (Bool) -> Void) {
    guard event.type == .keyDown, !script.isEmpty else { return done(false) }
    let step = script.removeFirst()
    let nowhere = NSRange(location: NSNotFound, length: 0)
    if let mark = step.mark {
      let end = NSRange(location: (mark as NSString).length, length: 0)
      client.setMarkedText(mark, selectedRange: end, replacementRange: nowhere)
    } else if let insert = step.insert {
      client.insertText(insert, replacementRange: nowhere)
    } else if let command = step.command {
      client.doCommand(by: NSSelectorFromString(command))
    }
    done(true)
  }
}

final class Page: WKWebView {
  lazy var method: InputMethod? = (self as AnyObject as? NSTextInputClient).map(InputMethod.init)

  /// WebKit asks `NSView` for the input context and passes over an override here.
  static func useInputMethod() {
    let name = #selector(getter: NSView.inputContext)
    guard let original = class_getInstanceMethod(NSView.self, name) else { return }
    typealias Getter = @convention(c) (NSView, Selector) -> NSTextInputContext?
    let usual = unsafeBitCast(method_getImplementation(original), to: Getter.self)
    let ours: @convention(block) (NSView) -> NSTextInputContext? = { view in
      (view as? Page)?.method ?? usual(view, name)
    }
    method_setImplementation(original, imp_implementationWithBlock(ours))
  }
}

/// A clipboard for this process alone.
enum Board {
  static let own = NSPasteboard.withUniqueName()

  static func replaceGeneral() {
    let general = NSPasteboard.general.name
    guard
      let byName = class_getClassMethod(NSPasteboard.self, NSSelectorFromString("pasteboardWithName:")),
      let shared = class_getClassMethod(NSPasteboard.self, NSSelectorFromString("generalPasteboard"))
    else { exit(2) }
    typealias ByName = @convention(c) (AnyClass, Selector, NSPasteboard.Name) -> NSPasteboard
    let usual = unsafeBitCast(method_getImplementation(byName), to: ByName.self)
    let find: @convention(block) (AnyClass, NSPasteboard.Name) -> NSPasteboard = { type, name in
      name == general ? own : usual(type, NSSelectorFromString("pasteboardWithName:"), name)
    }
    let mine: @convention(block) (AnyClass) -> NSPasteboard = { _ in own }
    method_setImplementation(byName, imp_implementationWithBlock(find))
    method_setImplementation(shared, imp_implementationWithBlock(mine))
  }
}

final class HiddenWindow: NSWindow {
  // WebKit gives a page the focus only in a key window. This one never takes it from anyone.
  override var isKeyWindow: Bool { true }
  override var isMainWindow: Bool { true }
  override var canBecomeKey: Bool { true }
}

struct Command: Decodable {
  var load: String?
  var run: String?
  var key: UInt16?
  var characters: String?
  var modifiers: [String]?
  /// What the input method does with the key: text to mark or put in, or a command.
  var mark: String?
  var insert: String?
  var command: String?
  /// A click at x and y from the top left.
  var x: Double?
  var y: Double?
}

final class Host: NSObject, WKNavigationDelegate {
  let size = NSRect(x: 0, y: 0, width: 1000, height: 900)
  lazy var window = HiddenWindow(
    contentRect: size.offsetBy(dx: -4000, dy: -4000),
    styleMask: .borderless, backing: .buffered, defer: false)
  lazy var page = Page(frame: size)
  var clicks = 0

  func start() {
    window.contentView = page
    page.navigationDelegate = self
    // Or it stops drawing, because the window is off the screen.
    let occlusion = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
    typealias Setter = @convention(c) (NSObject, Selector, Bool) -> Void
    if page.responds(to: occlusion) {
      unsafeBitCast(page.method(for: occlusion), to: Setter.self)(page, occlusion, false)
    }
    window.orderBack(nil)
    window.makeFirstResponder(page)
    Thread.detachNewThread { [self] in
      while let line = readLine() {
        DispatchQueue.main.async { self.run(line) }
      }
      exit(0)
    }
  }

  func answer(_ value: Any?, error: String? = nil) {
    let reply: [String: Any] = error.map { ["error": $0] } ?? ["value": value ?? NSNull()]
    let data = try? JSONSerialization.data(withJSONObject: reply)
    print(data.flatMap { String(data: $0, encoding: .utf8) } ?? #"{"error":"unreadable answer"}"#)
    fflush(stdout)
  }

  func webView(_ page: WKWebView, didFinish navigation: WKNavigation!) { answer(true) }

  func run(_ line: String) {
    guard let command = try? JSONDecoder().decode(Command.self, from: Data(line.utf8)) else {
      return answer(nil, error: "not a command")
    }
    if let address = command.load.flatMap(URL.init(string:)) {
      page.load(URLRequest(url: address))
    } else if let script = command.run {
      page.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
        switch result {
        case .success(let value): self.answer(value)
        case .failure(let error): self.answer(nil, error: "\((error as NSError).userInfo)")
        }
      }
    } else if let key = command.key {
      if command.mark != nil || command.insert != nil || command.command != nil {
        page.method?.script = [(command.mark, command.insert, command.command)]
      }
      press(key, command)
      answer(true)
    } else if let x = command.x, let y = command.y {
      click(NSPoint(x: x, y: size.height - y), extend: command.modifiers == ["Shift"])
      answer(true)
    } else {
      answer(nil, error: "unknown command")
    }
  }

  func press(_ key: UInt16, _ command: Command) {
    let names: [String: NSEvent.ModifierFlags] = [
      "Mod": .command, "Alt": .option, "Shift": .shift,
    ]
    var flags = NSEvent.ModifierFlags((command.modifiers ?? []).compactMap { names[$0] })
    if (123...126).contains(key) { flags.formUnion([.function, .numericPad]) }
    let characters = command.characters ?? ""
    for type in [NSEvent.EventType.keyDown, .keyUp] {
      guard
        let event = NSEvent.keyEvent(
          with: type, location: .zero, modifierFlags: flags,
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, characters: characters, charactersIgnoringModifiers: characters,
          isARepeat: false, keyCode: key)
      else { continue }
      if type == .keyDown, flags.contains(.command) {
        _ = window.performKeyEquivalent(with: event)
        // What an app's Edit menu does with these.
        let menu = ["a": "selectAll:", "c": "copy:", "x": "cut:", "v": "paste:"]
        if let action = menu[characters] { page.perform(NSSelectorFromString(action), with: nil) }
      } else {
        window.sendEvent(event)
      }
    }
  }

  func click(_ place: NSPoint, extend: Bool) {
    clicks += 1
    for type in [NSEvent.EventType.leftMouseDown, .leftMouseUp] {
      guard
        let event = NSEvent.mouseEvent(
          with: type, location: place, modifierFlags: extend ? .shift : [],
          timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber,
          context: nil, eventNumber: clicks, clickCount: 1,
          pressure: type == .leftMouseDown ? 1 : 0)
      else { continue }
      // Straight to the page, because the window server sends a hidden window no clicks.
      if type == .leftMouseDown { page.mouseDown(with: event) } else { page.mouseUp(with: event) }
    }
  }
}

let app = NSApplication.shared
app.setActivationPolicy(.prohibited)
Board.replaceGeneral()
Page.useInputMethod()
let host = Host()
host.start()
app.run()
