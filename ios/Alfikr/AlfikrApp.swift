import SwiftUI

@main
struct AlfikrApp: App {
    init() {
        _ = ShiftLocationTracker.shared // resumes sharing if a shift was open when the app was closed
    }

    var body: some Scene {
        WindowGroup { RootView() }
    }
}

/// The employee web app. Before sign-in it opens on the welcome page (what the app is, how it works, Sign in);
/// the web app loads behind it, so Sign in goes straight to the ID + PIN screen. Signed-in people skip it.
/// The location-sharing consent screen comes after the welcome page, before the employee signs in.
struct RootView: View {
    @AppStorage(Config.Keys.consentAsked) private var consentAsked = false
    @ObservedObject private var session = AppSession.shared
    @State private var showWelcome = !AppSession.shared.signedIn

    var body: some View {
        ZStack {
            Color(red: 5/255, green: 59/255, blue: 55/255).ignoresSafeArea() // behind the status bar
            WebContainer().ignoresSafeArea(.container, edges: .bottom)
            if showWelcome {
                WelcomeView(onSignIn: { lang in
                    session.setLanguage(lang)
                    showWelcome = false
                }, onLanguage: { lang in
                    session.setLanguage(lang)
                })
                .ignoresSafeArea()
                .background(Color(WelcomeView.background).ignoresSafeArea())
                .transition(.opacity)
                .zIndex(1)
            }
        }
        .animation(.easeInOut(duration: 0.3), value: showWelcome)
        .onChange(of: session.signedIn) { on in
            // signed in (also people updating from an older version) → skip it; signed out → show it again
            showWelcome = !on
        }
        .fullScreenCover(isPresented: Binding(get: { !consentAsked && !showWelcome }, set: { _ in })) {
            ConsentView { agreed in
                ShiftLocationTracker.shared.setConsent(agreed)
                consentAsked = true
            }
        }
    }
}
