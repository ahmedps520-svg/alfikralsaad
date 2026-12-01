import Foundation
import CoreLocation
import UIKit

/// Shares the employee's location WHILE THEY ARE ON SHIFT — the iOS twin of the Android LocationService.
///
/// Transparency by design:
///  - Runs only after the employee agreed on the consent screen, and only between check-in and check-out.
///  - iOS shows its blue location indicator the whole time (showsBackgroundLocationIndicator = true).
///  - The server is the authority: emp_location_ping replies `shift: false` once the employee checks out,
///    and tracking stops. Nothing is sent outside the shift.
final class ShiftLocationTracker: NSObject, CLLocationManagerDelegate {
    static let shared = ShiftLocationTracker()

    private let manager = CLLocationManager()
    private let defaults = UserDefaults.standard
    private var running = false
    private var lastPost: Date = .distantPast
    private var interval: TimeInterval = Config.defaultInterval
    private var posting = false

    private override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyNearestTenMeters
        manager.distanceFilter = kCLDistanceFilterNone
        manager.activityType = .otherNavigation
        manager.pausesLocationUpdatesAutomatically = false
        UIDevice.current.isBatteryMonitoringEnabled = true
        reevaluate()
    }

    // MARK: - Called from the web app bridge / consent screen

    var hasConsent: Bool { defaults.bool(forKey: Config.Keys.consent) }

    func setConsent(_ agreed: Bool) {
        defaults.set(agreed, forKey: Config.Keys.consent)
        defaults.set(true, forKey: Config.Keys.consentAsked)
        if agreed, manager.authorizationStatus == .notDetermined {
            manager.requestWhenInUseAuthorization()
        }
        reevaluate()
    }

    func setToken(_ token: String) {
        defaults.set(token, forKey: Config.Keys.token)
        reevaluate()
    }

    func clearToken() {
        defaults.removeObject(forKey: Config.Keys.token)
        defaults.set(false, forKey: Config.Keys.shiftOpen)
        reevaluate()
    }

    func setShiftOpen(_ open: Bool) {
        defaults.set(open, forKey: Config.Keys.shiftOpen)
        if open { lastPost = .distantPast } // send a first point right away
        reevaluate()
    }

    // MARK: - Start / stop

    private var shouldRun: Bool {
        let token = defaults.string(forKey: Config.Keys.token) ?? ""
        let status = manager.authorizationStatus
        let authorized = status == .authorizedWhenInUse || status == .authorizedAlways
        return hasConsent && defaults.bool(forKey: Config.Keys.shiftOpen) && !token.isEmpty && authorized
    }

    private func reevaluate() {
        if shouldRun { start() } else { stop() }
    }

    private func start() {
        guard !running else { return }
        running = true
        // Keeps updates coming in the background (UIBackgroundModes: location) with the blue indicator.
        manager.allowsBackgroundLocationUpdates = true
        manager.showsBackgroundLocationIndicator = true
        manager.startUpdatingLocation()
        if manager.authorizationStatus == .authorizedAlways {
            manager.startMonitoringSignificantLocationChanges()
        } else if !defaults.bool(forKey: Config.Keys.askedAlways) {
            // Ask once to upgrade to "Always" so sharing survives the app being closed during a shift.
            defaults.set(true, forKey: Config.Keys.askedAlways)
            manager.requestAlwaysAuthorization()
        }
    }

    private func stop() {
        guard running else { return }
        running = false
        manager.stopUpdatingLocation()
        manager.stopMonitoringSignificantLocationChanges()
        manager.allowsBackgroundLocationUpdates = false
    }

    // MARK: - CLLocationManagerDelegate

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        reevaluate()
        if running, manager.authorizationStatus == .authorizedAlways {
            manager.startMonitoringSignificantLocationChanges()
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard running, let loc = locations.last, loc.horizontalAccuracy >= 0 else { return }
        guard Date().timeIntervalSince(lastPost) >= interval, !posting else { return }
        post(loc)
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // Temporary GPS errors are normal; keep going.
    }

    // MARK: - Network

    private func post(_ loc: CLLocation) {
        guard let token = defaults.string(forKey: Config.Keys.token), !token.isEmpty else { return }
        posting = true
        lastPost = Date()

        var body: [String: Any] = [
            "action": "emp_location_ping",
            "p_token": token,
            "p_lat": loc.coordinate.latitude,
            "p_lng": loc.coordinate.longitude,
            "p_accuracy": Int(loc.horizontalAccuracy.rounded()),
        ]
        if loc.speed >= 0 { body["p_speed"] = loc.speed }
        let level = UIDevice.current.batteryLevel
        if level >= 0 { body["p_battery"] = Int((level * 100).rounded()) }

        var req = URLRequest(url: Config.apiURL, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(Config.anonKey, forHTTPHeaderField: "apikey")
        req.setValue("Bearer \(Config.anonKey)", forHTTPHeaderField: "Authorization")
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)

        // Give the request time to finish if iOS moves the app to the background mid-flight.
        var task: UIBackgroundTaskIdentifier = .invalid
        task = UIApplication.shared.beginBackgroundTask(withName: "alfikr-ping") {
            UIApplication.shared.endBackgroundTask(task)
            task = .invalid
        }

        URLSession.shared.dataTask(with: req) { [weak self] data, response, _ in
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            let json = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            DispatchQueue.main.async {
                guard let self = self else { return }
                self.posting = false
                if code == 401 {
                    self.clearToken() // session ended → stop
                } else if (200..<300).contains(code), let json = json {
                    if let shift = json["shift"] as? Bool, shift == false {
                        self.setShiftOpen(false) // checked out → stop
                    } else if let s = json["interval_s"] as? Double, s >= 15, s <= 1800 {
                        self.interval = s
                    }
                }
                // network errors: keep going, the next location update retries
                if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
            }
        }.resume()
    }
}
