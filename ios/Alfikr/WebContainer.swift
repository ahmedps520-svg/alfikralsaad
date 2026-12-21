import SwiftUI
import WebKit

/// The employee web app in a WKWebView, plus the `window.AlfikrNative` bridge the web code already uses
/// (assets/core.js): setToken / clearToken / shiftOpen. Same contract as the Android app.
struct WebContainer: UIViewRepresentable {
    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true                 // selfie camera preview plays inline
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = .default()                    // keeps the login (localStorage) between launches

        let ucc = config.userContentController
        ucc.add(WeakHandler(context.coordinator), name: "alfikr")
        ucc.addUserScript(WKUserScript(source: Self.bridgeJS, injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.uiDelegate = context.coordinator
        web.allowsBackForwardNavigationGestures = true
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.isOpaque = false
        web.backgroundColor = .white
        context.coordinator.webView = web
        AppSession.shared.webView = web
        web.load(URLRequest(url: Config.siteURL))
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}

    /// Defines window.AlfikrNative before the page's own scripts run.
    static let bridgeJS = """
    (function () {
      function post(m) { try { window.webkit.messageHandlers.alfikr.postMessage(m); } catch (e) {} }
      window.AlfikrNative = {
        platform: 'ios',
        setToken: function (t) { post({ op: 'setToken', token: String(t || '') }); },
        clearToken: function () { post({ op: 'clearToken' }); },
        shiftOpen: function (b) { post({ op: 'shiftOpen', open: !!b }); },
        requestConsent: function () { post({ op: 'requestConsent' }); }
      };
    })();
    """

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate {
        weak var webView: WKWebView?

        // MARK: bridge
        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let m = message.body as? [String: Any], let op = m["op"] as? String else { return }
            let tracker = ShiftLocationTracker.shared
            switch op {
            case "setToken":
                let token = m["token"] as? String ?? ""
                tracker.setToken(token)
                setSignedIn(!token.isEmpty)
            case "clearToken":
                tracker.clearToken()
                setSignedIn(false)
            case "shiftOpen": tracker.setShiftOpen(m["open"] as? Bool ?? false)
            case "requestConsent": UserDefaults.standard.set(false, forKey: Config.Keys.consentAsked)
            default: break
            }
        }

        private func setSignedIn(_ on: Bool) {
            DispatchQueue.main.async {
                let session = AppSession.shared
                if session.signedIn != on { session.signedIn = on }
            }
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            AppSession.shared.pageLoaded()
        }

        // MARK: navigation — keep our site inside the app, open everything else outside
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.allow) }
            let scheme = url.scheme?.lowercased() ?? ""
            if scheme == "about" || scheme == "blob" || scheme == "data" { return decisionHandler(.allow) }
            let host = url.host ?? ""
            let ours = Config.siteHosts.contains(host) || host == Config.apiHost || host.hasSuffix("forgebase.art")
            if (scheme == "https" || scheme == "http") && ours { return decisionHandler(.allow) }
            // wa.me, tel:, mailto:, maps, signed PDF links in another tab, …
            if action.navigationType == .linkActivated || !ours {
                UIApplication.shared.open(url)
                return decisionHandler(.cancel)
            }
            decisionHandler(.allow)
        }

        // target="_blank" links (e.g. a PDF) → open outside the app
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url { UIApplication.shared.open(url) }
            return nil
        }

        // Camera for the selfie and the document scanner (getUserMedia).
        @available(iOS 15.0, *)
        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping (WKPermissionDecision) -> Void) {
            decisionHandler(Config.siteHosts.contains(origin.host) ? .grant : .prompt)
        }

        // JavaScript alert / confirm
        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "حسناً", style: .default) { _ in completionHandler() })
            present(a, or: completionHandler)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "إلغاء", style: .cancel) { _ in completionHandler(false) })
            a.addAction(UIAlertAction(title: "تأكيد", style: .default) { _ in completionHandler(true) })
            present(a) { completionHandler(false) }
        }

        // Reload if the web content process is killed (memory pressure) instead of showing a blank page.
        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

        private func present(_ vc: UIViewController, or fallback: @escaping () -> Void) {
            let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene
            guard var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return fallback() }
            while let next = top.presentedViewController { top = next }
            top.present(vc, animated: true)
        }
    }

    /// WKUserContentController retains its handlers strongly; this breaks the cycle.
    final class WeakHandler: NSObject, WKScriptMessageHandler {
        weak var target: WKScriptMessageHandler?
        init(_ target: WKScriptMessageHandler) { self.target = target }
        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
            target?.userContentController(ucc, didReceive: message)
        }
    }
}
