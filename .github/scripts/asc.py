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
import hashlib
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
    "Internal attendance app for one company's field employees (Alfikr Alsaad Contracting, construction sites).\n"
    "DISTRIBUTION: UNLISTED. Apple approved our unlisted app distribution request for this app (Apple ID 6841626204), "
    "and the app is set to unlisted distribution in App Store Connect. The version is set to manual release.\n"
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


def raw(method, path, body=None):
    """One App Store Connect request with retries; returns the response (never fails on HTTP status)."""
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
    return r


def call(method, path, body=None, ok=(200, 201, 204), quiet_codes=()):
    r = raw(method, path, body)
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



# ───────────────────────── App Store (unlisted, manual release) ─────────────────────────
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SHOTS = os.path.join(ROOT, "store", "appstore")
EDITABLE = {"PREPARE_FOR_SUBMISSION", "DEVELOPER_REJECTED", "REJECTED", "METADATA_REJECTED", "INVALID_BINARY"}
LISTING = {
    "ar-SA": {
        "name": APP_NAME,
        "subtitle": "بصمة الحضور بالسيلفي والموقع",
        "keywords": "حضور,انصراف,بصمة,موظفين,دوام,سيلفي,موقع,موارد بشرية,الفكر الصاعد",
        "promotionalText": "بصمة حضور وانصراف بضغطة واحدة لموظفي شركة الفكر الصاعد للمقاولات.",
        "description": (
            "تطبيق الحضور والانصراف الرسمي لموظفي شركة الفكر الصاعد للمقاولات.\n\n"
            "• بصمة حضور وانصراف بضغطة واحدة: صورة سيلفي مع موقعك الحالي.\n"
            "• يمكنك تسجيل أكثر من حضور وانصراف في اليوم، والعمل في أي موقع مشروع.\n"
            "• سجلك كاملاً: أيام الحضور، مرات التأخير، وساعات العمل.\n"
            "• تصوير أوراق السلامة ورفعها كملف PDF.\n"
            "• يدعم اللغتين العربية والإنجليزية.\n\n"
            "مشاركة الموقع أثناء الدوام:\n"
            "يشارك التطبيق موقعك مع جهة العمل أثناء الدوام فقط — من تسجيل الحضور حتى تسجيل الانصراف — وذلك بعد موافقتك "
            "في أول تشغيل. يظهر مؤشر الموقع طوال فترة المشاركة، وتتوقف تلقائياً عند الانصراف. لا تتم مشاركة أي موقع خارج الدوام، "
            "ويمكنك إيقافها من إعدادات الهاتف.\n\n"
            "التطبيق مخصص لموظفي الشركة، ويتطلب رقم هوية ورمزاً سرياً تصدره الإدارة."),
    },
    "en-US": {
        "name": "Alfikr Alsaad Attendance",
        "subtitle": "Selfie & location check-in",
        "keywords": "attendance,check in,check out,employees,shift,selfie,location,HR,timesheet,workforce",
        "promotionalText": "One-tap check-in and check-out for Alfikr Alsaad Contracting employees.",
        "description": (
            "The official attendance app for employees of Alfikr Alsaad Contracting.\n\n"
            "• Check in and out with one tap: a selfie plus your current location.\n"
            "• Several check-ins a day, at any project site.\n"
            "• Your full record: days present, late arrivals and hours worked.\n"
            "• Photograph safety papers and upload them as a PDF.\n"
            "• Arabic and English.\n\n"
            "Location sharing during your shift:\n"
            "The app shares your location with your employer only during your shift — from check-in to check-out — after you "
            "agree on first launch. The location indicator is shown the whole time, and sharing stops automatically at check-out. "
            "Nothing is shared outside your shift, and you can turn it off in your phone's settings.\n\n"
            "For company employees only; sign-in needs an ID and PIN issued by HR."),
    },
}
FREQ_FIELDS = {"alcoholTobaccoOrDrugUseOrReferences", "contests", "gamblingSimulated", "gunsOrOtherWeapons",
               "horrorOrFearThemes", "matureOrSuggestiveThemes", "medicalOrTreatmentInformation", "profanityOrCrudeHumor",
               "sexualContentGraphicAndNudity", "sexualContentOrNudity", "violenceCartoonOrFantasy", "violenceRealistic",
               "violenceRealisticProlongedGraphicOrSadistic"}
