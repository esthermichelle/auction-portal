# التسوية (Settlement)

إزاي الـ session بتقفل، وإزاي الفايزين بيتوافق عليهم ويدفعوا، وإزاي
الـ Session Deposit بيتسوّى، وإزاي بنتعامل مع اللي ما دفعش (Defaults).
المستند ده ماشي على `docs/BUSINESS_RULES.md`؛ ولو الـ schema الحالي فيه
اختلاف عن القواعد، الاختلاف مكتوب صراحة في
[الاختلافات المعروفة](#الاختلافات-المعروفة-بين-القواعد-وال-schema-الحالي)
بدل ما نغيّر القواعد نفسها.

## الغرض والأدوار

التسوية هي اللي بتحوّل المزايدات اللي حصلت وقت ما الـ session شغالة
لمبيعات فعلية: بنختار الفايزين، البائع (Seller) بيوافق على كل فايز أو
يرفضه، الفايز الموافق عليه بيدفع كامل المبلغ، والـ deposits بترجع لصحابها
أو تتخصم أو تتاخد حسب الحالة، واللوطات (lots) اللي ما اتبعتش بترجع
`available` عشان تتعرض في مزاد جديد.

| الدور | دوره في التسوية |
| --- | --- |
| **Admin** | بيفتح ويقفل الـ sessions، وبيوافق أو يرفض الفايزين لو البائع اتأخر، وبيشغّل **Process Defaults**، وهو اللي اسمه بيتسجل في الـ audit log. |
| **Seller** | صاحب اللوطات. بيحدد الـ Starting Price والـ Minimum Bid Increment، وبيوافق أو يرفض فايز كل listing في خلال 3 أيام، وبيطلّع الـ Release Pass بعد الدفع الكامل. |
| **Bidder** | بيدفع Session Deposit واحد لكل session، وبيزايد على الـ listings، وبيدفع تمن كل فوز اتوافق عليه كامل، وبيرجع له الـ deposit (أو بيتحسب له كخصم) حسب القاعدة. |

مصطلحات بنستخدمها تحت (من `BUSINESS_RULES.md`):

- **Lot**: الحاجة اللي البائع مالكها (`lot_status`). ممكن تبقى item واحد
  أو أكتر من نفس النوع. وكل مرة الـ Lot بيدخل session، بيبقى
  **Auction Listing** (`auction_listing` وفيه `listing_status`). المزايدات
  والفوز والدفع مربوطين بالـ listing مش بالـ lot. والـ items مالهاش
  status لوحدها.
- **Starting Price**: السعر الابتدائي اللي البائع بيحدده، ولازم يكون أكبر
  بصرامة من الـ Session Deposit.
- **Minimum Bid Increment**: كل مزايدة لازم تكون على الأقل أعلى مزايدة
  حالية + الـ increment (أول مزايدة لازم تكون على الأقل الـ Starting
  Price). المزايدات المتساوية ممنوعة. كسر التعادل (احتياطي): الأقدم
  `created_at` الأول، بعدين أقل `bid_id`. والـ `created_at` دايمًا
  الـ database هي اللي بتحطه.
- **Session Deposit**: deposit واحد لكل bidder في كل session (مش لكل
  lot). عشان يزايد، لازم يكون فيه دفعة deposit **مدفوعة** بالمبلغ
  المضبوط بالظبط، والـ deposit لسه في حالة `held`.

## آلات الحالات (State Machines)

### الـ Session

الحالات: `scheduled` → `open` → `closing` → `settled`. الـ session ممكن
تتلغي بس وهي `scheduled`. و`settled` معناها إن الفايزين اتختاروا وغير
الفايزين اتردّت لهم فلوسهم؛ وده **مش** بيستنى الدفع.

```mermaid
stateDiagram-v2
    [*] --> scheduled
    scheduled --> open : Seller or Admin opens
    scheduled --> cancelled : Cancel while scheduled
    open --> closing : Admin closes session
    closing --> settled : Winners picked, non-winners refunded
    settled --> [*]
    cancelled --> [*]
```

قرارات مهمة هنا:

- مين يحرّك الـ session من `scheduled` لـ `open`؟ البائع صاحب الـ session
  نفسه أو أي Admin. البائعين التانيين والـ bidders بياخدوا 403. والتغيير
  بيتكتب في `session_log` (وكمان في `audit_log` لو اللي عمله Admin).
- هل الـ Admin ممكن يقفل الـ session قبل `end_time` بتاعها؟ أيوه. القفل
  المبكر بيتميّز بوضوح في `session_log` (الوصف بيقول إنه اتقفل قبل
  `end_time`)، والـ `admin_id` الحقيقي بيتسجل في `audit_log`.

### الـ Listing

نتيجة كل listing بتتسجل في `auction_listing.listing_status`. والـ listings
اللي مافيهاش مزايدات بتبقى `unsold` (وبالتالي مستبعدة من شرط "كل listing
لها فايز").

```mermaid
stateDiagram-v2
    [*] --> open : Lot listed in a session
    open --> won : Highest bid wins at close
    open --> unsold : No bids at close
    won --> returned_to_fresh_auction : Winner rejected or defaults
    unsold --> [*]
    returned_to_fresh_auction --> [*]
```

### الفوز (Win)

موافقة البائع بتقرر كل فوز لوحده. مهلة البائع **3 أيام**؛ وبعدها الطلب
بيتصعّد (*escalated*) للـ Admin. والتصعيد ده مش حالة متخزنة، ده query:
`awaiting_approval AND approval_due_at <= now()`. ومهلة الدفع **7 أيام
بعد الموافقة النهائية**، ومتخزنة لكل فوز لوحده (`payment_deadline`).

```mermaid
stateDiagram-v2
    [*] --> awaiting_approval : Winner picked at close
    awaiting_approval --> approved : Seller approves (or Admin after timeout)
    awaiting_approval --> rejected : Seller rejects (or Admin after timeout)
    approved --> paid : Paid in full before payment_deadline
    approved --> defaulted : Process Defaults after payment_deadline
    rejected --> [*]
    paid --> [*]
    defaulted --> [*]
```

### الـ Lot

`lot_status` على مستوى الـ lot. الـ lot بيبقى `listed` لما يدخل session،
و`sold` بس بعد ما يدفع كامل. واللوطات اللي ما اتبعتش أو اللي اترفض
فايزها أو اللي فايزها ما دفعش بترجع `available` عشان البائع يعرضها في
session جديدة. والـ service بتحدّث `lot_status` في نفس الـ transaction
اللي عمل العملية المسببة. والـ lot عمره ما بيخلط عربيات بـ scrap
(لازم `item_type` يطابق `lot_type`).

```mermaid
stateDiagram-v2
    [*] --> available : Lot created
    available --> listed : Added to a session
    available --> withdrawn : Seller withdraws (no live listing)
    listed --> sold : Fully paid
    listed --> available : Unsold, rejected or defaulted
    sold --> [*]
    withdrawn --> [*]
```

## نتائج الـ Deposit

`refund_status`: ‏`held` → ‏`refunded` | ‏`forfeited` | ‏`applied`. التلات
نتايج نهائיים، و`held` عمرها ما بترجع بعد ما تتغير.

| النتيجة | بتحصل إمتى | القاعدة |
| --- | --- | --- |
| `held` | الـ bidder دفع الـ Session Deposit المضبوط، والـ session لسه ما اتسوّتش بالنسبة له. | بس الـ deposit **المدفوع** اللي لسه `held` ينفع يزايد بيه. الـ deposit اللي اتردّت أو اتاخدت ما ينفعش يتزايد بيها. |
| `refunded` | الـ bidder ما كسبش حاجة (بما فيهم المسجلين اللي ما زايدوش أصلًا)، أو كل فوز اترفض من البائع، أو آخر التزام مفتوح انتهى برفض البائع. | بتتردّ لما الـ session تتسوّى. ورفض البائع مافيهوش أي مصادرة: الـ lot بيرجع لمزاد جديد. |
| `forfeited` | الـ bidder اتأخر في دفع **أي** فوز اتوافق عليه (ما دفعش قبل المهلة، وده بيعالجه Process Defaults). | الـ deposit **كله** بيتاخد، من غير أي خصم. واللوطات اللي اندفعت خلاص بتفضل للفايز (الـ Release Pass بيطلع). والتأخير في lot واحد ما بيلغيش باقي اللوطات الموافق عليها: مهل دفعهم لسه سارية، بس الـ deposit خلاص اتاخد، فبيدفعوا كامل ومافيش خصم. |
| `applied` | الفايز دفع كل اللوطات الموافق عليها كامل. | الـ deposit بيتحسب كخصم (credit) على **آخر** دفعة (`applied`). وكل اللوطات اللي كسبها بتتدفع كاملة (`item_payment`، مافيش أقساط) قبل ما الخصم يتحط على الأخيرة. |

## الخطوات (Flows)

### 1. قفل الـ Session (Close Session) — Admin

ده إجراء يدوي من الـ Admin، بيشتغل في **transaction واحدة** مع
`SELECT ... FOR UPDATE` على صف الـ session. وتشغيله تاني ما بيعملش
حاجة (idempotent): تحديثات الحالة الشرطية ببساطة مش هتلاقي حاجة
تطابقها تاني مرة.

1. اقفل صف الـ session (`SELECT ... FOR UPDATE`) واتأكد إنه `open`
   (والـ Admin ممكن يقفل `open` قبل `end_time`؛ القفل المبكر مكتوب
   كده في وصف `session_log`).
2. حرّك الـ session من `open` لـ `closing`.
3. لكل listing لسه `open`، اختار الفايز: أعلى مزايدة. كسر تعادل احتياطي:
   الأقدم `created_at` الأول، بعدين أقل `bid_id` (والـ `created_at`
   الـ database هي اللي بتحطه؛ أصلًا المزايدات المتساوية مش مقبولة).
   والـ listings اللي مافيهاش مزايدات بتبقى `unsold` ومالهاش فايز.
4. اعمل فوز (win) لكل listing كسبانة في حالة `awaiting_approval`، مع
   `approval_due_at` بعد 3 أيام.
5. ردّ الـ deposit لكل مشارك ما كسبش حاجة — بما فيهم المسجلين اللي ما
   زايدوش أصلًا — بتحويل الـ deposit من `held` لـ `refunded`.
6. حرّك الـ session من `closing` لـ `settled`. و`settled` معناها
   الفايزين اتختاروا وغير الفايزين اتردّت لهم فلوسهم؛ ومش بيستنى
   المدفوعات.
7. اكتب `session_log` (الحالة القديمة والجديدة للـ session)
   و`audit_log` بالـ `admin_id` **الحقيقي** بتاع الـ Admin اللي قفل
   الـ session.

### 2. موافقة الفايز (Winner Approval) — البائع، مهلة 3 أيام، وتصعيد للـ Admin

1. فايز كل listing بيوافق عليه البائع لوحده
   (`awaiting_approval` → ‏`approved` | ‏`rejected`).
2. البائع عنده **3 أيام**. لو `approval_due_at` عدّى من غير قرار، الفوز
   بيتصعّد (*escalated*): التصعيد مش حالة متخزنة، ده الـ query بتاع
   `awaiting_approval AND approval_due_at <= now()`.
3. بعد التصعيد، الـ Admin يقدر يوافق أو يرفض نيابة عن البائع؛ وده
   بيتسجل في الـ audit log.
4. الموافقة نهائية للفوز ده وبتشغّل عدّاد الدفع:
   `payment_deadline` = **7 أيام بعد الموافقة النهائية**.
5. الرفض: الـ lot بيرجع `available` لمزاد جديد ومافيش مصادرة. ولو
   الرفض قفل آخر التزام مفتوح للفايز، الـ deposit بيبقى `refunded`؛
   ولو كل الفوزات اترفضت، الـ deposit بيبقى `refunded`.

### 3. الدفع، مع خصم الـ deposit على آخر دفعة

1. كل اللوطات اللي كسبها بتتدفع **كامل** (`item_payment`، مافيش أقساط).
   والمهلة لكل فوز لوحده: **7 أيام بعد الموافقة النهائية**.
2. مافيش دفعة (لا إنشاء ولا إكمال) بتتقبل بعد `payment_deadline` —
   حتى لو Process Defaults لسه ما اشتغلش.
3. لما الفايز يكون دفع كل اللوطات الموافق عليها كامل، الـ deposit
   بيتحسب `applied` كخصم على **آخر** دفعة. وقبل آخر دفعة دي، الـ deposit
   بيفضل `held`.
4. لو الفايز اتأخر في lot واحد، الـ deposit خلاص اتاخد (`forfeited`،
   كله ومن غير خصم)، فباقي اللوطات الموافق عليها — اللي لسه سارية —
   بتتدفع كامل من غير أي credit. واللوطات اللي اندفعت خلاص بتفضل
   للفايز و الـ Release Pass بتاعها بيطلع.
5. الـ lot المدفوع كامل بيبقى `sold` (والـ `lot_status` بيتحدث في نفس
   الـ transaction بتاعة الدفع)، والـ Release Pass مربوط بالـ listing.

### 4. معالجة المتأخرين (Process Defaults) — Admin

ده إجراء يدوي من الـ Admin — مافيش background job. وتشغيله أكتر من مرة
آمن (idempotent) عشان كل كتابة شرطية على صف مقفول بـ
`SELECT ... FOR UPDATE`، وكل فوز اتغيّر بياخد صفوف `audit_log` +
`win_log` **خاصة بيه**.

1. هات الفوزات اللي لسه `approved` وعدّى عليها `payment_deadline`.
2. لكل فوز من دول، في transaction واحدة لكل فوز:
   - حوّل الفوز من `approved` لـ `defaulted` (شرطيًا على الحالة الحالية،
     فالتشغيل التاني مش هيلاقي حاجة)؛
   - صادر الـ deposit بتاع الـ bidder **بس** `WHERE refund_status = 'held'`
     (الـ deposit اللي اتردّت أو اتحسبت أو اتاخدت خلاص ما بتتلمسش) —
     وإعادة عرض الـ lot تحت مربوطة بتحديث **الفوز** مش بتحديث الـ deposit؛
   - أي دفعة `pending` متبقية على الفوز المتأخر بتتحول لـ `failed`
     (من الـ service)؛
   - رجّع الـ lot لـ `available` (والـ listing بتتسجل
     `returned_to_fresh_auction`) عشان البائع يعرضه تاني؛
   - اكتب صفوف `audit_log` + `win_log` الخاصة بالفوز ده بالـ `admin_id`
     الحقيقي.
3. الـ bidder اللي اتأخر على lot ما يقدرش يزايد على الـ lot ده تاني
   أبدًا (اللوطات التانية عادي).

**المزاد الجديد (Fresh auction)** = `auction_listing` جديد في session
جديدة البائع بيعملها (وده بيحتاج deposit جديد). واللوطات المرفوضة
وغير المباعة والمتأخر فيها فايزها كلها بترجع `available` لكده.

## مين بينفّذ إيه: الـ database ولا الـ services؟

| القاعدة | بتتنفذ فين |
| --- | --- |
| مجالات القيم (الحالات والأنواع والمبالغ الموجبة و`end_time > start_time` والـ Starting Price ‏`> 0` والـ Minimum Bid Increment ‏`> 0` وسعر الفوز ≥ الـ Starting Price) | Database عبر `CHECK` constraints |
| listing نشط/مدفوع واحد لكل lot؛ وdeposit نشط/مدفوع واحد لكل (bidder, session)؛ وزوج أقساط واحد على الأكثر لكل listing | Database عبر partial unique indexes |
| الـ foreign keys: lot ↔ listing، وitem ↔ النوع الفرعي car/scrap، و`audit_log` ↔ صف النوع الفرعي بتاعه (`user_log`، `session_log`، `win_log`) | Database عبر FKs |
| أهداف الدفع: دفعات الـ deposit للـ session، ودفعات الـ item للـ listing | Database عبر `CHECK` ‏(`ck_payment_target`) |
| الـ deposit مدفوع وبالمبلغ المضبوط ولسه `held` قبل المزايدة | Service (بيقرا صف الـ deposit جوه transaction المزايدة) |
| المزايدة ≥ الـ Starting Price (أول مزايدة) و≥ أعلى مزايدة + الـ Minimum Bid Increment؛ رفض المتساوي؛ وكسر التعادل بالأقدم `created_at` ثم أقل `bid_id` | Service، جوه الـ transaction (والـ DB هي اللي بتخزن `created_at`/`bid_timestamp`)؛ ممنوع الـ pre-check بره الـ transaction اللي بتدخل المزايدة |
| انتقالات الحالة نفسها (session وlisting وwin وlot وdeposit) وتحديثات `lot_status` في نفس الـ transaction المسببة | Service |
| مين يفتح الـ session (البائع صاحبها أو Admin، والباقي 403)؛ وتمييز القفل المبكر؛ والـ `admin_id` الحقيقي في `audit_log` | Service (+ كتابات الـ audit) |
| مهلة موافقة البائع 3 أيام وquery التصعيد للـ Admin؛ ومهلة الدفع 7 أيام (رفض الإنشاء/الإكمال المتأخر حتى قبل Process Defaults) | Service |
| نتائج الـ deposit: رد غير الفايزين عند التسوية، والرد عند رفض الكل / رفض آخر التزام، وcredit ‏`applied` على آخر دفعة بس، ومصادرة الـ deposit كله عند أي تأخير | Service |
| ذرية قفل الـ session: ‏`SELECT ... FOR UPDATE` على الـ session، واختيار الفايز، وتمييز `unsold`، ورد الـ deposits، وإعادة التشغيل الآمنة | Service |
| ‏Process Defaults: التحديثات الشرطية (`WHERE refund_status = 'held'`)، وأقفال الصفوف لكل فوز، وتحويل الدفعة `pending` المتبقية لـ `failed`، وصفوف `audit_log` + `win_log` واحدة لكل فوز اتغيّر، وربط إعادة العرض بتحديث الفوز | Service (والـ FKs بتاعة الـ DB بتضمن إن كل صف audit له صف النوع الفرعي بتاعه بالضبط) |
| الـ bidder المتأخر ما يزايدش على نفس الـ lot تاني أبدًا؛ والمزاد الجديد = listing جديد في session جديدة بـ deposit جديد | Service |
| أهلية التسجيل والمزايدة (`account_status = active` و`verification_status = approved` وكارت الضريبة للتاجر بعد `end_time` بتاعة الـ session)؛ والاحتيال بيتميّز للـ Admin وهو اللي يقرر — مافيش إيقاف تلقائي | Service |

## الاختلافات المعروفة بين القواعد والـ schema الحالي

القواعد اللي فوق هي قواعد الشغل المعتمدة (`docs/BUSINESS_RULES.md`، وهي
المرجع بعد الـ schema). والـ migration الموجودة حاليًا على `main`
(`backend/migrations/1797025308718_initial-schema.sql`) **لسه** ما
بتغطيش كل ده. الاختلافات دي متسجلة هنا عشان محدش يقرا القواعد على إنها
متنفذة خلاص. وهي محتاجة تغييرات في الـ schema (migrations جديدة)؛ ومافيش
كود في الـ repo بيغيّرها كجزء من توثيق التسوية:

- **حالات الـ session**: القواعد بتستخدم `scheduled → open → closing → settled`
  (و`cancelled`). الـ migration بتستخدم `DRAFT` و`PENDING_APPROVAL`
  و`SCHEDULED` و`LIVE` و`SUSPENDED` و`CLOSED` و`CANCELLED` — مافيش حالة
  `closing` والأسماء مختلفة.
- **حالات الـ listing**: القواعد بتستخدم `open` و`won` و`unsold`
  و`returned_to_fresh_auction`. الـ migration بتستخدم `SCHEDULED`
  و`LIVE` و`PENDING_APPROVAL` و`AWAITING_DOWN_PAYMENT`
  و`AWAITING_FINAL_PAYMENT` و`PAID` و`UNSOLD` و`REJECTED` و`DEFAULTED`
  و`CANCELLED`.
- **حالة الفوز (Win)**: القواعد عندها حالة لكل فوز (`awaiting_approval`
  و`approved` و`rejected` و`paid` و`defaulted`) مع `approval_due_at`
  و`payment_deadline`. الـ migration مافيهاش جدول win: الموافقة
  `approval_status` و`approved_by_seller_id` و`approval_date` على الـ
  listing، ومافيش عمودين `approval_due_at` ولا `payment_deadline`.
- **نتائج الـ deposit**: القواعد بتستخدم `held` و`refunded` و`forfeited`
  و`applied`. الـ migration فيها `participates_in.refund_status` قيمته
  `HELD` و`ELIGIBLE` و`REFUNDED` و`FORFEITED` — ‏`ELIGIBLE` بدل
  `applied`، ومافيش عمود للـ credit على آخر دفعة.
- **المدفوعات**: القواعد بتقول إن اللوطات المكسبانة بتتدفع كامل
  (`item_payment`، مافيش أقساط). الـ migration بدل كده بتقسّم دفعة
  الـ listing لـ `DOWN_PAYMENT` + `FINAL_BALANCE` (واحدة من كل نوع لكل
  listing).
- **أنواع الـ audit**: القواعد محتاجة صفوف `win_log` لكل فوز اتأخر أو
  اتوافق عليه. الـ migration فيها `user_log` و`session_log` بس؛
  و`audit_log.log_type` قيمته `USER | SESSION` — مافيش `WIN`.
- **حالات الـ lot**: القواعد فيها `withdrawn`. الـ migration فيها
  `lot_status` قيمته `AVAILABLE` و`LISTED` و`SOLD` بس.
- **تريجرز الـ database**: القواعد اتصممت على افتراض إن قواعد كتير
  بتتنفذ كمان بـ triggers/functions في الـ database. الـ migration
  الحالية مافيهاش **ولا trigger واحد** — التنفيذ الموجود النهاردة
  `CHECK`s وFKs وpartial unique indexes بس، فكل قواعد دورة الحياة اللي
  فوق لازم تتنفذ جوه الـ services بـ transactions.
