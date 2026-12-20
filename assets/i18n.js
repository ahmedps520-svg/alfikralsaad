/* الفكر الصاعد — Arabic / English switch.
 * Arabic is the source language: the UI is written in Arabic, and when English is chosen this
 * file translates the rendered page (text, placeholders, labels) using the dictionary below,
 * flips the layout to left-to-right, and switches date/number formatting. Names, sites and
 * other data typed by people are left as they are.
 */
(function () {
  const KEY = 'fikr.lang';
  const AR = /[؀-ۿ]/;
  const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];

  const EN = {
    // brand & static pages
    'الفكر الصاعد': 'Alfikr Alsaad',
    'الفكر الصاعد · الحضور': 'Alfikr Alsaad · Attendance',
    'الفكر الصاعد · لوحة التحكم': 'Alfikr Alsaad · Admin',
    'الفكر الصاعد · نظام الحضور والانصراف': 'Alfikr Alsaad · Attendance system',
    'سجّل حضورك بلمسة واحدة': 'Check in with one tap',
    'تسجيل الدخول': 'Sign in',
    'أدخل رقم جوالك والرمز السري الذي زوّدك به المسؤول': 'Enter your mobile number and the PIN your manager gave you',
    'رقم الجوال': 'Mobile number',
    'الرمز السري': 'PIN',
    'دخول': 'Sign in',
    'هل أنت مسؤول؟': 'Are you an admin?',
    'لوحة التحكم': 'Admin dashboard',
    'التنقل': 'Navigation',
    'الرئيسية': 'Home',
    'سجلي': 'My log',
    'حسابي': 'Account',
    'إدارة الحضور والموظفين — الفكر الصاعد': 'Attendance & staff management — Alfikr Alsaad',
    'دخول المسؤول': 'Admin sign in',
    'أدخل كلمة مرور لوحة التحكم': 'Enter the dashboard password',
    'كلمة المرور': 'Password',
    'تطبيق الموظفين ←': '← Employee app',
    'اليوم': 'Today',
    'الموظفون': 'Employees',
    'السجلات': 'Records',
    'الإعدادات': 'Settings',
    'اللغة': 'Language',
    'اختر لغة التطبيق': 'Choose the app language',

    // errors
    'بيانات الدخول غير صحيحة': 'Incorrect sign-in details',
    'محاولات كثيرة، حاول مرة أخرى بعد قليل': 'Too many attempts, try again in a few minutes',
    'انتهت الجلسة، الرجاء تسجيل الدخول مجدداً': 'Session expired, please sign in again',
    'شغّل خدمة الموقع واسمح للمتصفح بالوصول إليها لتسجيل البصمة': 'Turn on location and allow the browser to use it to check in',
    'يجب التقاط صورة سيلفي واضحة لتسجيل البصمة': 'Take a clear selfie to check in',
    'تعذّر حفظ الصورة، حاول مرة أخرى': 'Could not save the photo, try again',
    'اسمح للتطبيق باستخدام الكاميرا من إعدادات المتصفح': 'Allow camera access in your browser settings',
    'رقم الجوال غير صحيح': 'Invalid mobile number',
    'رقم الجوال مسجّل لموظف آخر': 'This mobile number belongs to another employee',
    'العنصر غير موجود': 'Item not found',
    'تعارض في البيانات، حدّث الصفحة وحاول مجدداً': 'Data conflict, refresh and try again',
    'تم تسجيل حضورك مسبقاً اليوم': 'You already checked in today',
    'تم تسجيل انصرافك مسبقاً اليوم': 'You already checked out today',
    'يجب تسجيل الحضور أولاً': 'Check in first',
    'الرجاء تعبئة الحقول المطلوبة': 'Please fill in the required fields',
    'الرمز السري يجب أن يكون من 4 إلى 8 أرقام': 'The PIN must be 4 to 8 digits',
    'الرقم الوظيفي مستخدم لموظف آخر': 'This employee number is already used',
    'كلمة المرور يجب أن تكون 6 أحرف على الأقل': 'The password must be at least 6 characters',
    'المنطقة الزمنية غير صحيحة': 'Invalid time zone',
    'تعذّر الاتصال بالخادم، تحقق من الإنترنت': 'Could not reach the server, check your internet',
    'حدث خطأ غير متوقع، حاول مرة أخرى': 'Something went wrong, please try again',

    // location help (employee app)
    'تعذّر تحديد موقعك · اضغط هنا للحل': 'Could not get your location · tap here to fix',
    'الإذن مفعّل، لكن الهاتف لا يستطيع تحديد موقعك الآن. اتبع الخطوات:': 'Permission is on, but your phone cannot find your location right now. Follow these steps:',
    'البصمة تحتاج موقعك الحالي، والهاتف يمنع الوصول إليه الآن. اتبع الخطوات:': 'Check-in needs your current location, and your phone is blocking access to it. Follow these steps:',
    'افتح الإعدادات ← التطبيقات ← «الفكر الصاعد» ← الأذونات ← الموقع ← «السماح أثناء استخدام التطبيق»، وفعّل «استخدام الموقع الدقيق».': 'Open Settings → Apps → “الفكر الصاعد” → Permissions → Location → “Allow only while using the app”, and turn on “Use precise location”.',
    'ارجع إلى التطبيق واضغط «إعادة المحاولة».': 'Go back to the app and tap “Try again”.',
    'في نفس الصفحة اختر «الفكر الصاعد» ← «أثناء استخدام التطبيق»، وفعّل «الموقع الدقيق».': 'On the same page choose “الفكر الصاعد” → “While Using the App”, and turn on “Precise Location”.',
    'إذا كانت مفعّلة: أطفئها وشغّلها مرة أخرى، أو أعد تشغيل الهاتف.': 'If it is already on: turn it off and on again, or restart the phone.',
    'اقترب من نافذة أو اخرج قليلاً إذا كنت داخل مبنى، وتأكد من اتصال الإنترنت.': 'Move near a window or step outside if you are indoors, and check your internet connection.',
    'اضغط «إعادة المحاولة».': 'Tap “Try again”.',
    'الإعدادات ← الموقع ← خدمات الموقع ← «دقة الموقع من Google»: فعّلها (تساعد داخل المباني).': 'Settings → Location → Location services → “Google Location Accuracy”: turn it on (helps indoors).',
    'فعّل خدمة الموقع في جهازك وتأكد من اتصال الإنترنت.': 'Turn on location on your device and check your internet connection.',
    'اقترب من نافذة أو اخرج قليلاً إذا كنت داخل مبنى.': 'Move near a window or step outside if you are indoors.',
    'الموقع غير مسموح · اضغط هنا للحل': 'Location not allowed · tap here to fix',
    'الموقع غير مسموح': 'Location not allowed',
    'اضغط هنا للحل': 'tap here to fix',
    'اسمح بالوصول إلى الموقع': 'Allow access to your location',
    'البصمة تحتاج موقعك الحالي، والهاتف يمنع المتصفح من الوصول إليه الآن. اتبع الخطوات:': 'Check-in needs your current location, and your phone is blocking the browser from it. Follow these steps:',
    'إعادة المحاولة': 'Try again',
    'إعادة تحميل الصفحة': 'Reload the page',
    'أو حمّل تطبيق أندرويد': 'Or download the Android app',
    'تم تفعيل الموقع': 'Location is on',
    'ما زال الموقع غير مسموح، اتبع الخطوات ثم أعد تحميل الصفحة': 'Location is still blocked. Follow the steps, then reload the page',
    'تعذّر تحديد موقعك، تأكد أن خدمة الموقع مفعّلة': 'Could not get your location. Make sure Location Services is on',
    'افتح الإعدادات ← الخصوصية والأمان ← خدمات الموقع، وتأكد أنها مفعّلة.': 'Open Settings → Privacy & Security → Location Services and make sure it is on.',
    'في نفس الصفحة اختر «مواقع Safari» ← «أثناء استخدام التطبيق»، وفعّل «الموقع الدقيق».': 'On the same page choose “Safari Websites” → “While Using the App”, and turn on “Precise Location”.',
    'ارجع إلى Safari، واضغط زر «aA» أو «⋯» بجانب العنوان ← إعدادات موقع الويب ← الموقع ← «السماح».': 'Go back to Safari, tap “aA” or “⋯” next to the address → Website Settings → Location → “Allow”.',
    'اضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح» إذا سُئلت.': 'Tap “Reload the page” below, then “Allow” if asked.',
    'في الإعدادات انزل إلى «Chrome» ← الموقع ← «أثناء استخدام التطبيق»، وفعّل «الموقع الدقيق».': 'In Settings scroll down to “Chrome” → Location → “While Using the App”, and turn on “Precise Location”.',
    'ارجع إلى Chrome واضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح» عند السؤال.': 'Go back to Chrome, tap “Reload the page” below, then “Allow” when asked.',
    'إذا لم يظهر السؤال: اضغط الأيقونة بجانب العنوان ← الأذونات ← الموقع ← تشغيل.': 'If you are not asked: tap the icon next to the address → Permissions → Location → On.',
    'في الإعدادات اختر اسم المتصفح الذي تستخدمه ← الموقع ← «أثناء استخدام التطبيق».': 'In Settings choose the browser you use → Location → “While Using the App”.',
    'ارجع إلى المتصفح واضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح».': 'Go back to the browser, tap “Reload the page” below, then “Allow”.',
    'إذا استمرت المشكلة، افتح الرابط في Safari.': 'If it still does not work, open the link in Safari.',
    'أنت تفتح الصفحة داخل تطبيق آخر، وهو لا يسمح بالموقع.': 'You opened this page inside another app, which does not allow location.',
    'اضغط «⋯» أو أيقونة المشاركة ← «فتح في Safari»، أو انسخ الرابط والصقه في Safari.': 'Tap “⋯” or the share icon → “Open in Safari”, or copy the link into Safari.',
    'في Safari اضغط «السماح» عند سؤال الموقع.': 'In Safari tap “Allow” when asked for your location.',
    'اسحب شريط الإشعارات من الأعلى وفعّل «الموقع».': 'Swipe down from the top and turn on “Location”.',
    'في Chrome اضغط الأيقونة بجانب العنوان ← الأذونات ← الموقع ← السماح.': 'In Chrome tap the icon next to the address → Permissions → Location → Allow.',
    'إذا لم تنجح: الإعدادات ← التطبيقات ← Chrome ← الأذونات ← الموقع ← «السماح أثناء استخدام التطبيق».': 'If that does not work: Settings → Apps → Chrome → Permissions → Location → “Allow only while using the app”.',
    'اضغط «إعادة تحميل الصفحة» بالأسفل، ثم «السماح» عند السؤال.': 'Tap “Reload the page” below, then “Allow” when asked.',
    'الإعدادات ← التطبيقات ← Samsung Internet ← الأذونات ← الموقع ← «السماح أثناء استخدام التطبيق».': 'Settings → Apps → Samsung Internet → Permissions → Location → “Allow only while using the app”.',
    'في المتصفح: القائمة ☰ ← الإعدادات ← المواقع والتنزيلات ← أذونات المواقع ← الموقع، واسمح لهذه الصفحة.': 'In the browser: menu ☰ → Settings → Sites and downloads → Site permissions → Location, and allow this site.',
    'فعّل خدمة الموقع في جهازك.': 'Turn on location on your device.',
    'اسمح للمتصفح بالوصول إلى الموقع من إعدادات الجهاز، ثم من إعدادات الموقع في المتصفح.': 'Allow the browser to use location in the device settings, then in the browser’s site settings.',

    // download-the-app screen
    'تحميل مباشر': 'Direct download',
    'بعد التحميل افتح الملف، وإذا طُلب منك اسمح بالتثبيت من هذا المصدر.': 'After downloading, open the file and, if asked, allow installing from this source.',
    'للآيفون': 'For iPhone',
    'للأندرويد': 'For Android',
    'حمّل تطبيق الحضور': 'Download the attendance app',
    'أصبح تسجيل الحضور والانصراف من تطبيق الهاتف فقط.': 'Check-in and check-out now happen in the phone app only.',
    'بعد التثبيت سجّل الدخول برقم الهوية والرمز السري نفسه.': 'After installing, sign in with the same ID and PIN.',
    'افتح هذه الصفحة من هاتفك لتحميل التطبيق.': 'Open this page on your phone to download the app.',

    // security & location problems (admin)
    'الأجهزة المسجّلة': 'Signed-in devices',
    'يصلك إيميل عند كل تسجيل دخول. ': 'You get an email for every sign-in. ',
    'راجع الأجهزة الداخلة إلى لوحة التحكم وأخرج أي جهاز': 'Review the devices signed in to the dashboard and sign any of them out',
    'مشاكل الموقع لدى الموظفين': 'Employees’ location problems',
    'عندما يفشل تحديد الموقع على جوال موظف، يظهر هنا السبب ونوع الجهاز': 'When a phone fails to get a location, the reason and device appear here',
    'جهاز غير معروف': 'Unknown device',
    'هذا الجهاز': 'This device',
    'دخل': 'Signed in',
    'إخراج': 'Sign out',
    'كل جهاز دخل إلى لوحة التحكم خلال آخر 7 أيام. إذا رأيت جهازاً لا تعرفه، أخرجه ثم غيّر كلمة المرور.': 'Every device signed in to the dashboard in the last 7 days. If you see one you don’t recognise, sign it out and change the password.',
    'إخراج كل الأجهزة الأخرى': 'Sign out all other devices',
    'تم إخراج الجهاز': 'Device signed out',
    'تم إخراج الأجهزة الأخرى': 'Other devices signed out',
    'رفض الإذن (الموقع غير مسموح)': 'Permission refused (location not allowed)',
    'الموقع غير متاح (خدمة الموقع مغلقة أو لا توجد إشارة)': 'Location unavailable (location off or no signal)',
    'انتهت المهلة (إشارة ضعيفة)': 'Timed out (weak signal)',
    'الجهاز لا يدعم الموقع': 'Device has no location support',
    'تطبيق iPhone': 'iPhone app',
    'تطبيق Android': 'Android app',
    'iPhone · متصفح آخر': 'iPhone · other browser',
    'iPhone · داخل تطبيق آخر': 'iPhone · inside another app',
    'جهاز آخر': 'Other device',
    'الإذن': 'permission',
    '«رفض الإذن» يُحل من إعدادات الهاتف. «غير متاح» أو «انتهت المهلة»: خدمة الموقع مغلقة أو الإشارة ضعيفة داخل المبنى.': '“Permission refused” is fixed in the phone’s settings. “Unavailable” or “Timed out”: location is off or the signal is weak indoors.',
    'لا توجد مشاكل مسجّلة': 'No problems reported',

    // monthly totals (Excel)
    'الإجمالي الشهري': 'Monthly totals',
    'الشهر': 'Month',
    'ساعات التأخير (س:د)': 'Late hours (h:mm)',
    'ساعات التأخير (عشري)': 'Late hours (decimal)',
    'أيام الغياب: أيام العمل التي لم يسجّل فيها الموظف أي بصمة (لا يُحسب اليوم الحالي غياباً قبل انتهائه).': 'Absent days: work days with no print at all (today is not counted as absent until it is over).',

    // SMS reminders (Taqnyat)
    'تذكير SMS للغائبين': 'SMS reminder to absentees',
    'إرسال تذكير SMS': 'Send SMS reminder',
    'الغائبون الذين بدأ دوامهم ولم يُذكَّروا اليوم': 'Absent employees whose shift has started and who haven’t been reminded today',
    'تم إرسال تذكير لهذا الموظف اليوم. الإرسال مرة أخرى يُحسب من رصيدك.': 'This employee was already reminded today. Sending again uses your balance.',
    'إرسال': 'Send',
    'لا يوجد غائبون بدأ دوامهم ولم يُذكَّروا اليوم': 'No absent employees whose shift has started and who haven’t been reminded today',
    'الرسائل النصية — تقنيات': 'Text messages — Taqnyat',
    'لإرسال تذكير الحضور برسالة SMS من حسابك في تقنيات.': 'Send check-in reminders by SMS from your Taqnyat account.',
    'لم يُضف مفتاح تقنيات بعد': 'No Taqnyat key added yet',
    'جارٍ التحقق من الحساب…': 'Checking the account…',
    'مفتاح API (Bearer Token)': 'API key (Bearer token)',
    'اسم المرسل': 'Sender name',
    'حفظ': 'Save',
    'تم الحفظ': 'Saved',
    'تم إرسال الرسالة التجريبية': 'Test message sent',
    'المفتاح يُحفظ مشفّراً في الخادم ولا يظهر مرة أخرى. لا ترسله في المحادثات.': 'The key is stored encrypted on the server and never shown again. Don’t send it in chats.',
    'الرسائل النصية (تقنيات)': 'Text messages (Taqnyat)',
    'تذكير الموظفين بتسجيل الحضور برسالة SMS': 'Remind employees to check in by SMS',
    'إعداد': 'Set up',
    'مفعّلة': 'On',
    'غير مفعّلة': 'Off',
    'تعذّر إرسال الرسالة': 'Could not send the message',
    'أضف مفتاح تقنيات في الإعدادات ← الرسائل النصية أولاً': 'Add the Taqnyat key in Settings → Text messages first',
    'اختر اسم المرسل في الإعدادات ← الرسائل النصية': 'Choose the sender name in Settings → Text messages',
    'مفتاح تقنيات غير صحيح، انسخه من لوحة تقنيات مرة أخرى': 'The Taqnyat key is wrong — copy it again from the Taqnyat dashboard',

    // medical excuses + attendance history
    'ابحث باسم الموظف أو الهوية أو الجوال': 'Search by employee name, ID or mobile',
    'العذر الطبي': 'Medical excuse',
    'الأعذار': 'Excuses',
    'الأعذار الطبية': 'Medical excuses',
    'الأعذار الطبية التي رفعها الموظفون': 'Medical excuses uploaded by employees',
    'صوّر العذر الطبي وارفعه PDF': 'Photograph the medical excuse and upload it as a PDF',
    'رفع عذر طبي': 'Upload a medical excuse',
    'تصوير العذر الطبي': 'Photograph the medical excuse',
    'الأعذار المرفوعة': 'Uploaded excuses',
    'لم ترفع أي عذر طبي بعد': 'You haven’t uploaded a medical excuse yet',
    'لا توجد أعذار طبية مرفوعة': 'No medical excuses uploaded',
    'عذر طبي': 'Medical excuse',
    'إجازة مرضية': 'Sick leave',
    'تقرير طبي': 'Medical report',
    'مراجعة مستشفى': 'Hospital visit',
    'موعد طبي': 'Medical appointment',
    'مثال: إجازة مرضية': 'e.g. Sick leave',
    '📅 سجل الدوام (كل الأشهر)': '📅 Attendance history (all months)',
    '📅 سجل الدوام — السنة الحالية والسابقة وكل الأشهر': '📅 Attendance history — this year, last year, every month',
    'السنة الحالية': 'This year',
    'السنة الماضية': 'Last year',
    'من تاريخ إلى تاريخ': 'From – to dates',
    'كل الأشهر': 'All months',
    'اختر الفترة': 'Choose the period',
    'ساعات التأخير': 'Late hours',
    'يوم': 'days',
    'غياب': 'Absent',
    'تأخير': 'Late',
    'ساعات': 'Hours',
    'اضغط على شهر لعرض أيامه': 'Tap a month to see its days',
    'عمل في عطلة': 'Worked on a day off',
    'لم يسجّل حضوراً': 'Did not check in',
    'لا توجد أيام عمل في هذه الفترة': 'No work days in this period',
    'تصدير إكسل': 'Export Excel',
    'الإجمالي': 'Total',
    'سجل الدوام': 'Attendance history',
    'التأخير (س:د)': 'Late (h:mm)',

    // live map
    'المتابعة': 'Live',
    'المتابعة المباشرة': 'Live tracking',
    'لا يوجد موقع': 'No location',
    'يعمل الآن': 'Working now',
    'لا يصل موقعه': 'No signal',
    'أنهى الدوام': 'Finished',
    'لم يحضر': 'Not in',
    'يعمل منذ': 'Working since',
    'يبدأ دوامه': 'Starts at',
    'يوم إجازة': 'Day off',
    'لم يسجل حضوراً': 'Not checked in',
    'ابحث بالاسم أو الجوال أو رقم الهوية': 'Search by name, mobile or ID',
    'مباشر': 'Live',
    'منذ دقائق': 'Minutes ago',
    'انقطع': 'Lost',
    'لا يشارك': 'Not sharing',
    'لا توجد مواقع بعد — تظهر عندما يستخدم الموظف تطبيق الهاتف أثناء الدوام': 'No locations yet — they appear when an employee uses the phone app during the shift',
    'تظهر المواقع للموظفين أثناء الدوام فقط': 'Locations are shown only for employees on shift',
    'تظهر المواقع فقط أثناء الدوام ومن تطبيق الهاتف بعد موافقة الموظف.': 'Locations appear only during a shift, from the phone app, after the employee agrees.',
    'ساعات العمل اليوم': 'Hours worked today',
    'موقع البصمة': 'Check-in site',
    'آخر موقع': 'Last location',
    'اتصال': 'Call',
    'واتساب': 'WhatsApp',
    'جارٍ التحميل…': 'Loading…',
    'لا يوجد مسار مسجّل لهذا اليوم': 'No route recorded for this day',
    'كم': 'km',
    'نقطة': 'points',
    'الخريطة': 'Map',
    'الخريطة المباشرة': 'Live map',
    'مواقع الموظفين أثناء الدوام': 'Staff locations during their shift',
    'على رأس العمل': 'On shift',
    'يشارك موقعه': 'Sharing location',
    'تظهر المواقع فقط أثناء الدوام ومن تطبيق أندرويد بعد موافقة الموظف.': 'Locations appear only during a shift, from the Android app, after the employee agrees.',
    'لا يوجد أحد على رأس العمل الآن': 'No one is on shift right now',
    'بانتظار الموقع': 'Waiting for location',
    'المسار': 'Path',
    'لا يوجد مسار مسجّل اليوم': 'No path recorded today',
    'تعذّر تحميل الخريطة، تحقق من اتصال الإنترنت': 'Could not load the map, check your internet',
    'منذ': 'since',
    'دقيقة': 'min',
    'ساعة': 'h',
    'الآن': 'now',
    'دقة': 'accuracy',
    'م': 'm',

    // statuses & common
    'في الوقت': 'On time',
    'متأخر': 'Late',
    'غائب': 'Absent',
    'انصرف': 'Left',
    'إلغاء': 'Cancel',
    'تأكيد': 'Confirm',
    'تحديث': 'Refresh',
    'إغلاق': 'Close',
    'حذف': 'Delete',
    'موظف': 'Employee',
    '←': '→',

    // employee app
    'جهازك لا يدعم تحديد الموقع': 'Your device does not support location',
    'الموقع مغلق': 'Location is off',
    'فعّله واسمح للمتصفح بالوصول': 'turn it on and allow the browser',
    'تعذّر تحديد موقعك': 'Could not get your location',
    'تأكد أن خدمة الموقع مفعّلة': 'make sure location is on',
    'جارٍ تحديد موقعك…': 'Finding your location…',
    'الموقع مفعّل': 'Location on',
    'سيلفي + موقعك الحالي': 'Selfie + your location',
    'شغّل الموقع أولاً': 'Turn on location first',
    'صباح الخير 👋': 'Good morning 👋',
    'مساء الخير 👋': 'Good evening 👋',
    'تسجيل الحضور': 'Check in',
    'تسجيل الانصراف': 'Check out',
    'اكتمل يومك': 'Day complete',
    'نراك غداً بإذن الله': 'See you tomorrow',
    'لم يسجل بعد': 'Not yet',
    'الحضور': 'Check-in',
    'الانصراف': 'Check-out',
    'ساعات العمل': 'Hours worked',
    'دوام اليوم': "Today's shift",
    'آخر 7 أيام': 'Last 7 days',
    'نحدد موقعك…': 'Getting location…',
    'جارٍ التسجيل…': 'Saving…',
    'نرفع الصورة والموقع': 'Uploading photo & location',
    'تم تسجيل الحضور': 'Checked in',
    'تم تسجيل الانصراف': 'Checked out',
    'تم تسجيل حضورك (متأخر)': 'Checked in (late)',
    'تم تسجيل حضورك، يوماً موفقاً ✨': 'Checked in, have a great day ✨',
    'تم تسجيل انصرافك، شكراً لجهودك 🌙': 'Checked out, thanks for your work 🌙',
    'التقط صورة سيلفي الآن لإثبات تواجدك، وسيُحفظ موقعك الحالي معها': 'Take a selfie now to prove you are on site. Your current location is saved with it.',
    'جارٍ تشغيل الكاميرا…': 'Starting camera…',
    'مكان العمل اليوم (اختياري)': 'Where are you working today? (optional)',
    'مثال: مشروع حي النرجس': 'e.g. Al Narjis project',
    'التقط الصورة': 'Take photo',
    'إعادة التصوير': 'Retake',
    'تأكيد الحضور': 'Confirm check-in',
    'تأكيد الانصراف': 'Confirm check-out',
    'اضغط لفتح الكاميرا': 'Tap to open the camera',
    'فتح الكاميرا': 'Open camera',
    'التقط صورة جديدة الآن، لا يمكن استخدام صورة قديمة': 'Take a new photo now, old photos cannot be used',
    'لم ينصرف': 'Not checked out',
    'آخر 30 يوماً': 'Last 30 days',
    'سجل الحضور': 'Attendance log',
    'أيام الحضور': 'Days present',
    'مرات التأخير': 'Late days',
    'إجمالي الساعات': 'Total hours',
    'التفاصيل': 'Details',
    'لا توجد سجلات بعد': 'No records yet',
    'ستظهر هنا بصمات الحضور والانصراف': 'Your check-ins and check-outs will appear here',
    'الجوال': 'Mobile',
    'الرقم الوظيفي': 'Employee no.',
    'الجهة': 'Company',
    'القسم': 'Department',
    'وقت الدوام': 'Shift',
    'مهلة التأخير': 'Late grace',
    'أضف التطبيق للشاشة الرئيسية': 'Add the app to your home screen',
    'من قائمة المتصفح اختر «إضافة إلى الشاشة الرئيسية» للوصول السريع': 'From the browser menu choose “Add to Home Screen” for quick access',
    'تسجيل الخروج': 'Sign out',

    // admin
    'لوحة اليوم': 'Today',
    'الكل': 'All',
    'في العمل': 'At work',
    'حضور': 'In',
    'انصراف': 'Out',
    'اليوم السابق': 'Previous day',
    'اليوم التالي': 'Next day',
    'نسبة الحضور': 'Attendance',
    'حاضر': 'Present',
    'يتحدث تلقائياً': 'auto-refreshing',
    'اضغط على يوم لعرضه': 'Tap a day to view it',
    'ابحث بالاسم أو رقم الجوال أو الموقع': 'Search by name, mobile or site',
    'لا توجد نتائج': 'No results',
    'لا يوجد موظفون بعد': 'No employees yet',
    'أضف موظفيك ليبدأوا بتسجيل الحضور من جوالاتهم': 'Add your employees so they can check in from their phones',
    'إضافة موظف': 'Add employee',
    'لم يُسجّل': 'not recorded',
    'لا توجد صورة': 'No photo',
    'صورة الحضور': 'Check-in photo',
    'صورة الانصراف': 'Check-out photo',
    'الخريطة ↗': 'Map ↗',
    'لم يسجّل حضوره في هذا اليوم': 'Did not check in on this day',
    'الدوام': 'Shift',
    'مدة العمل': 'Time worked',
    'إدارة فريق العمل': 'Manage your team',
    'موقوف': 'Suspended',
    'ابحث عن موظف': 'Search employees',
    'إضافة': 'Add',
    'تعديل بيانات الموظف': 'Edit employee',
    'إضافة موظف جديد': 'New employee',
    'الاسم الكامل *': 'Full name *',
    'رقم الجوال * (للدخول)': 'Mobile number * (for sign-in)',
    'رمز سري جديد': 'New PIN',
    'الرمز السري *': 'PIN *',
    'اتركه فارغاً': 'Leave empty to keep',
    '4-8 أرقام': '4-8 digits',
    'المسمى الوظيفي': 'Job title',
    'الرقم الوظيفي (اختياري)': 'Employee no. (optional)',
    'يُولَّد تلقائياً': 'Generated automatically',
    'بداية الدوام': 'Shift start',
    'نهاية الدوام': 'Shift end',
    'حساب نشط': 'Active account',
    'إيقاف الحساب يمنع الموظف من تسجيل الدخول': 'Suspending the account stops the employee from signing in',
    'حفظ التعديلات': 'Save changes',
    'إضافة الموظف': 'Add employee',
    'حذف الموظف': 'Delete employee',
    'أرسل بيانات الدخول للموظف:': 'Send the sign-in details to the employee:',
    'الرابط': 'Link',
    'مشاركة': 'Share',
    'تم': 'Done',
    'تم حفظ التعديلات': 'Changes saved',
    'حذف نهائي': 'Delete permanently',
    'تم حذف الموظف': 'Employee deleted',
    'سجلات الحضور': 'Attendance records',
    'تقارير وتصدير': 'Reports & export',
    'كل الموظفين': 'All employees',
    'من': 'From',
    'إلى': 'To',
    'الموظف': 'Employee',
    'عرض': 'Show',
    'تصدير Excel': 'Export Excel',
    'التأخير': 'Late',
    'الساعات': 'Hours',
    'لا توجد سجلات في هذه الفترة': 'No records in this period',
    'حذف السجل': 'Delete record',
    'سيتمكن الموظف من تسجيل البصمة لهذا اليوم من جديد.': 'The employee will be able to check in again for this day.',
    'تم حذف السجل': 'Record deleted',
    'تم تصدير الملف': 'File exported',
    'إعدادات المنشأة': 'Company settings',
    'المنشأة': 'Company',
    'اسم المنشأة': 'Company name',
    'المنطقة الزمنية': 'Time zone',
    'مهلة التأخير (دقائق)': 'Late grace (minutes)',
    'الأمان': 'Security',
    'كلمة مرور جديدة للوحة التحكم': 'New dashboard password',
    'اتركها فارغة لعدم التغيير': 'Leave empty to keep it',
    'حفظ الإعدادات': 'Save settings',
    'رابط الموظفين': 'Employee link',
    'شارك هذا الرابط مع موظفيك لتسجيل الحضور من جوالاتهم': 'Share this link with your employees so they can check in from their phones',
    'نسخ': 'Copy',
    'تم نسخ الرابط': 'Link copied',
    'تم الحفظ وتغيير كلمة المرور': 'Saved and password changed',
    'تم حفظ الإعدادات': 'Settings saved',

    // multiple prints, PINs, prints log
    'تسجيل حضور جديد': 'Check in again',
    'بصمات اليوم': "Today's prints",
    'الرمز': 'PIN',
    'الاسم · الجوال · الرمز السري': 'Name · mobile · PIN',
    'إظهار الرموز': 'Show PINs',
    'إخفاء الرموز': 'Hide PINs',
    'إعادة تعيين الرمز السري': 'Reset PIN',
    'الرمز غير محفوظ، أعد تعيينه لعرضه': 'PIN not stored, reset it to view it',
    'الرمز السري الجديد': 'New PIN',
    'سيتم تسجيل خروج الموظف من جميع الأجهزة، ويدخل بالرمز الجديد.': 'The employee will be signed out on all devices and must use the new PIN.',
    'حفظ الرمز الجديد': 'Save new PIN',
    'تم تغيير الرمز السري': 'PIN changed',
    'حذف بصمات هذا اليوم': "Delete this day's prints",
    'سيتم حذف كل بصمات وصور هذا الموظف لهذا اليوم، ويمكنه التسجيل من جديد.': "All of this employee's prints and photos for this day will be deleted, and they can check in again.",
    'البصمات': 'Prints',
    'كل البصمات': 'All prints',
    'كل بصمة مع الصورة والموقع': 'Every print with photo and location',
    'اترك التاريخ فارغاً لعرض كل البصمات منذ البداية': 'Leave the dates empty to see every print since the start',
    'البصمات المعروضة': 'Prints shown',
    'حضور / انصراف': 'In / out',
    'لا توجد بصمات': 'No prints',
    'تحميل المزيد': 'Load more',
    '— نهاية السجل —': '— End of log —',
    'الوقت': 'Time',
    'الموقع': 'Site',
    'الإحداثيات': 'Coordinates',
    'فتح على الخريطة': 'Open in maps',
    'النوع': 'Type',
    'الدقة (م)': 'Accuracy (m)',

    // working hours sheet
    'أوقات الدوام': 'Working hours',
    'اختيار سريع': 'Quick pick',
    'يُحسب التأخير من بداية الدوام بعد مهلة التأخير المحددة في الإعدادات.': 'Lateness counts from the shift start, after the grace minutes set in Settings.',
    'حفظ أوقات الدوام': 'Save working hours',
    'تعديل البيانات': 'Edit details',
    'إعادة تعيين الرمز': 'Reset PIN',
    'تم حفظ أوقات الدوام': 'Working hours saved',

    // safety papers
    'أوراقي': 'My papers',
    'الأوراق': 'Papers',
    'أوراق السلامة': 'Safety papers',
    'صوّر الأوراق وارفعها PDF': 'Photograph papers and upload them as PDF',
    'رفع ورقة جديدة': 'Upload a new paper',
    'صوّر كل صفحة بالكاميرا، ونحوّلها لك إلى ملف PDF واحد': 'Photograph each page and we turn them into one PDF',
    'تصوير الأوراق': 'Scan papers',
    'أوراقي المرفوعة': 'My uploaded papers',
    'لم ترفع أي أوراق بعد': 'No papers uploaded yet',
    'التقاط صفحة': 'Capture page',
    'من الصور': 'From photos',
    'اسم المستند *': 'Document name *',
    'مثال: شهادة سلامة': 'e.g. Safety certificate',
    'ملاحظة (اختياري)': 'Note (optional)',
    'حفظ كـ PDF ورفع': 'Save as PDF & upload',
    'حذف الصفحة': 'Remove page',
    'استخدم «من الصور» لإضافة الصفحات': 'Use “From photos” to add pages',
    'تم رفع الملف بنجاح ✓': 'File uploaded ✓',
    'صفحة': 'page',
    'صفحات': 'pages',
    'الملف غير صالح، صوّر الصفحات مرة أخرى': 'Invalid file, please scan the pages again',
    'الملف كبير جداً، قلّل عدد الصفحات': 'The file is too large, use fewer pages',
    'المستندات التي رفعها الموظفون': 'Documents uploaded by employees',
    'لا توجد أوراق مرفوعة': 'No papers uploaded',
    'فتح الملف': 'Open file',
    'تاريخ الرفع': 'Uploaded',
    'عدد الصفحات': 'Pages',
    'حجم الملف': 'File size',
    'ملاحظة': 'Note',
    'فتح الملف PDF': 'Open PDF',
    'حذف الملف': 'Delete file',
    'سيتم حذف هذا المستند نهائياً.': 'This document will be deleted permanently.',
    'تم حذف الملف': 'File deleted',

    // ID sign-in, admin username, password recovery
    'أدخل رقم الهوية / الإقامة والرمز السري الذي زوّدك به المسؤول': 'Enter your ID / Iqama number and the PIN your manager gave you',
    'رقم الهوية / الإقامة': 'ID / Iqama number',
    'إذا لم يُسجَّل رقم هويتك بعد، ادخل برقم جوالك': 'If your ID is not on file yet, sign in with your mobile number',
    'رقم الهوية / الإقامة أو الرمز السري غير صحيح': 'Incorrect ID / Iqama number or PIN',
    'رقم الهوية / الإقامة يجب أن يتكون من 10 أرقام': 'The ID / Iqama number must be 10 digits',
    'رقم الهوية / الإقامة مسجّل لموظف آخر': 'This ID / Iqama number belongs to another employee',
    'اسم المستخدم أو رمز الاسترداد غير صحيح': 'Incorrect username or recovery code',
    'كلمة المرور الحالية غير صحيحة': 'The current password is incorrect',
    'اسم المستخدم يجب أن يكون من 3 إلى 40 حرفاً إنجليزياً أو رقماً': 'The username must be 3 to 40 English letters or digits',
    'صيغة البريد الإلكتروني غير صحيحة': 'Invalid email address',
    'أدخل اسم المستخدم وكلمة مرور لوحة التحكم': 'Enter the dashboard username and password',
    'اسم المستخدم': 'Username',
    'نسيت كلمة المرور؟': 'Forgot password?',
    'إظهار كلمة المرور': 'Show password',
    'اسم المستخدم أو كلمة المرور غير صحيحة': 'Incorrect username or password',
    'تم نقل النظام إلى خادم جديد أسرع. اضغط «نسيت كلمة المرور؟» لتعيين كلمة مرور جديدة برمز يصل إلى إيميل الشركة': 'The system has moved to a new, faster server. Tap “Forgot password?” to set a new password with a code sent to the company email.',
    'استرجاع كلمة المرور': 'Recover password',
    'أدخل رمز الاسترداد الذي حفظته من الإعدادات، ثم اختر كلمة مرور جديدة.': 'Enter the recovery code you saved from Settings, then choose a new password.',
    'رمز الاسترداد': 'Recovery code',
    'كلمة المرور الجديدة (6 أحرف على الأقل)': 'New password (at least 6 characters)',
    'تأكيد كلمة المرور الجديدة': 'Confirm the new password',
    'تغيير كلمة المرور والدخول': 'Change password and sign in',
    'رمز الاسترداد يُنشأ من الإعدادات ← الأمان بعد تسجيل الدخول. إذا لم يكن لديك رمز، تواصل مع الدعم الفني لإعادة ضبط كلمة المرور.': 'The recovery code is created in Settings → Security after signing in. If you have no code, contact technical support to reset the password.',
    'كلمتا المرور غير متطابقتين': 'The two passwords do not match',
    'تم تغيير كلمة المرور. الرمز الذي استخدمته انتهى، وهذا رمز استرداد جديد:': 'Password changed. The code you used has expired, and this is a new recovery code:',
    'احفظه الآن في مكان آمن. لن يُعرض مرة أخرى، ويعمل لمرة واحدة فقط.': 'Save it somewhere safe now. It will not be shown again, and it works only once.',
    'حفظته': 'I saved it',
    'تم نسخ الرمز': 'Code copied',
    'استخدمه مع اسم المستخدم من «نسيت كلمة المرور؟» في شاشة الدخول.': 'Use it with your username from “Forgot password?” on the sign-in screen.',

    // today: filters, print, WhatsApp reminder
    'طباعة الكشف': 'Print sheet',
    'ابحث بالاسم أو الهوية أو الجوال أو الموقع': 'Search by name, ID, mobile or site',
    'كل الأقسام': 'All departments',
    'بدون قسم': 'No department',
    'كل المواقع': 'All sites',
    'تذكير واتساب': 'WhatsApp reminder',
    'إرسال تذكير واتساب': 'Send WhatsApp reminder',

    // employees: ID, filters, bulk hours, Excel
    'ابحث بالاسم أو الهوية أو الجوال أو القسم': 'Search by name, ID, mobile or department',
    'كل الحالات': 'All statuses',
    'نشط': 'Active',
    'دوام جماعي': 'Bulk hours',
    'استيراد Excel': 'Import Excel',
    'موظف بدون رقم هوية. يسجّلون الدخول برقم الجوال إلى أن تضيف رقم الهوية.': 'employee(s) without an ID number. They sign in with their mobile number until you add the ID.',
    'أضف رقم الهوية': 'Add ID number',
    'اختر الموظفين ثم عدّل دوامهم دفعة واحدة': 'Select employees, then change their hours in one go',
    'تحديد الكل': 'Select all',
    'إلغاء التحديد': 'Clear selection',
    'موظف محدد': 'selected',
    'موظف محدد.': 'selected employee(s).',
    'تعديل الدوام': 'Change hours',
    'تعديل الدوام الجماعي': 'Change hours for many',
    'ستُطبَّق الأوقات الجديدة على': 'The new hours will apply to',
    'تطبيق على المحددين': 'Apply to selected',
    'تم تحديث دوام الموظفين المحددين': 'Working hours updated for the selected employees',
    'رقم الهوية / الإقامة * (للدخول)': 'ID / Iqama number * (for sign-in)',
    '10 أرقام': '10 digits',
    'هذا الموظف يدخل برقم الجوال حالياً. أضف رقم الهوية ليصبح هو رقم الدخول.': 'This employee currently signs in with their mobile number. Add the ID number to make it the sign-in number.',
    'رقم الجوال للتواصل (واتساب)': 'Contact mobile (WhatsApp)',
    'استيراد الموظفين من Excel': 'Import employees from Excel',
    'أضف موظفين جدداً أو حدّث بيانات الحاليين دفعة واحدة من ملف Excel (‎.xlsx) أو CSV.': 'Add new employees or update existing ones in one go from an Excel (.xlsx) or CSV file.',
    'تحميل القالب': 'Download template',
    'اختر ملف Excel': 'Choose an Excel file',
    'تعذّرت قراءة الملف. احفظه بصيغة Excel (‎.xlsx) أو CSV وحاول مجدداً.': 'Could not read the file. Save it as Excel (.xlsx) or CSV and try again.',
    'الملف لا يحتوي على بيانات.': 'The file has no data.',
    'يجب أن يحتوي الملف على عمودي «الاسم الكامل» و«رقم الهوية / الإقامة». حمّل القالب واستخدمه.': 'The file must have the “Full name” and “ID / Iqama number” columns. Download the template and use it.',
    'جديد': 'New',
    'تحديث بيانات': 'Update',
    'أخطاء': 'Errors',
    'صف': 'Row',
    'استيراد': 'Import',
    'تم الاستيراد': 'Import finished',
    'أُضيف': 'Added',
    'حُدِّث': 'Updated',
    'تعذّر': 'Failed',
    'الرموز السرية للموظفين الجدد تظهر في قائمة الموظفين عند الضغط على «إظهار الرموز».': 'PINs of the new employees appear in the employee list when you tap “Show PINs”.',

    // prints: quick ranges, audit, reports
    'أمس': 'Yesterday',
    'هذا الأسبوع': 'This week',
    'هذا الشهر': 'This month',
    'الشهر الماضي': 'Last month',
    'منذ البداية': 'All time',
    'ملخص الرواتب': 'Payroll summary',
    'طباعة': 'Print',
    'نسي الانصراف': 'Forgot check-out',
    'المتأخرين': 'Late',
    'الغياب': 'Absent',
    '🏠 من السكن': '🏠 From housing',
    'بصمة من': 'Print from',
    'إجمالي التأخير': 'Total lateness',
    'الفترة': 'Period',
    'مدة التأخير (س:د)': 'Lateness (h:mm)',
    'سكن الموظفين': 'Staff housing',
    'ملاحظة الموظف': 'Employee note',
    'كشف الغياب': 'Absence sheet',
    'لا يوجد غياب في هذه الفترة': 'No absences in this period',
    'لا يوجد غياب في هذه الفترة 🎉': 'No absences in this period 🎉',
    'لا يوجد متأخرون في هذه الفترة': 'No late arrivals in this period',
    'لا توجد بصمات من سكن الموظفين': 'No prints from staff housing',
    '🏠 سكن الموظفين': '🏠 Staff housing',
    'اسم السكن': 'Housing name',
    '+ إضافة سكن': '+ Add housing',
    'اكتب اسم السكن وإحداثياته بالشكل: 21.457132, 39.806806': 'Enter the housing name and its coordinates like: 21.457132, 39.806806',
    'GPS ضعيف': 'Weak GPS',
    'لا توجد بصمات في هذه الفترة': 'No prints in this period',
    'الفترة كبيرة جداً للطباعة، اختر فترة أقصر أو استخدم تصدير Excel': 'The period is too large to print. Choose a shorter one or use Export Excel.',

    // settings
    'إعدادات المنشأة والحساب': 'Company and account settings',
    'بيانات المنشأة': 'Company details',
    'هاتف المنشأة': 'Company phone',
    'بريد المنشأة': 'Company email',
    'يظهر الاسم والهاتف والبريد في رأس الكشوف المطبوعة.': 'The name, phone and email appear at the top of printed sheets.',
    'أيام العطلة الأسبوعية': 'Weekly days off',
    'لا تُحسب أيام العطلة غياباً في ملخص الرواتب.': 'Days off are not counted as absence in the payroll summary.',
    'حساب المسؤول': 'Admin account',
    'اسم مستخدم لوحة التحكم': 'Dashboard username',
    'تغييرها يتطلب كلمة المرور الحالية': 'Changing it needs the current password',
    'تغيير': 'Change',
    'مفعّل': 'On',
    'غير مفعّل': 'Not set',
    'يعيد لك الدخول إذا نسيت كلمة المرور': 'Gets you back in if you forget the password',
    'إنشاء الرمز': 'Create code',
    'رمز جديد': 'New code',
    'تغيير كلمة المرور': 'Change password',
    'كلمة المرور الحالية': 'Current password',
    'سيتم تسجيل الخروج من الأجهزة الأخرى.': 'Other devices will be signed out.',
    'حفظ كلمة المرور الجديدة': 'Save new password',
    'تم تغيير كلمة المرور': 'Password changed',
    'إنشاء رمز استرداد جديد': 'Create a new recovery code',
    'إنشاء رمز الاسترداد': 'Create the recovery code',
    'رمز الاسترداد يتيح لك اختيار كلمة مرور جديدة من شاشة الدخول إذا نسيتها.': 'The recovery code lets you choose a new password from the sign-in screen if you forget it.',
    'إنشاء رمز جديد يلغي الرمز السابق.': 'Creating a new code cancels the previous one.',

    // Excel sheets and printed reports
    'الحضور والانصراف': 'Attendance',
    'طريقة الحساب': 'How it is calculated',
    'تعليمات': 'Instructions',
    'يوم الأسبوع': 'Weekday',
    'وقت الحضور': 'Check-in time',
    'وقت الانصراف': 'Check-out time',
    'مدة العمل (س:د)': 'Time worked (h:mm)',
    'دقائق التأخير': 'Late minutes',
    'ملاحظات': 'Notes',
    'خط العرض': 'Latitude',
    'خط الطول': 'Longitude',
    'أيام العمل': 'Working days',
    'أيام الغياب': 'Days absent',
    'أيام التأخير': 'Late days',
    'ساعات العمل (س:د)': 'Hours worked (h:mm)',
    'ساعات العمل (عشري)': 'Hours worked (decimal)',
    'الساعات الإضافية (س:د)': 'Overtime (h:mm)',
    'الساعات الإضافية (عشري)': 'Overtime (decimal)',
    'نسيان الانصراف': 'Forgotten check-outs',
    'الاسم الكامل': 'Full name',
    'أيام العمل: أيام الفترة بدون أيام العطلة الأسبوعية المحددة في الإعدادات، ومن تاريخ إضافة الموظف.': 'Working days: the days of the period without the weekly days off set in Settings, counted from the day the employee was added.',
    'أيام الغياب: أيام العمل التي لم يسجّل فيها الموظف أي بصمة.': 'Days absent: working days on which the employee made no print.',
    'التأخير: يُحسب من أول حضور في اليوم مقارنةً ببداية دوام الموظف الحالية، إذا تجاوز مهلة التأخير.': 'Lateness: measured from the first check-in of the day against the employee’s current shift start, when it is beyond the grace period.',
    'ساعات العمل: مجموع الفترات بين كل حضور والانصراف الذي يليه. الحضور بلا انصراف في يوم سابق لا تُحسب مدته ويُعدّ «نسيان انصراف».': 'Hours worked: the total of the periods between each check-in and the check-out after it. A check-in with no check-out on a past day adds no time and counts as a forgotten check-out.',
    'الساعات الإضافية: ما زاد على مدة الدوام اليومية، وكل ساعات العمل في أيام العطلة.': 'Overtime: time beyond the daily shift length, plus all hours worked on days off.',
    'اكتب كل موظف في صف واحد في الورقة الأولى، ولا تغيّر عناوين الأعمدة.': 'Put each employee on one row of the first sheet, and do not change the column titles.',
    'الاسم الكامل ورقم الهوية / الإقامة (10 أرقام) مطلوبان. رقم الهوية هو رقم دخول الموظف.': 'Full name and ID / Iqama number (10 digits) are required. The ID number is what the employee signs in with.',
    'رقم الجوال اختياري، ويُستخدم لتذكير الموظف عبر واتساب.': 'The mobile number is optional and is used for WhatsApp reminders.',
    'بداية ونهاية الدوام بصيغة 08:00. إذا تُركت فارغة تكون 08:00 إلى 16:00.': 'Shift start and end are written like 08:00. If left empty they are 08:00 to 16:00.',
    'الحالة: نشط أو موقوف. إذا تُركت فارغة يكون الموظف نشطاً.': 'Status: Active or Suspended. If left empty the employee is active.',
    'الرمز السري من 4 إلى 8 أرقام. إذا تُرك فارغاً لموظف جديد يُنشأ رمز تلقائياً ويظهر في قائمة الموظفين.': 'The PIN is 4 to 8 digits. If left empty for a new employee, one is created automatically and shown in the employee list.',
    'الموظف الموجود مسبقاً (نفس رقم الهوية) تُحدَّث بياناته، والخانات الفارغة لا تغيّر شيئاً.': 'An existing employee (same ID number) is updated, and empty cells change nothing.',
    'كشف الحضور والانصراف اليومي': 'Daily attendance sheet',
    'كشف البصمات': 'Prints report',
    'تاريخ الطباعة': 'Printed on',
    'عدد البصمات': 'Prints',
    'العدد': 'Total',
    'د': 'min',
    'اعتماد: الموارد البشرية': 'Approved by: Human Resources',
    'اعتماد: المدير العام': 'Approved by: General Manager',

    // prints: one row per employee per day, employee search
    'سطر واحد لكل موظف في كل يوم': 'One row per employee per day',
    'ابحث عن موظف بالاسم أو الهوية أو الجوال': 'Search for an employee by name, ID or mobile',
    'أيام العمل المعروضة': 'Work days shown',
    'بصمة': 'prints',
    'لا يوجد موظف بهذا البحث له بصمات في هذه الفترة': 'No employee matching this search has prints in this period',
    'أول حضور': 'First check-in',
    'آخر انصراف': 'Last check-out',
    'عدد الأسطر': 'Rows',
    'إجمالي ساعات العمل': 'Total hours worked',
    'البحث': 'Search',

    // password recovery by company email
    'سنرسل رمز تحقق من 6 أرقام إلى إيميل الشركة المسجّل في الإعدادات.': 'We will send a 6-digit code to the company email saved in Settings.',
    'إرسال الرمز إلى إيميل الشركة': 'Send the code to the company email',
    'رمز التحقق من الإيميل': 'Code from the email',
    'إعادة إرسال الرمز': 'Send the code again',
    'أدخل الرمز الاحتياطي الذي حفظته من الإعدادات.': 'Enter the backup code you saved from Settings.',
    'الرمز الاحتياطي': 'Backup code',
    'لديك رمز احتياطي؟': 'Have a backup code?',
    'استخدام إيميل الشركة': 'Use the company email',
    'أرسلنا رمزاً من 6 أرقام إلى': 'We sent a 6-digit code to',
    'صالح لمدة 10 دقائق.': 'It is valid for 10 minutes.',
    'تنبيه:': 'Note:',
    'إرسال الإيميلات غير مفعّل في ForgeBase بعد، فالرسالة محفوظة في صندوق البريد المحلي (لوحة ForgeBase ← Email ← Messages).': 'Email sending is not switched on in ForgeBase yet, so the message is kept in the local mailbox (ForgeBase dashboard → Email → Messages).',
    'تم تغيير كلمة المرور. الرمز الذي استخدمته انتهى، وهذا رمز احتياطي جديد:': 'Password changed. The code you used has expired, and this is a new backup code:',
    'لا يوجد إيميل شركة في الإعدادات. استخدم الرمز الاحتياطي أو تواصل مع الدعم الفني': 'No company email is set in Settings. Use the backup code or contact technical support',
    'تعذّر إرسال الإيميل، حاول مرة أخرى بعد قليل': 'Could not send the email, try again shortly',
    'انتهت صلاحية الرمز، اطلب رمزاً جديداً': 'The code has expired, ask for a new one',
    'أدخل كلمة المرور الحالية للمتابعة': 'Enter the current password to continue',

    // settings: GM mobile, company email
    'رقم جوال المدير العام': 'General manager’s mobile',
    'إيميل الشركة': 'Company email',
    'تصل رموز استرداد كلمة المرور إلى إيميل الشركة، وتغييره يتطلب كلمة المرور. يظهر الاسم والهاتف والإيميل وجوال المدير العام في الكشوف المطبوعة.': 'Password recovery codes are sent to the company email, and changing it needs the password. The name, phone, email and the general manager’s mobile appear on printed sheets.',
    'الاسترداد عبر الإيميل': 'Recovery by email',
    'يصل رمز الاسترداد إلى': 'Recovery codes go to',
    'أضف إيميل الشركة ليصلك رمز الاسترداد عند نسيان كلمة المرور': 'Add the company email to receive a recovery code if you forget the password',
    'رسالة تجريبية': 'Test email',
    'اختياري': 'Optional',
    'رمز تحفظه عندك، يعيد لك الدخول إذا لم يصلك الإيميل': 'A code you keep, for when the email does not arrive',
    'إرسال الإيميلات غير مفعّل في ForgeBase بعد، فالرسالة محفوظة محلياً ولم تُرسل': 'Email sending is not switched on in ForgeBase yet, so the message was kept locally and not sent',
    'تم إرسال رسالة تجريبية، تحقق من صندوق الوارد': 'Test email sent, check the inbox',
    'تأكيد تغيير إيميل الشركة': 'Confirm the company email change',
    'إيميل الشركة يستقبل رموز استرداد كلمة المرور، لذلك نحتاج كلمة المرور الحالية لتغييره.': 'The company email receives password recovery codes, so the current password is needed to change it.',
    'تأكيد وحفظ': 'Confirm and save',
    'الرمز الاحتياطي يعيد لك الدخول من «نسيت كلمة المرور؟» إذا لم يصلك إيميل الشركة.': 'The backup code gets you back in from “Forgot password?” if the company email does not arrive.',
    'إنشاء رمز احتياطي جديد': 'Create a new backup code',
    'إنشاء الرمز الاحتياطي': 'Create the backup code',

    // CSV headers
    'التاريخ': 'Date',
    'الاسم': 'Name',
    'موقع الحضور': 'Check-in site',
    'إحداثيات الحضور': 'Check-in coordinates',
    'موقع الانصراف': 'Check-out site',
    'إحداثيات الانصراف': 'Check-out coordinates',
    'الحالة': 'Status',
  };

  // Strings that contain numbers or names.
  const PATTERNS = [
    [/^الدقة ±([\d.,]+) م$/, (n) => `accuracy ±${n} m`],
    [/^±([\d.,]+) م$/, (n) => `±${n} m`],
    [/^([\d.,]+) موظف نشط$/, (n) => `${n} active employee${n === '1' ? '' : 's'}`],
    [/^([\d.,]+) نشط من ([\d.,]+)$/, (a, b) => `${a} active of ${b}`],
    [/^([\d.,]+) دقيقة$/, (n) => `${n} min`],
    [/^تمت إضافة (.+)$/, (n) => `${n} added`],
    [/^سيتم حذف (.+) وجميع سجلات حضوره نهائياً\. يمكنك بدلاً من ذلك إيقاف الحساب\.$/,
      (n) => `${n} and all their attendance records will be deleted permanently. You can suspend the account instead.`],
  ];

  let lang = 'ar';
  try { lang = localStorage.getItem(KEY) === 'en' ? 'en' : 'ar'; } catch (e) {}

  function one(x) {
    if (Object.prototype.hasOwnProperty.call(EN, x)) return EN[x];
    for (const [re, fn] of PATTERNS) { const m = x.match(re); if (m) return fn(...m.slice(1)); }
    return null;
  }
  // Translates a piece of UI text; whitespace is kept, and "a · b" parts are translated one by one.
  function tr(s) {
    if (lang !== 'en' || !s || !AR.test(s)) return s;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    let out = one(m[2]);
    if (out === null && /·/.test(m[2])) {
      const parts = m[2].split(/(\s*·\s*)/);
      if (parts.some((p, i) => i % 2 === 0 && one(p.trim()) !== null)) {
        out = parts.map((p, i) => (i % 2 ? p : (one(p.trim()) ?? p))).join('');
      }
    }
    return out === null ? s : m[1] + out + m[3];
  }
  // T('Arabic text') for strings that never reach the page (CSV, share text, document title).
  const T = (s) => (lang === 'en' ? (one(s) ?? s) : s);

  /* ── page translation ── */
  const origText = new WeakMap();
  const origAttr = new WeakMap();
  const skip = (el) => el && el.closest && el.closest('[data-no-i18n], script, style');

  function translateNode(n) {
    if (n.nodeType === 3) {
      if (!AR.test(n.data) || skip(n.parentElement)) return;
      const t = tr(n.data);
      if (t !== n.data) { origText.set(n, n.data); n.data = t; }
      return;
    }
    if (n.nodeType !== 1 || skip(n)) return;
    for (const a of ATTRS) {
      const v = n.getAttribute(a);
      if (v && AR.test(v)) {
        const t = tr(v);
        if (t !== v) {
          const o = origAttr.get(n) || {};
          o[a] = v; origAttr.set(n, o);
          n.setAttribute(a, t);
        }
      }
    }
    for (const c of n.childNodes) translateNode(c);
  }
  function restoreNode(n) {
    if (n.nodeType === 3) { if (origText.has(n)) { n.data = origText.get(n); origText.delete(n); } return; }
    if (n.nodeType !== 1) return;
    const o = origAttr.get(n);
    if (o) { for (const a in o) n.setAttribute(a, o[a]); origAttr.delete(n); }
    for (const c of n.childNodes) restoreNode(c);
  }

  const baseTitle = document.title;
  function applyDocument() {
    const root = document.documentElement;
    root.lang = lang;
    root.dir = lang === 'en' ? 'ltr' : 'rtl';
    document.title = T(baseTitle);
  }
  applyDocument();

  const observer = new MutationObserver((list) => {
    if (lang !== 'en') return;
    for (const m of list) {
      if (m.type === 'childList') m.addedNodes.forEach(translateNode);
      else translateNode(m.target);
    }
  });
  function start() {
    if (lang === 'en') translateNode(document.body);
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);

  function setLang(l) {
    l = l === 'en' ? 'en' : 'ar';
    if (l === lang) return;
    lang = l;
    try { localStorage.setItem(KEY, l); } catch (e) {}
    applyDocument();
    if (lang === 'en') translateNode(document.body); else restoreNode(document.body);
    window.dispatchEvent(new CustomEvent('fikr:lang', { detail: { lang } }));
  }

  // Any element with data-lang="ar|en" inside a .lang-switch switches the language.
  document.addEventListener('click', (ev) => {
    const b = ev.target.closest && ev.target.closest('.lang-switch [data-lang]');
    if (!b) return;
    ev.preventDefault();
    setLang(b.dataset.lang);
    try { navigator.vibrate && navigator.vibrate(8); } catch (e) {}
  });

  const switchHtml = (extra) =>
    `<div class="lang-switch ${extra || ''}" role="group" aria-label="Language / اللغة" data-no-i18n>` +
    '<button type="button" data-lang="ar" lang="ar">عربي</button><button type="button" data-lang="en" lang="en">EN</button></div>';

  window.FikrI18n = {
    get lang() { return lang; },
    get locale() { return lang === 'en' ? 'en-US' : 'ar-u-nu-latn'; },
    T, tr, setLang, switchHtml,
  };
})();
