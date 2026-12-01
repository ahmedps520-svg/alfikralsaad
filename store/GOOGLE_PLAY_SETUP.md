# Google Play — setup guide (Alfikr Alsaad Attendance)

Everything technical is already done: the app is built for Android 16 (required since Aug 2026), signed, and the store graphics and texts are ready below. Google only lets the **account owner** do the steps in this guide. Follow them in order; every answer is ready to copy.

- Package name: `art.alfikr.attendance`
- Store graphics: [`store/play/`](play/) in this repository (icon, feature graphic, 8 screenshots — Arabic and English)
- Latest Play bundle (.aab) and APK: https://github.com/ahmedps520-svg/alfikralsaad/releases/tag/android-latest
- Privacy policy: https://ahmedps520-svg.github.io/alfikralsaad/privacy.html

---

## Step 1 — Create the developer account (one time, US$25)

Go to **play.google.com/console/signup**.

- **Organization account (recommended for a company).** The company is shown as the publisher. Needs a **D-U-N-S number** — if you enrolled in Apple's developer program as an organization, you already have one; use the same. No testing-period rule.
- **Personal account.** Faster, but your personal name is shown as the publisher, and Google requires a **closed test with at least 12 testers for 14 days in a row** before the app can go public (see Step 7 — your employees can be the testers).

Google verifies your identity (ID document, payment profile) and asks you to confirm an Android phone with the **Play Console** app. This can take a few days.

## Step 2 — Add the upload key to GitHub (one time)

Open the file **github-secrets.txt** I sent you and add its 4 secrets in GitHub → this repository → **Settings → Secrets and variables → Actions → New repository secret**. Then tell me; I'll build the signed `.aab`.

Keep that file somewhere private and safe (for example a password manager). It is the key Google uses to recognise your updates.

## Step 3 — Create the app in Play Console

**Home → Create app**:

| Field | Value |
|---|---|
| App name | `الفكر الصاعد - الحضور` |
| Default language | Arabic – ar |
| App or game | App |
| Free or paid | Free |
| Declarations | tick both boxes |

## Step 4 — Upload the first version (Google requires the first one by hand)

1. Download **alfikr-attendance.aab** from the release page above.
2. Play Console → your app → **Test and release → Testing → Internal testing → Create new release**.
3. When asked about app signing, choose **Use Google-generated key** (recommended) and continue.
4. Upload the `.aab`. Release name and notes fill themselves; add a note if you like: `الإصدار الأول`.
5. **Next → Save → Go to overview → Send/Start rollout to internal testing.**
6. **Testers** tab → create an email list with your own Gmail → copy the **join link** and open it on your phone to install.

After this first upload, tell me: I'll switch on automatic uploads (Step 8) so every update goes to Play by itself.

## Step 5 — App content (Policy and programs → App content)

**Privacy policy:** `https://ahmedps520-svg.github.io/alfikralsaad/privacy.html`

**App access:** *All or some functionality is restricted* → Add instructions:
- Name: `Employee login`
- Username / ID: `1000000009`
- Password / PIN: `1098`
- Other information: `Employee app. Sign in with the national ID and PIN above, tap the big button to check in (selfie + location), then check out the same way. Location is shared with the employer only between check-in and check-out.`

**Ads:** No, my app does not contain ads.

**Content rating:** start the questionnaire → email your contact email → category **All other app types** → answer **No** to every question (no violence, sexuality, language, drugs, gambling, user-to-user chat, etc.). Expected rating: Everyone / 3+.

**Target audience:** **18 and over** only. "Appeal to children": No.

**News app:** No. **Government app:** No. **Financial features:** My app doesn't provide any financial features. **Health:** none.

**Data safety** — answer like this:
- Does your app collect or share user data? **Yes**. Encrypted in transit? **Yes**. Can users request deletion? **Yes** (by contacting the company; also written in the privacy policy).
- Data types collected (all **Collected**, not shared; **required**, not optional; processed for **App functionality**; collected by the app, not ephemeral):
  - **Location → Precise location** (check-in position, and location during the shift)
  - **Personal info → Name, Phone number, User IDs** (national ID / Iqama)
  - **Photos and videos → Photos** (check-in selfie)
  - **Files and docs** (safety-paper PDFs)
- Everything else: not collected.

**Foreground service permissions** → **Location**:
- Feature description: `During a work shift (from check-in to check-out), after the employee agrees on an in-app consent screen, the app shares the employee's location with their employer so HR can see field staff on site. A persistent notification is shown the whole time. Sharing stops automatically at check-out.`
- Impact if deferred or interrupted: `The employer would not see where field employees are during their shift.`
- Video link: record the phone screen (see *Video* below), upload it to YouTube as **Unlisted**, paste the link.

