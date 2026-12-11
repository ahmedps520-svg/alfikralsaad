package art.alfikr.attendance;

/** Shared constants. The site and API are the same ones the web app uses. */
public final class Config {
    private Config() {}

    // The employee web app (hosted on GitHub Pages). The Android app is a shell around it
    // plus the background location service.
    static final String SITE_URL = "https://projects.mamar.site/alfikralsaad/";
    static final String SITE_HOST = "projects.mamar.site";
    // The old GitHub Pages address still forwards here, so treat it as ours too.
    static final String OLD_SITE_HOST = "ahmedps520-svg.github.io";

    // ForgeBase project API (same values as assets/core.js). The anon key is public and safe:
    // every table is locked by row-level security; all access goes through the `api` function.
    static final String API_URL = "https://api.forgebase.art/p/eavvmysvbnldzaevrtki/functions/v1/api";
    static final String ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJmb3JnZWJhc2UiLCJyZWYiOiJlYXZ2bXlzdmJubGR6YWV2cnRraSIsInJvbGUiOiJhbm9uIiwia2lkIjoiNzM2NzI0ZGMtYzE2My00NTUxLWJhMjItZDYyNTVmNjE2OTAwIiwiaWF0IjoxNzk1MzY1MjkzfQ.cIKnLN2Ssm5Mdbb4FETwph0ti1F4n1D2Ly_Epcg5a1M";

    // Free distribution (no Google Play): the APK and a small version file live on the GitHub release.
    static final String APK_URL = "https://github.com/ahmedps520-svg/alfikralsaad/releases/download/android-latest/alfikr-attendance.apk";
    static final String UPDATE_URL = "https://github.com/ahmedps520-svg/alfikralsaad/releases/download/android-latest/version.json";

    static final String PREFS = "alfikr";
    static final String KEY_TOKEN = "emp_token";       // employee session token (set by the web app via the JS bridge)
    static final String KEY_CONSENT = "loc_consent";   // true once the employee agreed to location sharing

    static final String CHANNEL_ID = "alfikr_location";
    static final int NOTIF_ID = 4201;

    // Fallback cadence if the server does not say otherwise (the server normally returns interval_s).
    static final long DEFAULT_INTERVAL_MS = 90_000L;
}