EXCLUDE_TERRITORIES = {"CHN"}  # China mainland needs extra compliance forms; not distributed there
AGE_SKIP = {"kidsAgeBand", "ageRatingOverride", "ageRatingOverrideV2", "koreaAgeRatingOverride", "developerAgeRatingInfoUrl",
            "gracRatingClassificationNumber"}


def err_fields(r):
    """Attribute names Apple complains about: from the error pointer, or quoted in the error text."""
    import re
    out = []
    try:
        for e in r.json().get("errors", []):
            ptr = (e.get("source") or {}).get("pointer", "")
            if ptr.startswith("/data/attributes/"):
                out.append(ptr.split("/")[-1])
            out += re.findall(r"'([A-Za-z]+)'", e.get("detail") or "")
    except Exception:
        pass
    return out


def patch_adaptive(path, typ, rid, attrs, label):
    """PATCH, and if Apple rejects some attributes (unknown/invalid), adjust those and retry."""
    attrs = dict(attrs)
    for _ in range(12):
        r = raw("PATCH", path, {"data": {"type": typ, "id": rid, "attributes": attrs}})
        if r.status_code in (200, 204):
            return True
        bad = [f for f in err_fields(r) if f in attrs]
        if not bad:
            log(f"::warning::{label}: {r.status_code} {r.text[:400]}")
            return False
        for f in bad:  # False → 'NONE' → drop
            if attrs[f] is False:
                attrs[f] = "NONE"
            else:
                log(f"  {label}: skipping '{f}' ({r.text[:160]})")
                attrs.pop(f)
    return False


def set_app_info(app_id):
    infos = call("GET", f"/apps/{app_id}/appInfos?limit=10")["data"]
    info = next((i for i in infos if (i["attributes"].get("state") or i["attributes"].get("appStoreState")) not in
                 ("READY_FOR_DISTRIBUTION", "READY_FOR_SALE")), infos[0])
    iid = info["id"]
    call("PATCH", f"/appInfos/{iid}", {"data": {"type": "appInfos", "id": iid, "relationships": {
        "primaryCategory": {"data": {"type": "appCategories", "id": "BUSINESS"}}}}})
    have = {x["attributes"]["locale"]: x["id"] for x in call("GET", f"/appInfos/{iid}/appInfoLocalizations?limit=50")["data"]}
    for loc, t in LISTING.items():
        attrs = {"subtitle": t["subtitle"], "privacyPolicyUrl": SITE + "privacy.html"}
        if loc in have:
            patch_adaptive(f"/appInfoLocalizations/{have[loc]}", "appInfoLocalizations", have[loc], attrs, f"app info {loc}")
        else:
            r = raw("POST", "/appInfoLocalizations", {"data": {"type": "appInfoLocalizations",
                    "attributes": {"locale": loc, "name": t["name"], **attrs},
                    "relationships": {"appInfo": {"data": {"type": "appInfos", "id": iid}}}}})
            if r.status_code != 201:
                log(f"::warning::app info {loc}: {r.status_code} {r.text[:300]}")
    # age rating: this is a work app with no objectionable content → everything "none"
    d = call("GET", f"/appInfos/{iid}/ageRatingDeclaration")["data"]
    attrs = {}
    for k, v in d["attributes"].items():
        if k in AGE_SKIP:
            continue
        attrs[k] = "NONE" if k in FREQ_FIELDS or isinstance(v, str) else False
    patch_adaptive(f"/ageRatingDeclarations/{d['id']}", "ageRatingDeclarations", d["id"], attrs, "age rating")
    log("App info, category (Business) and age rating set")


