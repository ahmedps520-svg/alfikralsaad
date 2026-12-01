#!/usr/bin/env python3
"""App Store Connect automation for the iOS app (run by .github/workflows/ios.yml).

  asc.py prepare             register the bundle ID if needed and make sure the app record exists
  asc.py distribute BUILD    wait for BUILD to finish processing, then publish it on TestFlight:
                             test info + review contact, an "Employees" group with a public link,
                             and submission for Beta App Review. Prints the public install link.

Credentials come from environment variables (GitHub Actions secrets):
  ASC_KEY_ID, ASC_ISSUER_ID, ASC_KEY_P8      App Store Connect API key (Admin role)
  REVIEW_DEMO_ID, REVIEW_DEMO_PIN            employee login Apple's reviewers use (optional but recommended)
"""
import json
import os
import sys
import time

import jwt
import requests

API = "https://api.appstoreconnect.apple.com/v1"
BUNDLE_ID = "art.alfikr.attendance"
APP_NAME = "الفكر الصاعد"
GROUP_NAME = "Employees"
SITE = "https://ahmedps520-svg.github.io/alfikralsaad/"
CONTACT = {
    "contactFirstName": "Alfikr",
    "contactLastName": "Alsaad",
    "contactPhone": "+966125213616",
    "contactEmail": "admin@risingthought.online",
}
DESC_AR = ("تطبيق الحضور والانصراف لموظفي شركة الفكر الصاعد للمقاولات: بصمة بصورة سيلفي وموقع GPS، "
           "رفع أوراق السلامة، ومشاركة الموقع مع جهة العمل أثناء الدوام فقط وبعد موافقة الموظف.")
DESC_EN = ("Attendance app for Alfikr Alsaad Contracting employees: check in/out with a selfie and GPS, "
           "upload safety papers, and share location with the employer only during the shift, after the employee agrees.")
REVIEW_NOTES = (
    "Internal attendance app for one company's field employees (construction sites).\n"
    "LOCATION: on first launch a consent screen explains that location is shared with the employer ONLY during the shift "
    "(between check-in and check-out). Background location (UIBackgroundModes: location) is used only while a shift is open; "
    "the blue location indicator is always shown. When the employee checks out, the server replies shift:false and tracking stops.\n"
    "HOW TO TEST: sign in with the demo ID and PIN, tap the big button to check in (selfie + location), and check out the same way.\n"
    "The admin sees the shift-time locations on a live map in the HR dashboard."
)


def log(*a):
    print(*a, flush=True)


def fail(msg):
    print(f"::error::{msg}", flush=True)
    sys.exit(1)


def token():
    key = os.environ.get("ASC_KEY_P8", "").strip()
    if "BEGIN PRIVATE KEY" not in key:
        fail("ASC_KEY_P8 must be the full contents of the AuthKey_XXXX.p8 file (including the BEGIN/END lines).")
    now = int(time.time())
    return jwt.encode(
        {"iss": os.environ["ASC_ISSUER_ID"].strip(), "iat": now, "exp": now + 1100, "aud": "appstoreconnect-v1"},
        key, algorithm="ES256", headers={"kid": os.environ["ASC_KEY_ID"].strip(), "typ": "JWT"},
    )


def call(method, path, body=None, ok=(200, 201, 204), quiet_codes=()):
    url = path if path.startswith("http") else API + path
    r = None
    for attempt in range(6):  # network blips (DNS, resets) and Apple 429/5xx are retried with backoff
        try:
            r = requests.request(method, url, headers={"Authorization": f"Bearer {token()}", "Content-Type": "application/json"},
                                 data=json.dumps(body) if body is not None else None, timeout=60)
            if r.status_code not in (429, 500, 502, 503, 504):
                break
            log(f"  Apple answered {r.status_code}, retrying…")
        except requests.RequestException as e:
            log(f"  network error ({type(e).__name__}), retrying…")
        time.sleep(min(60, 5 * 2 ** attempt))
    if r is None:
        fail(f"{method} {path}: no answer from App Store Connect after several tries")
    if r.status_code in quiet_codes:
        return None
    if r.status_code not in ok:
        fail(f"{method} {path} → {r.status_code}: {r.text[:600]}")
    return r.json() if r.text else {}