**Location permissions / location button declaration** (if Play Console shows it): choose **Live tracking** — `Shares the employee's location with the employer during the work shift only, with consent and a persistent notification.`

### Video (about 30 seconds, for the foreground-service declaration)
Use Android's built-in **Screen record** (swipe down → Screen record) on a phone with the app installed:
1. Open the app → the consent screen → tap **أوافق** → allow location.
2. Sign in, tap the big button → selfie → check in.
3. Swipe down: show the **"مشاركة الموقع مفعّلة أثناء الدوام"** notification.
4. Tap check-out → swipe down: the notification is gone.

## Step 6 — Store listing (Grow users → Store presence → Main store listing)

Category: **Business**. Contact email: `admin@risingthought.online`. Website: `https://ahmedps520-svg.github.io/alfikralsaad/`.

Graphics (from `store/play/`): App icon `icon-512.png` · Feature graphic `feature-graphic-ar.png` · Phone screenshots `screenshot-ar-1.png` … `screenshot-ar-4.png`.

**App name:** `الفكر الصاعد - الحضور`

**Short description:**
```
بصمة حضور وانصراف بالسيلفي والموقع لموظفي شركة الفكر الصاعد للمقاولات
```

**Full description:**
```
تطبيق الحضور والانصراف الرسمي لموظفي شركة الفكر الصاعد للمقاولات.

• بصمة حضور وانصراف بضغطة واحدة: صورة سيلفي مع موقعك الحالي.
• يمكنك تسجيل أكثر من حضور وانصراف في اليوم، والعمل في أي موقع مشروع.
• سجلك كاملاً: أيام الحضور، مرات التأخير، وساعات العمل.
• تصوير أوراق السلامة ورفعها كملف PDF.
• يدعم اللغتين العربية والإنجليزية.

مشاركة الموقع أثناء الدوام:
يشارك التطبيق موقعك مع جهة العمل أثناء الدوام فقط — من تسجيل الحضور حتى تسجيل الانصراف — وذلك بعد موافقتك في أول تشغيل. يظهر إشعار دائم طوال فترة المشاركة، وتتوقف تلقائياً عند الانصراف. لا تتم مشاركة أي موقع خارج الدوام، ويمكنك إيقافها من إعدادات الهاتف.

التطبيق مخصص لموظفي الشركة، ويتطلب رقم هوية ورمزاً سرياً تصدره الإدارة.
```

**Add a translation → English (en-US):** name `Alfikr Alsaad Attendance`, graphics `feature-graphic-en.png` and `screenshot-en-1.png` … `screenshot-en-4.png`.

Short description:
```
Selfie and location check-in/out for Alfikr Alsaad Contracting employees
```
Full description:
```
The official attendance app for employees of Alfikr Alsaad Contracting.

• Check in and out with one tap: a selfie plus your current location.
• Several check-ins a day, at any project site.
• Your full record: days present, late arrivals and hours worked.
• Photograph safety papers and upload them as a PDF.
• Arabic and English.

Location sharing during your shift:
The app shares your location with your employer only during your shift — from check-in to check-out — after you agree on first launch. A persistent notification is shown the whole time, and sharing stops automatically at check-out. Nothing is shared outside your shift, and you can turn it off in your phone's settings.

For company employees only; sign-in needs an ID and PIN issued by HR.
```

## Step 7 — Going public

- **Organization account:** Test and release → **Production** → Create new release → *Add from library* (pick the latest build) → roll out. Google reviews it (usually 1–7 days for a new app).
- **Personal account:** first create a **Closed testing** track, add **at least 12 employees' Gmail addresses**, send them the join link, and keep them opted in for **14 days in a row**. Then Play Console shows **Apply for production** — answer the short questions and submit. After approval, release to Production as above.

## Step 8 — Automatic updates (I'll do this with you after Step 4)

So that every change I make is uploaded to Play automatically:
1. **console.cloud.google.com** → create a project → enable **Google Play Android Developer API**.
2. **IAM & Admin → Service accounts → Create** (no roles) → **Keys → Add key → JSON** → a file downloads.
3. Play Console → **Users and permissions → Invite new users** → paste the service account email → **App permissions**: add this app with *Release apps to testing tracks* and *Release to production*.
4. GitHub secret `PLAY_SERVICE_ACCOUNT_JSON` = the whole contents of the JSON file.

Google can take up to 48 hours to activate a new service account.