def set_price_and_availability(app_id):
    has_price = False
    r = raw("GET", f"/apps/{app_id}/appPriceSchedule")
    if r.status_code == 200 and r.json().get("data"):
        mp = raw("GET", f"/appPriceSchedules/{r.json()['data']['id']}/manualPrices?limit=1")
        has_price = mp.status_code == 200 and bool(mp.json().get("data"))
    if not has_price:
        pts = call("GET", f"/apps/{app_id}/appPricePoints?filter[territory]=SAU&limit=200")["data"]
        free = next((p for p in pts if float(p["attributes"].get("customerPrice") or 1) == 0.0), None)
        if not free:
            fail("Could not find the free price point")
        r = raw("POST", "/appPriceSchedules", {
            "data": {"type": "appPriceSchedules", "relationships": {
                "app": {"data": {"type": "apps", "id": app_id}},
                "baseTerritory": {"data": {"type": "territories", "id": "SAU"}},
                "manualPrices": {"data": [{"type": "appPrices", "id": "${free}"}]}}},
            "included": [{"type": "appPrices", "id": "${free}", "attributes": {"startDate": None},
                          "relationships": {"appPricePoint": {"data": {"type": "appPricePoints", "id": free["id"]}}}}]})
        log("Price set to Free" if r.status_code == 201 else f"::warning::price: {r.status_code} {r.text[:300]}")
    av = raw("GET", f"/apps/{app_id}/appAvailabilityV2")
    if av.status_code == 200 and av.json().get("data"):
        # keep excluded countries switched off on an existing availability
        url = f"https://api.appstoreconnect.apple.com/v2/appAvailabilities/{av.json()['data']['id']}/territoryAvailabilities?include=territory&limit=200"
        while url:
            d = call("GET", url)
            for ta in d["data"]:
                terr = ((ta.get("relationships") or {}).get("territory") or {}).get("data") or {}
                if terr.get("id") in EXCLUDE_TERRITORIES and ta["attributes"].get("available"):
                    r = raw("PATCH", f"/territoryAvailabilities/{ta['id']}", {"data": {"type": "territoryAvailabilities",
                            "id": ta["id"], "attributes": {"available": False}}})
                    log(f"Removed {terr['id']} from availability" if r.status_code == 200 else
                        f"::warning::could not remove {terr['id']}: {r.status_code} {r.text[:300]}")
            url = (d.get("links") or {}).get("next")
    else:
        terrs = []
        url = "/territories?limit=200"
        while url:
            d = call("GET", url)
            terrs += [t["id"] for t in d["data"] if t["id"] not in EXCLUDE_TERRITORIES]
            url = (d.get("links") or {}).get("next")
        inc = [{"type": "territoryAvailabilities", "id": f"${{t{i}}}", "attributes": {"available": True},
                "relationships": {"territory": {"data": {"type": "territories", "id": t}}}} for i, t in enumerate(terrs)]
        r = raw("POST", "https://api.appstoreconnect.apple.com/v2/appAvailabilities", {
            "data": {"type": "appAvailabilities", "attributes": {"availableInNewTerritories": True}, "relationships": {
                "app": {"data": {"type": "apps", "id": app_id}},
                "territoryAvailabilities": {"data": [{"type": "territoryAvailabilities", "id": x["id"]} for x in inc]}}},
            "included": inc})
        # all countries: employees' Apple IDs may be registered outside Saudi Arabia
        log(f"Available in {len(terrs)} countries" if r.status_code == 201 else f"::warning::availability: {r.status_code} {r.text[:300]}")