def find_app():
    d = call("GET", f"/apps?filter[bundleId]={BUNDLE_ID}&limit=5")
    apps = [a for a in d.get("data", []) if a["attributes"].get("bundleId") == BUNDLE_ID]
    return apps[0]["id"] if apps else None


def prepare():
    d = call("GET", f"/bundleIds?filter[identifier]={BUNDLE_ID}&limit=20")
    if not any(b["attributes"]["identifier"] == BUNDLE_ID for b in d.get("data", [])):
        call("POST", "/bundleIds", {"data": {"type": "bundleIds", "attributes": {
            "identifier": BUNDLE_ID, "name": "Alfikr Attendance", "platform": "IOS"}}})
        log(f"Registered bundle ID {BUNDLE_ID}")
    else:
        log(f"Bundle ID {BUNDLE_ID} already registered")
    if not find_app():
        fail("The app record does not exist yet (Apple does not allow creating it by API). In App Store Connect → Apps → "
             f"+ → New App, choose: Platform iOS · Name «{APP_NAME}» (or «Alfikr Alsaad Attendance» if taken) · "
             f"Primary language Arabic · Bundle ID {BUNDLE_ID} · SKU alfikr-attendance · Full access. Then re-run this workflow.")
    log("App record found")


def list_builds(app_id, limit=10):
    d = call("GET", f"/builds?filter[app]={app_id}&sort=-uploadedDate&limit={limit}&fields[builds]=version,processingState,uploadedDate,expired")
    return [b["attributes"] | {"id": b["id"]} for b in d.get("data", [])]


def status():
    app_id = find_app() or fail("App record not found.")
    builds = list_builds(app_id, 20)
    log(f"App {app_id}: {len(builds)} build(s) on App Store Connect")
    for b in builds:
        log(f"  build {b['version']}: {b['processingState']}  uploaded {b.get('uploadedDate')}  expired={b.get('expired')}")
    if not builds:
        log("No builds listed. If an upload succeeded but nothing is listed, Apple rejected it while processing — "
            "the reason is in the email Apple sent to the account holder (subject like 'App Store Connect: … has one or more issues').")


def wait_for_build(app_id, version):
    log(f"Waiting for build {version} to finish processing on App Store Connect…")
    deadline = time.time() + 60 * 60
    polls = 0
    while time.time() < deadline:
        d = call("GET", f"/builds?filter[app]={app_id}&filter[version]={version}&limit=1")
        polls += 1
        if not d.get("data") and polls % 10 == 1:
            recent = ", ".join(f"{b['version']}={b['processingState']}" for b in list_builds(app_id, 5)) or "none"
            log(f"  build {version} not listed yet (recent builds: {recent})")
        if d.get("data"):
            b = d["data"][0]
            state = b["attributes"].get("processingState")
            log(f"  build {version}: {state}")
            if state == "VALID":
                return b["id"]
            if state in ("FAILED", "INVALID"):
                fail(f"Build {version} processing {state}. Check App Store Connect for the email from Apple.")
        time.sleep(30)
    fail(f"Build {version} was not processed within 60 min. If it never appeared, Apple rejected it during processing — "
         "check the account holder's email from App Store Connect. To retry publishing without rebuilding, run this "
         f"workflow with mode=distribute and build={version}.")


