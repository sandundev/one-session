import Cocoa
import WebKit
import Darwin

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var services: [Process] = []
    private var startupDeadline = Date()
    private let archive = Bundle.main.resourcePath ?? ""
    private var port = 0

    func applicationDidFinishLaunching(_ notification: Notification) {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Quit One Session", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu
        NSApp.mainMenu = mainMenu
        let socketFD = socket(AF_INET, SOCK_STREAM, 0)
        var address = sockaddr_in()
        address.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr = in_addr(s_addr: in_addr_t(INADDR_LOOPBACK).bigEndian)
        let bound = withUnsafePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(socketFD, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) } }
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let named = withUnsafeMutablePointer(to: &address) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(socketFD, $0, &length) } }
        close(socketFD)
        guard bound == 0 && named == 0 else { NSApp.terminate(nil); return }
        port = Int(UInt16(bigEndian: address.sin_port))
        launch(["\(archive)/server/onesession-server", "--port", "\(port)"])
        let config = WKWebViewConfiguration()
        config.applicationNameForUserAgent = "OneSessionDesktop"
        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1200, height: 800), styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        window.title = "One Session"
        window.center()
        window.contentView = webView
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
        waitForArchive()
    }

    private func launch(_ arguments: [String]) {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: arguments[0])
        process.arguments = Array(arguments.dropFirst())
        var environment = ProcessInfo.processInfo.environment
        environment["ONESESSION_DATA_DIR"] = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("One Session").path
        process.environment = environment
        process.standardOutput = FileHandle.nullDevice
        process.standardError = FileHandle.nullDevice
        do { try process.run(); services.append(process) } catch { NSLog("Could not start archive service: %@", error.localizedDescription) }
    }

    private func loadArchive() {
        webView.load(URLRequest(url: URL(string: "http://127.0.0.1:\(port)/")!))
    }

    private func waitForArchive() {
        startupDeadline = Date().addingTimeInterval(180)
        webView.loadHTMLString("""
        <html><meta name="viewport" content="width=device-width"><body style="font-family:-apple-system,sans-serif;background:#f7f8ff;color:#1c2945;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><div><h2>Starting One Session…</h2><p>Preparing your local conversations. This may take a little while.</p></div></body></html>
        """, baseURL: nil)
        checkArchive()
    }

    private func checkArchive() {
        guard Date() < startupDeadline else { showStartupError(); return }
        guard services.contains(where: { $0.isRunning }) else { showStartupError(); return }
        let url = URL(string: "http://127.0.0.1:\(port)/")!
        var request = URLRequest(url: url)
        request.timeoutInterval = 2
        URLSession.shared.dataTask(with: request) { [weak self] _, response, _ in
            DispatchQueue.main.async {
                guard let self = self else { return }
                if let response = response as? HTTPURLResponse, response.statusCode == 200 {
                    self.loadArchive()
                } else {
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.checkArchive() }
                }
            }
        }.resume()
    }

    private func showStartupError() {
        webView.loadHTMLString("<h2>Could not start One Session</h2><p>We couldn’t prepare your local conversations.</p><p><a href='onesession-retry://startup'>Try again</a></p>", baseURL: nil)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showStartupError()
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { decisionHandler(.cancel); return }
        if action.targetFrame?.isMainFrame == false && scheme == "https" && (url.host == "www.buymeacoffee.com" || url.host == "buymeacoffee.com") {
            decisionHandler(.allow)
            return
        }
        if scheme == "onesession-retry" {
            if !services.contains(where: { $0.isRunning }) { launch(["\(archive)/server/onesession-server", "--port", "\(port)"]) }
            waitForArchive()
            decisionHandler(.cancel)
            return
        }
        if scheme == "about" || ((scheme == "http" || scheme == "https") && (url.host == "127.0.0.1" || url.host == "localhost") && url.port == port) {
            decisionHandler(.allow)
        } else if action.navigationType == .linkActivated && ["http", "https", "claude", "codex"].contains(scheme) {
            NSWorkspace.shared.open(url)
            decisionHandler(.cancel)
        } else { decisionHandler(.cancel) }
    }

    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url, action.navigationType == .linkActivated, ["http", "https"].contains(url.scheme?.lowercased() ?? "") { NSWorkspace.shared.open(url) }
        return nil
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) { for process in services where process.isRunning { process.terminate() } }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.regular)
app.run()