def find_version(app_id):
    vs = call("GET", f"/apps/{app_id}/appStoreVersions?filter[platform]=IOS&limit=20")["data"]
    state = lambda v: v["attributes"].get("appVersionState") or v["attributes"].get("appStoreState")
    for v in vs:
        if state(v) in EDITABLE:
            return v["id"], state(v)
    if vs:
        return None, state(vs[0])
    r = call("POST", "/appStoreVersions", {"data": {"type": "appStoreVersions", "attributes": {
        "platform": "IOS", "versionString": "1.0"}, "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}}, ok=(201,))
    return r["data"]["id"], "PREPARE_FOR_SUBMISSION"


def upload_screenshot(set_id, path):
    data = open(path, "rb").read()
    r = call("POST", "/appScreenshots", {"data": {"type": "appScreenshots",
             "attributes": {"fileName": os.path.basename(path), "fileSize": len(data)},
             "relationships": {"appScreenshotSet": {"data": {"type": "appScreenshotSets", "id": set_id}}}}}, ok=(201,))
    sid = r["data"]["id"]
    for op in r["data"]["attributes"]["uploadOperations"]:
        chunk = data[op["offset"]:op["offset"] + op["length"]]
        hdr = {h["name"]: h["value"] for h in op.get("requestHeaders", [])}
        requests.request(op["method"], op["url"], headers=hdr, data=chunk, timeout=180).raise_for_status()
    call("PATCH", f"/appScreenshots/{sid}", {"data": {"type": "appScreenshots", "id": sid,
         "attributes": {"uploaded": True, "sourceFileChecksum": hashlib.md5(data).hexdigest()}}})


def set_screenshots(loc_id, lang):
    files = [os.path.join(SHOTS, f"screenshot-{lang}-{i}.png") for i in range(1, 5)]
    sets = call("GET", f"/appStoreVersionLocalizations/{loc_id}/appScreenshotSets?limit=50")["data"]
    st = next((x for x in sets if x["attributes"]["screenshotDisplayType"] == "APP_IPHONE_67"), None)
    if not st:
        st = call("POST", "/appScreenshotSets", {"data": {"type": "appScreenshotSets",
                  "attributes": {"screenshotDisplayType": "APP_IPHONE_67"},
                  "relationships": {"appStoreVersionLocalization": {"data": {"type": "appStoreVersionLocalizations", "id": loc_id}}}}},
                  ok=(201,))["data"]
    existing = call("GET", f"/appScreenshotSets/{st['id']}/appScreenshots?limit=20")["data"]
    ok_now = [x for x in existing if ((x["attributes"].get("assetDeliveryState") or {}).get("state") in ("COMPLETE", "UPLOAD_COMPLETE"))]
    if len(ok_now) == len(files) == len(existing):
        log(f"  screenshots {lang}: already uploaded")
        return
    for x in existing:
        call("DELETE", f"/appScreenshots/{x['id']}", ok=(204,))
    for f in files:
        upload_screenshot(st["id"], f)
    log(f"  screenshots {lang}: uploaded {len(files)}")


def set_version(app_id, vid):
    patch_adaptive(f"/appStoreVersions/{vid}", "appStoreVersions", vid,
                   {"copyright": "2026 Alfikr Alsaad Contracting", "releaseType": "MANUAL"}, "version")
    have = {x["attributes"]["locale"]: x["id"] for x in
            call("GET", f"/appStoreVersions/{vid}/appStoreVersionLocalizations?limit=50")["data"]}
    for loc, t in LISTING.items():
        attrs = {"description": t["description"], "keywords": t["keywords"], "promotionalText": t["promotionalText"],
                 "supportUrl": SITE + "support.html", "marketingUrl": SITE}
        if loc in have:
            lid = have[loc]
            patch_adaptive(f"/appStoreVersionLocalizations/{lid}", "appStoreVersionLocalizations", lid, attrs, f"listing {loc}")
        else:
            lid = call("POST", "/appStoreVersionLocalizations", {"data": {"type": "appStoreVersionLocalizations",
                       "attributes": {"locale": loc, **attrs},
                       "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": vid}}}}}, ok=(201,))["data"]["id"]
        set_screenshots(lid, "ar" if loc.startswith("ar") else "en")
    log("Listing texts and screenshots set (Arabic + English)")
    builds = [b for b in list_builds(app_id, 20) if b["processingState"] == "VALID" and not b.get("expired")]
    if not builds:
        fail("No valid build to attach — run the iOS app workflow first.")
    want = os.environ.get("ASC_BUILD", "").strip()
    if want:
        builds = [b for b in builds if str(b["version"]) == want] or fail(f"Build {want} is not a valid build on App Store Connect.")
    call("PATCH", f"/appStoreVersions/{vid}/relationships/build", {"data": {"type": "builds", "id": builds[0]["id"]}})
    log(f"Build {builds[0]['version']} attached")
    demo_id, demo_pin = os.environ.get("REVIEW_DEMO_ID", "").strip(), os.environ.get("REVIEW_DEMO_PIN", "").strip()
    attrs = dict(CONTACT, notes=REVIEW_NOTES, demoAccountRequired=bool(demo_id and demo_pin))
    if demo_id and demo_pin:
        attrs.update(demoAccountName=demo_id, demoAccountPassword=demo_pin)
    r = raw("GET", f"/appStoreVersions/{vid}/appStoreReviewDetail")
    if r.status_code == 200 and r.json().get("data"):
        rid = r.json()["data"]["id"]
        patch_adaptive(f"/appStoreReviewDetails/{rid}", "appStoreReviewDetails", rid, attrs, "review details")
    else:
        call("POST", "/appStoreReviewDetails", {"data": {"type": "appStoreReviewDetails", "attributes": attrs,
             "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": vid}}}}}, ok=(201,))
    log("Review contact, notes and demo login set")


