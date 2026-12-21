import SafariServices
import SwiftUI
import UIKit
import WebKit

/// The website-style welcome page ("mamar. attendance") shown before sign-in.
/// It is bundled in the app (`Welcome/index.html`), so it opens instantly and works offline.
/// Sign in hands over to the employee web app's own ID + PIN screen; people who are signed in never see it.
/// `AppSession` (below) knows whether someone is signed in, from the web app's setToken / clearToken bridge calls.
struct WelcomeView: UIViewRepresentable {
    var onSignIn: (_ lang: String) -> Void
    var onLanguage: (_ lang: String) -> Void

    static let background = UIColor(red: 0x0D / 255, green: 0x10 / 255, blue: 0x1B / 255, alpha: 1)

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        let ucc = config.userContentController
        ucc.add(WebContainer.WeakHandler(context.coordinator), name: "welcome")
        let lang = AppSession.shared.language
        ucc.addUserScript(WKUserScript(source: "window.__alfLang = '\(lang)';", injectionTime: .atDocumentStart, forMainFrameOnly: true))

        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.isOpaque = false
        web.backgroundColor = Self.background
        web.scrollView.backgroundColor = Self.background
        web.scrollView.contentInsetAdjustmentBehavior = .never   // the page pads itself with env(safe-area-inset-*)
        web.scrollView.showsHorizontalScrollIndicator = false
        web.allowsLinkPreview = false
        web.allowsBackForwardNavigationGestures = false
        if let page = Bundle.main.url(forResource: "index", withExtension: "html", subdirectory: "Welcome") {
            web.loadFileURL(page, allowingReadAccessTo: page.deletingLastPathComponent())
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) { context.coordinator.parent = self }

    final class Coordinator: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
        var parent: WelcomeView
        init(_ parent: WelcomeView) { self.parent = parent }

        func userContentController(_ ucc: WKUserContentController, didReceive message: WKScriptMessage) {
            guard let m = message.body as? [String: Any], let op = m["op"] as? String else { return }
            let a = m["args"] as? [String: Any] ?? [:]
            let lang = (a["lang"] as? String) == "en" ? "en" : "ar"
            switch op {
            case "signin":
                UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                parent.onSignIn(lang)
            case "lang":
                parent.onLanguage(lang)
            case "open":
                if let s = a["url"] as? String, let url = URL(string: s), url.scheme == "https" { open(url) }
            case "haptic":
                if (a["kind"] as? String) == "select" { UISelectionFeedbackGenerator().selectionChanged() }
                else { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
            default: break
            }
        }

        // Only the bundled page loads here; any web link opens in an in-app Safari sheet.
        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { return decisionHandler(.cancel) }
            if url.isFileURL || url.scheme == "about" { return decisionHandler(.allow) }
            decisionHandler(.cancel)
            if url.scheme == "https" { open(url) }
        }

        private func open(_ url: URL) {
            let safari = SFSafariViewController(url: url)
            safari.preferredControlTintColor = UIColor(red: 1, green: 0x5B / 255, blue: 0x35 / 255, alpha: 1)
            let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
            guard var top = scene?.windows.first(where: { $0.isKeyWindow })?.rootViewController else {
                UIApplication.shared.open(url); return
            }
            while let next = top.presentedViewController { top = next }
            top.present(safari, animated: true)
        }
    }
}


/// Whether an employee is signed in, and the web app's language. Signed-in people skip the welcome page;
/// signing out brings it back.
final class AppSession: ObservableObject {
    static let shared = AppSession()

    /// The web app calls AlfikrNative.setToken after every sign-in and every launch with a saved session,
    /// and clearToken on sign-out, so the token the location tracker keeps also tells us who is signed in.
    @Published var signedIn = !(UserDefaults.standard.string(forKey: Config.Keys.token) ?? "").isEmpty

    weak var webView: WKWebView?
    private var loaded = false
    private var pendingLang: String?

    /// The language the web app uses (it keeps it in localStorage as fikr.lang); Arabic unless the phone is in another language.
    var language: String {
        if let l = UserDefaults.standard.string(forKey: "alfikr.lang") { return l }
        return (Locale.preferredLanguages.first ?? "ar").hasPrefix("ar") ? "ar" : "en"
    }

    /// Switches the web app to the language picked on the welcome page (again once the page has loaded).
    func setLanguage(_ lang: String) {
        let l = lang == "en" ? "en" : "ar"
        UserDefaults.standard.set(l, forKey: "alfikr.lang")
        if loaded { apply(l) } else { pendingLang = l }
    }

    func pageLoaded() {
        loaded = true
        if let l = pendingLang { pendingLang = nil; apply(l) }
    }

    private func apply(_ l: String) {
        webView?.evaluateJavaScript("""
        (function (l) { try { localStorage.setItem('fikr.lang', l); } catch (e) {}
          if (window.FikrI18n && window.FikrI18n.setLang) window.FikrI18n.setLang(l); })('\(l)');
        """, completionHandler: nil)
    }
}
