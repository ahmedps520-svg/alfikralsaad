import Foundation

/// Shared constants — the same site and API the web app and the Android app use.
enum Config {
    static let siteURL = URL(string: "https://projects.mamar.site/alfikralsaad/")!
    static let siteHost = "projects.mamar.site"
    // The old GitHub Pages address still forwards here, so treat it as ours too.
    static let siteHosts: Set<String> = ["projects.mamar.site", "ahmedps520-svg.github.io"]
    // Backend on Cloudflare (same as assets/core.js); it checks the employee's session token.
    static let apiURL = URL(string: "https://api.alfikr.workers.dev/functions/v1/api")!
    static let apiHost = "api.alfikr.workers.dev"
    // Old public anon key, still sent for compatibility; the Cloudflare backend ignores it.
    static let anonKey = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJmb3JnZWJhc2UiLCJyZWYiOiJlYXZ2bXlzdmJubGR6YWV2cnRraSIsInJvbGUiOiJhbm9uIiwia2lkIjoiNzM2NzI0ZGMtYzE2My00NTUxLWJhMjItZDYyNTVmNjE2OTAwIiwiaWF0IjoxNzk1MzY1MjkzfQ.cIKnLN2Ssm5Mdbb4FETwph0ti1F4n1D2Ly_Epcg5a1M"

    enum Keys {
        static let token = "alfikr.empToken"        // employee session token (set by the web app)
        static let shiftOpen = "alfikr.shiftOpen"   // true between check-in and check-out
        static let consent = "alfikr.locConsent"    // employee agreed to location sharing
        static let consentAsked = "alfikr.consentAsked"
        static let askedAlways = "alfikr.askedAlways"
    }

    /// Used until the server says otherwise (emp_location_ping returns interval_s).
    static let defaultInterval: TimeInterval = 90
}