def submit(app_id, vid):
    subs = call("GET", f"/reviewSubmissions?filter[app]={app_id}&filter[platform]=IOS&limit=20")["data"]
    for sb in subs:
        st = sb["attributes"].get("state")
        if st in ("WAITING_FOR_REVIEW", "IN_REVIEW"):
            log(f"Already submitted — Apple status: {st}")
            return True
    # A rejected submission stays open as UNRESOLVED_ISSUES: resubmit that one instead of starting a new one.
    sub = next((sb for sb in subs if sb["attributes"].get("state") == "UNRESOLVED_ISSUES"), None) or \
          next((sb for sb in subs if sb["attributes"].get("state") == "READY_FOR_REVIEW"), None)
    if not sub:
        sub = call("POST", "/reviewSubmissions", {"data": {"type": "reviewSubmissions", "attributes": {"platform": "IOS"},
                   "relationships": {"app": {"data": {"type": "apps", "id": app_id}}}}}, ok=(201,))["data"]
    r = raw("POST", "/reviewSubmissionItems", {"data": {"type": "reviewSubmissionItems", "relationships": {
            "reviewSubmission": {"data": {"type": "reviewSubmissions", "id": sub["id"]}},
            "appStoreVersion": {"data": {"type": "appStoreVersions", "id": vid}}}}})
    if r.status_code != 201:
        items = call("GET", f"/reviewSubmissions/{sub['id']}/items?limit=10").get("data", [])
        if not items:
            log(f"::error::Apple would not add version 1.0 to the review submission ({r.status_code}). What is missing:")
            for e in r.json().get("errors", []):
                log(f"   - {e.get('code')}: {e.get('title')} — {e.get('detail')}")
                for a in ((e.get("meta") or {}).get("associatedErrors") or {}).values():
                    for x in a:
                        log(f"       · {x.get('code')}: {x.get('detail') or x.get('title')}")
            return False
    if sub["attributes"].get("state") == "UNRESOLVED_ISSUES":
        # Apple wants each rejected item marked as resolved before the submission can go back.
        for it in call("GET", f"/reviewSubmissions/{sub['id']}/items?limit=10").get("data", []):
            ir = raw("PATCH", f"/reviewSubmissionItems/{it['id']}", {"data": {"type": "reviewSubmissionItems",
                     "id": it["id"], "attributes": {"resolved": True}}})
            log(f"Review item {it['attributes'].get('state')} marked resolved: {ir.status_code}")
    r = raw("PATCH", f"/reviewSubmissions/{sub['id']}", {"data": {"type": "reviewSubmissions", "id": sub["id"],
            "attributes": {"submitted": True}}})
    if r.status_code != 200:
        log(f"::error::Apple did not accept the submission yet: {r.status_code}")
        for e in r.json().get("errors", []):
            log(f"   - {e.get('title')}: {e.get('detail')}")
            for a in ((e.get("meta") or {}).get("associatedErrors") or {}).values():
                for x in a:
                    log(f"       · {x.get('code')}: {x.get('detail') or x.get('title')}")
        log("If it mentions App Privacy / data usage: fill in App Store Connect → App Privacy, then run this workflow again.")
        return False
    log("SUBMITTED for App Store review (manual release, unlisted distribution).")
    return True


