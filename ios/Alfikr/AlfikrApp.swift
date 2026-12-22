import SwiftUI

@main
struct AlfikrApp: App {
    @AppStorage(Config.Keys.consentAsked) private var consentAsked = false

    init() {
        _ = ShiftLocationTracker.shared // resumes sharing if a shift was open when the app was closed
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                Color(red: 5/255, green: 59/255, blue: 55/255).ignoresSafeArea() // behind the status bar
                WebContainer().ignoresSafeArea(.container, edges: .bottom)
            }
            .fullScreenCover(isPresented: Binding(get: { !consentAsked }, set: { _ in })) {
                ConsentView { agreed in
                    ShiftLocationTracker.shared.setConsent(agreed)
                    consentAsked = true
                }
            }
        }
    }
}
