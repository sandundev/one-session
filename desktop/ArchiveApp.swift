import Cocoa
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate {
    private var window: NSWindow!
    private var webView: WKWebView!
    private var services: [Process] = []
    private var retries = 0
    private let archive = Bundle.main.resourcePath ?? ""
    private let port = 18989

    func applicationDidFinishLaunching(_ notification: Notification) {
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
        loadArchive()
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
        webView.load(URLRequest(url: URL(string: "http://127.0.0.1:18989/")!))
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if retries < 20 {
            retries += 1
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { self.loadArchive() }
        } else {
            webView.loadHTMLString("<h2>Could not open the local archive</h2><p>Check that Python 3 is installed and the archive folder still exists, then reopen the app.</p>", baseURL: nil)
        }
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url, let scheme = url.scheme?.lowercased() else { decisionHandler(.cancel); return }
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