def appstore():
    app_id = find_app() or fail("App record not found.")
    raw("PATCH", f"/apps/{app_id}", {"data": {"type": "apps", "id": app_id,
        "attributes": {"contentRightsDeclaration": "DOES_NOT_USE_THIRD_PARTY_CONTENT"}}})
    set_app_info(app_id)
    set_price_and_availability(app_id)
    vid, state = find_version(app_id)
    if not vid:
        log(f"Version 1.0 is not editable now (Apple status: {state}). Nothing to change.")
        return
    set_version(app_id, vid)
    ok = submit(app_id, vid)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a") as f:
            f.write("## App Store\n\n" + ("Submitted for review ✓\n" if ok else "Listing ready; submission needs the App Privacy answers first (see log).\n")
                    + f"\nApp Store link (works once released): https://apps.apple.com/app/id{app_id}\n")
    if not ok:
        sys.exit(1)


def release():
    app_id = find_app() or fail("App record not found.")
    vs = call("GET", f"/apps/{app_id}/appStoreVersions?filter[platform]=IOS&limit=5")["data"]
    v = next((x for x in vs if (x["attributes"].get("appVersionState") or x["attributes"].get("appStoreState"))
              in ("PENDING_DEVELOPER_RELEASE",)), None)
    if not v:
        fail("No approved version waiting for release (states: " + ", ".join(
            (x["attributes"].get("appVersionState") or x["attributes"].get("appStoreState") or "?") for x in vs) + ")")
    call("POST", "/appStoreVersionReleaseRequests", {"data": {"type": "appStoreVersionReleaseRequests",
         "relationships": {"appStoreVersion": {"data": {"type": "appStoreVersions", "id": v["id"]}}}}}, ok=(201,))
    log(f"Released. App Store link: https://apps.apple.com/app/id{app_id}")


def make_public():
    """Version already submitted: release automatically after approval, and no 'unlisted' note for the reviewer."""
    app_id = find_app() or fail("App record not found.")
    vs = call("GET", f"/apps/{app_id}/appStoreVersions?filter[platform]=IOS&limit=5")["data"]
    v = vs[0]
    st = v["attributes"].get("appVersionState") or v["attributes"].get("appStoreState")
    log(f"Version {v['attributes'].get('versionString')}: {st}, release type {v['attributes'].get('releaseType')}")
    r = raw("PATCH", f"/appStoreVersions/{v['id']}", {"data": {"type": "appStoreVersions", "id": v["id"],
            "attributes": {"releaseType": "AFTER_APPROVAL"}}})
    log("Release type → automatic after approval" if r.status_code == 200 else
        f"Release type can't change while in review ({r.status_code}) — run action=release after approval")
    rd = raw("GET", f"/appStoreVersions/{v['id']}/appStoreReviewDetail")
    if rd.status_code == 200 and rd.json().get("data"):
        rid = rd.json()["data"]["id"]
        r = raw("PATCH", f"/appStoreReviewDetails/{rid}", {"data": {"type": "appStoreReviewDetails", "id": rid,
                "attributes": {"notes": REVIEW_NOTES}}})
        log("Review notes updated (no unlisted request)" if r.status_code == 200 else
            f"Review notes can't change while in review ({r.status_code})")