def ensure_beta_localizations(app_id):
    d = call("GET", f"/apps/{app_id}/betaAppLocalizations?limit=50")
    have = {x["attributes"]["locale"]: x["id"] for x in d.get("data", [])}
    for locale, desc in (("ar-SA", DESC_AR), ("en-US", DESC_EN)):
        attrs = {"description": desc, "feedbackEmail": CONTACT["contactEmail"],
                 "marketingUrl": SITE, "privacyPolicyUrl": SITE + "privacy.html"}
        if locale in have:
            call("PATCH", f"/betaAppLocalizations/{have[locale]}",
                 {"data": {"type": "betaAppLocalizations", "id": have[locale], "attributes": attrs}})
        else:
            call("POST", "/betaAppLocalizations", {"data": {"type": "betaAppLocalizations",
                 "attributes": {"locale": locale, **attrs},
                 "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}}, ok=(201,), quiet_codes=(409,))


def ensure_review_details(app_id):
    d = call("GET", f"/apps/{app_id}/betaAppReviewDetail")
    rid = d["data"]["id"]
    demo_id, demo_pin = os.environ.get("REVIEW_DEMO_ID", "").strip(), os.environ.get("REVIEW_DEMO_PIN", "").strip()
    attrs = dict(CONTACT, notes=REVIEW_NOTES, demoAccountRequired=bool(demo_id and demo_pin))
    if demo_id and demo_pin:
        attrs.update(demoAccountName=demo_id, demoAccountPassword=demo_pin)
    else:
        log("::warning::REVIEW_DEMO_ID / REVIEW_DEMO_PIN not set — Apple's reviewers need a login to test the app.")
    call("PATCH", f"/betaAppReviewDetails/{rid}", {"data": {"type": "betaAppReviewDetails", "id": rid, "attributes": attrs}})


def ensure_group(app_id):
    d = call("GET", f"/apps/{app_id}/betaGroups?limit=50")
    for g in d.get("data", []):
        a = g["attributes"]
        if a.get("name") == GROUP_NAME and not a.get("isInternalGroup"):
            if not a.get("publicLinkEnabled"):
                call("PATCH", f"/betaGroups/{g['id']}", {"data": {"type": "betaGroups", "id": g["id"],
                     "attributes": {"publicLinkEnabled": True, "publicLinkLimitEnabled": False}}})
            return g["id"]
    g = call("POST", "/betaGroups", {"data": {"type": "betaGroups",
             "attributes": {"name": GROUP_NAME, "publicLinkEnabled": True, "publicLinkLimitEnabled": False, "feedbackEnabled": True},
             "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}}, ok=(201,))
    return g["data"]["id"]


def distribute(version):
    app_id = find_app() or fail("App record not found — run `prepare` first.")
    build_id = wait_for_build(app_id, version)
    ensure_beta_localizations(app_id)
    ensure_review_details(app_id)
    # "What to test" for this build (both languages; ignore if Apple already has it)
    for locale, txt in (("ar-SA", "سجّل الحضور ثم الانصراف، وتحقق من ظهور مؤشر الموقع أثناء الدوام فقط."),
                        ("en-US", "Check in, then check out; location is shared only in between.")):
        call("POST", "/betaBuildLocalizations", {"data": {"type": "betaBuildLocalizations",
             "attributes": {"locale": locale, "whatsNew": txt},
             "relationships": {"build": {"data": {"type": "builds", "id": build_id}}}}}, ok=(201,), quiet_codes=(409,))
    group_id = ensure_group(app_id)
    call("POST", f"/betaGroups/{group_id}/relationships/builds",
         {"data": [{"type": "builds", "id": build_id}]}, ok=(204,), quiet_codes=(409,))
    r = call("POST", "/betaAppReviewSubmissions", {"data": {"type": "betaAppReviewSubmissions",
             "relationships": {"build": {"data": {"type": "builds", "id": build_id}}}}}, ok=(201,), quiet_codes=(409, 422))
    log("Submitted for Beta App Review" if r else "Build already submitted / approved for beta testing")
    link = call("GET", f"/betaGroups/{group_id}")["data"]["attributes"].get("publicLink")
    log(f"PUBLIC TESTFLIGHT LINK: {link}")
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as f:
            f.write(f"## iPhone app — build {version}\n\nTestFlight link for employees: **{link}**\n\n"
                    "Employees install Apple's free **TestFlight** app, then open this link. "
                    "The link starts working once Apple approves the beta review (usually within a day).\n")


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[1] not in ("prepare", "distribute", "status"):
        fail("usage: asc.py prepare | distribute BUILD | status")
    if sys.argv[1] == "prepare":
        prepare()
    elif sys.argv[1] == "status":
        status()
    else:
        distribute(sys.argv[2])
