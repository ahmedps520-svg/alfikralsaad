import Foundation

/// Shared constants — the same site and API the web app and the Android app use.
enum Config {
    static let siteURL = URL(string: "https://ahmedps520-svg.github.io/alfikralsaad/")!
    static let siteHost = "ahmedps520-svg.github.io"
    static let apiURL = URL(string: "https://api.forgebase.art/p/eavvmysvbnldzaevrtki/functions/v1/api")!
    // Public anon key (same as assets/core.js). Safe: every table is locked by row-level security
    // and all access goes through the `api` edge function, which checks the employee's session.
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
