# PES Football DZ — LAN Multiplayer (بدون إنترنت)

نظام لعب محلي بين هاتفين عبر **Hotspot** أو **نفس شبكة Wi-Fi**، بدون إنترنت أو خوادم.

## المحتوى
| المجلد | الوصف |
|---|---|
| `lan-core/` | المكتبة (Java نقية، بدون أي اعتماد على أندرويد) — تُدمج في أي لعبة |
| `app/` | تطبيق تجريبي: واجهة إنشاء مباراة / بحث / اتصال عبر IP / Ping / الإشارة / إعادة الاتصال |
| `lan-core/src/test/.../LanSelfTest.java` | اختبار آلي على loopback (يعمل أيضاً في GitHub Actions) |

## كيف يعمل
- **المضيف (Host)**: `new LanHost(name, listener).start()` — يفتح TCP+UDP على المنفذ `47556` ويرد على البحث على UDP `47555`.
- **الاكتشاف التلقائي**: `LanDiscovery` (UDP Broadcast) + `NsdHelper` (mDNS) → قائمة الغرف: الاسم، IP، Ping، عدد اللاعبين.
- **الاتصال عبر IP**: `new LanClient(name, listener).connect("192.168.43.1")`.
- **TCP** (موثوق ومرتب، مضغوط تلقائياً عند الحجم الكبير): الإعدادات، اختيار الفرق، الأهداف، البطاقات، التبديلات…
  `sendReliable(type, bytes)`.
- **UDP** (سريع، يُسقط الحزم القديمة): الحركة، التمرير، التسديد، الكرة. `sendFast(type, bytes)`.
- **إعادة الاتصال**: عند الانقطاع يحاول العميل كل ثانية بنفس رمز الجلسة، والمضيف يحفظ مكان اللاعب 30 ثانية (`Peer.LOST` ثم `Peer.RESUMED`) فلا تضيع المباراة.
- **Ping**: UDP ping كل ثانية + مزامنة ساعة المضيف (`client.hostTimeMillis()`).
- **أدوات Netcode**: `SnapshotBuffer` (Interpolation + Lag Compensation)، `Prediction` (Client Prediction + Reconciliation)، `PacketWriter/Reader` (ضغط الأرقام إلى 16 بت).

أنواع الرسائل للعبة تبدأ من `Proto.USER` (32). ما دونها محجوز للنظام.

## التوافق مع الهواتف القديمة
`minSdk 21` (أندرويد 5.0)، بدون Compose أو AndroidX، وبدون مكتبات native، فيعمل على 32-bit و64-bit.
> ملاحظة: إذا كانت لعبة كبيرة لا تعمل على هاتف مثل Galaxy A04، فالسبب غالباً أن الـ APK يحوي مكتبات `arm64-v8a` فقط
> بينما كثير من الهواتف الاقتصادية تعمل بنظام 32-bit (`armeabi-v7a`). يجب بناء اللعبة بالمعمارية `armeabi-v7a` أيضاً.

## البناء
افتح المجلد في Android Studio، أو ارفع إلى GitHub وستبني **Actions** ملف APK تجريبياً (Artifacts).
