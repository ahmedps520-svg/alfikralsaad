# الفكر الصاعد · نظام الحضور والانصراف

A simple, Arabic-first, phone-first attendance app. Employees confirm they arrived at work with one tap, and an admin dashboard shows who is in, late, absent, or gone home.

- **Employee app:** `index.html`
- **Admin dashboard:** `admin.html`
- **Live site:** https://ahmedps520-svg.github.io/alfikralsaad/

## Features

**Employees (phone)**
- Sign in with their **national ID / Iqama number** (10 digits) and a numeric PIN. Arabic numerals are accepted. An employee whose ID has not been added yet can still sign in with their mobile number.
- One big button: **check in**, then it becomes an orange **check out** (leave work). Employees can check in and out several times a day, e.g. when moving to another site. Today's prints appear as a timeline, and hours worked add up across all periods.
- **Proof of presence (works at any site):** every check-in and check-out needs
  1. a **live selfie** taken with the in-app front camera (no gallery uploads), stamped with the time and GPS position;
  2. the phone's **GPS position** (location must be on), which is logged with its accuracy;
  3. optionally, the **site name** ("where are you working today?"), with recent sites suggested.
- **Safety papers (أوراقي):** photograph each page with the rear camera (or pick photos). The app improves the contrast and builds **one PDF on the phone**, which the employee names (e.g. "تصريح عمل") and uploads. Employees can open everything they've uploaded.
- Work timer, today's shift, the last 7 days at a glance, and a full 30-day history.
- Can be installed to the home screen (PWA manifest), with light and dark mode.

**Admin**
- **Sign-in:** username + password, with a show-password button. **Forgot password** emails a 6-digit code to the **company email** (valid 10 minutes, 5 tries, once); a backup code created in Settings also works. Only hashes of the codes are stored. Changing the password or the company email needs the current password.
- **Today:** attendance rate, present, late, absent and checked-out counts, and a 7-day chart. Filter by department, site and status, send an absent employee a **WhatsApp reminder**, and **print the daily sheet**. Tap a row for every print of that day with selfies and map links. Refreshes every 30 seconds.
- **Employees:** name, ID number, contact mobile and PIN for everyone, with filters by department and status. Tap an employee to change their working hours, or use **Bulk hours** to set the same hours for many at once. **Export to Excel**, and **import from Excel/CSV** to add or update many employees (with a template, a preview and per-row errors). Reset PINs and share sign-in details straight to the employee's WhatsApp.
- **Prints:** **one row per employee per day** with all of that day's prints, total time worked and a photo; tap a row for every selfie and map link. **Search for an employee** by name, ID, mobile or department (searches the whole period on the server). Quick ranges (today, this week, this month…), and audit filters for **forgotten check-outs** and **weak GPS**. Three reports for the chosen range: an **Excel attendance file** (check-in/check-out pairs plus every print), a **payroll summary** (working, present, absent and late days, late minutes, hours worked, overtime, forgotten check-outs) and a **printable report** with one row per employee per day. The exports and the printed report follow the search. The printed daily sheet has a date column.
- **Safety papers:** every PDF uploaded by employees, newest first, filterable by employee. You can open, view the details of and delete each one.
- **Settings:** company name, phone and email, and the **general manager's mobile** (shown on printed sheets next to the approval line), time zone, late grace minutes, weekly days off, admin username, password and recovery code.

## Languages

Arabic is the default. A clear **عربي | EN** switch sits on both sign-in screens, in the header of every screen, in the employee's Account page and in the admin Settings. The choice is remembered on each device. English switches the whole layout to left-to-right and formats dates, times and numbers in English. Names, sites and other data people type stay as they are. Translations live in `assets/i18n.js`.

## How it works

The site is plain static HTML, CSS and JS, with no build step. GitHub Pages serves it from the `gh-pages` branch, which `.github/workflows/pages.yml` keeps mirrored from `main`.