def cancel_review():
    """Takes the version out of App Review (like Cancel Submission in App Store Connect), so a build can be swapped."""
    app_id = find_app() or fail("App record not found.")
    for sb in call("GET", f"/reviewSubmissions?filter[app]={app_id}&filter[platform]=IOS&limit=20")["data"]:
        st = sb["attributes"].get("state")
        if st in ("WAITING_FOR_REVIEW", "IN_REVIEW", "UNRESOLVED_ISSUES"):
            r = raw("PATCH", f"/reviewSubmissions/{sb['id']}", {"data": {"type": "reviewSubmissions", "id": sb["id"],
                    "attributes": {"canceled": True}}})
            log(f"Review submission {sb['id'][:8]} ({st}) cancel: {r.status_code}")
            if r.status_code != 200:
                for e in r.json().get("errors", []):
                    log(f"   - {e.get('title')}: {e.get('detail')}")
    for _ in range(20):
        states = [sb["attributes"].get("state") for sb in
                  call("GET", f"/reviewSubmissions?filter[app]={app_id}&filter[platform]=IOS&limit=20")["data"]]
        vs = call("GET", f"/apps/{app_id}/appStoreVersions?filter[platform]=IOS&limit=5")["data"]
        vst = vs[0]["attributes"].get("appVersionState") or vs[0]["attributes"].get("appStoreState")
        log(f"  submissions: {states}; version: {vst}")
        if "CANCELING" not in states and vst in EDITABLE:
            return
        time.sleep(15)


def review_status():
    """What App Review decided: App Store version + review submission, and the TestFlight beta review."""
    app_id = find_app() or fail("App record not found.")
    for v in call("GET", f"/apps/{app_id}/appStoreVersions?filter[platform]=IOS&limit=5")["data"]:
        a = v["attributes"]
        log(f"App Store version {a.get('versionString')}: {a.get('appVersionState') or a.get('appStoreState')} (release {a.get('releaseType')})")
    for sb in call("GET", f"/reviewSubmissions?filter[app]={app_id}&limit=10")["data"]:
        a = sb["attributes"]
        log(f"Review submission {sb['id'][:8]}: {a.get('state')} submitted {a.get('submittedDate')}")
        r = raw("GET", f"/reviewSubmissions/{sb['id']}/items?limit=10")
        if r.status_code == 200:
            for it in r.json().get("data", []):
                log(f"   item: {it['attributes'].get('state')}")
    for b in list_builds(app_id, 3):
        r = raw("GET", f"/builds/{b['id']}/betaAppReviewSubmission")
        st = (r.json().get("data") or {}).get("attributes", {}).get("betaReviewState") if r.status_code == 200 else None
        log(f"TestFlight build {b['version']}: beta review {st}")

if __name__ == "__main__":
    cmds = ("prepare", "distribute", "status", "appstore", "release", "public", "review", "cancel")
    if len(sys.argv) < 2 or sys.argv[1] not in cmds:
        fail("usage: asc.py prepare | distribute BUILD | status | appstore | release")
    if sys.argv[1] == "prepare":
        prepare()
    elif sys.argv[1] == "status":
        status()
    elif sys.argv[1] == "appstore":
        appstore()
    elif sys.argv[1] == "release":
        release()
    elif sys.argv[1] == "public":
        make_public()
    elif sys.argv[1] == "review":
        review_status()
    elif sys.argv[1] == "cancel":
        cancel_review()
    else:
        distribute(sys.argv[2])