The backend is [ForgeBase](https://forgebase.art/docs), project **Alfikr Alsaad** (`eavvmysvbnldzaevrtki`):

- The SQLite tables are defined in `forgebase/schema.sql`. Each one has row-level security on and **no policies**, so the public anon key can't read or write them directly.
- `forgebase/functions/api/index.js` holds the code for the `api` edge function, which is the only way in. It checks employee PINs and the admin password (stored as PBKDF2 hashes) and session tokens (stored as SHA-256 hashes), and rate-limits repeated failed logins. It also refuses any check-in without a real selfie image and a GPS position.
- `assets/xlsx.js` writes and reads Excel files in the browser with no external library; `assets/admin-reports.js` builds the Excel exports, the payroll summary, the import and the printed sheets.
- Recovery emails go through ForgeBase's email API (`EMAIL_API_KEY` project secret). The project sends with ForgeBase's **Platform SMTP** (the Gmail account set in ForgeBase settings); `EMAIL_FROM_ADDRESS` is that mailbox, and the company name is shown as the sender.
- The admin password and recovery code are stored as PBKDF2 hashes, and repeated wrong attempts are locked out for a while.
- PINs are stored twice: as a PBKDF2 hash for sign-in, and AES-GCM encrypted (key in the `PIN_KEY` project secret) so the admin can view them.
- Every print is a row in `punches`, and `attendance` keeps the daily summary.
- Selfies live in the **private** storage bucket `selfies`, and safety-paper PDFs (built on the phone by `assets/pdf.js`) live in the private bucket `documents`, listed in the `documents` table. The admin dashboard gets signed links that expire after one hour.
- CORS is limited to `https://ahmedps520-svg.github.io`.

To change the backend, edit `forgebase/functions/api/index.js` and redeploy it from the ForgeBase dashboard (Edge Functions → api), or ask Claude to do it with the ForgeBase MCP.

## Live location (during a shift, with consent)

Employees can share their location **only while on shift** (checked in, not yet checked out) and only after agreeing on first run. Off-shift nothing is shared.

- The `locations` table stores points; `emp_location_ping` saves one only while `attendance.last_in` is set, and tells the app to stop at checkout. `admin_live` and `admin_trail` feed the dashboard.
- Dashboard **Map** tab (`assets/admin.js`, Leaflet vendored under `assets/vendor/leaflet/`, OpenStreetMap tiles) shows who is on shift now, their latest point, battery and freshness, and a per-worker path for the day.
- The **Android app** (`android/`) is a WebView of this site plus a foreground location service (`LocationService`) that pings `emp_location_ping` during a shift. It shows a permanent notification the whole time (Android requirement and by design). The web app drives it through the `window.AlfikrNative` bridge (`assets/core.js`, wired in `assets/app.js`): session token on login, shift open/closed after each punch.
- The APK is built by GitHub Actions (`.github/workflows/android.yml`) — the runner has the Android SDK. With no signing secret it builds an installable **debug** APK; set repo secrets `ANDROID_KEYSTORE_B64`, `ANDROID_STORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` for a stable **release** signature (so updates install over old versions). The APK is published to the `android-latest` GitHub Release. **Never commit a keystore** — this repo is public.

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## iPhone app (`ios/`)

The iOS twin of the Android app: the same site in a `WKWebView`, the same `window.AlfikrNative` bridge (injected before the page scripts run), and `ShiftLocationTracker` (CoreLocation) that shares location **only between check-in and check-out**, after a first-run consent screen, with iOS's blue location indicator always shown. The project is described in `ios/project.yml` (XcodeGen), so there is no hand-edited `.pbxproj`.

`.github/workflows/ios.yml` runs on a GitHub macOS runner:

1. Always: generates the project and compiles it (no signing needed) — proves the app builds.
2. When the App Store Connect secrets are set: registers the bundle ID `art.alfikr.attendance`, archives, signs (Xcode cloud-managed signing via the API key), uploads to App Store Connect, then `.github/scripts/asc.py` publishes the build on **TestFlight**: test info, review contact + demo login, an "Employees" group with a **public link**, and Beta App Review submission. The link is printed in the run summary.
3. Monthly: rebuilds so employees always have a non-expired TestFlight build (they expire after 90 days).

Repository secrets used: `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (App Store Connect API key, Admin role), `APPLE_TEAM_ID`, and `REVIEW_DEMO_ID` / `REVIEW_DEMO_PIN` (the "Apple Review" demo employee used by Apple's reviewers). The privacy policy Apple asks for is `privacy.html`.

## Google Play & the download screen

- `store/GOOGLE_PLAY_SETUP.md` — the account-owner steps for Google Play, with every form answer ready to paste. `store/play/` holds the listing graphics (512 icon, 1024×500 feature graphic, 1080×1920 screenshots, Arabic + English).
- The Android app targets API 36 (Play requirement since Aug 2026), builds a signed `.aab` with the upload key from the `ANDROID_*` secrets, and uploads to Play when `PLAY_SERVICE_ACCOUNT_JSON` is set and `android/play.json` has `"upload": true`.
- `APP_LINKS` in `assets/core.js`: once both store links are filled in, the employee website shows a "download the app" screen in normal browsers (the apps still load the site inside them; `?web=1` opens the site anyway). The admin dashboard is unaffected.
