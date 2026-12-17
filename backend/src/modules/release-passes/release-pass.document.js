import fs from 'node:fs';

// Bundled so Arabic renders the same on any server, including Linux hosts
// with no Arabic fonts installed. Noto Naskh Arabic, SIL Open Font License
// (assets/fonts/OFL.txt). It also covers Latin letters and digits.
const FONT_URL = new URL(
  '../../../assets/fonts/NotoNaskhArabic.ttf',
  import.meta.url,
);
let fontDataUrl;

function getFontDataUrl() {
  fontDataUrl ??= `data:font/ttf;base64,${fs.readFileSync(FONT_URL).toString('base64')}`;
  return fontDataUrl;
}

const LOT_TYPE_LABELS = {
  SINGLE: 'سيارة واحدة',
  BULK: 'مجموعة سيارات',
  SCRAP: 'خردة',
};
const ITEM_TYPE_LABELS = { CAR: 'سيارة', SCRAP: 'خردة' };
const BIDDER_TYPE_LABELS = { INDIVIDUAL: 'فرد', DEALER: 'تاجر' };
const RELEASE_STATUS_LABELS = { ISSUED: 'صادر' };

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function toArabicDigits(value) {
  return String(value).replace(/[0-9]/g, (d) => ARABIC_DIGITS[d]);
}

/**
 * '1250000.50' -> '١٬٢٥٠٬٠٠٠٫٥٠'. Works on the decimal string from
 * PostgreSQL directly, so no float rounding is involved.
 */
export function formatArabicAmount(decimalString) {
  const match = /^(-?)(\d+)(?:\.(\d+))?$/.exec(
    String(decimalString ?? '').trim(),
  );
  if (!match) return escapeHtml(decimalString ?? '—');
  const [, sign, whole, fraction] = match;
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, '٬');
  return toArabicDigits(`${sign}${grouped}${fraction ? `٫${fraction}` : ''}`);
}

const dateFormatter = new Intl.DateTimeFormat('ar-EG', {
  timeZone: 'Africa/Cairo',
  dateStyle: 'long',
  timeStyle: 'short',
});

export function formatArabicDate(value) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date);
}

// Codes, chassis numbers and IDs stay left-to-right inside the Arabic text.
function ltr(value) {
  return `<bdi dir="ltr" class="ltr">${escapeHtml(value ?? '—')}</bdi>`;
}

function text(value) {
  return value === null || value === undefined || value === ''
    ? '—'
    : escapeHtml(value);
}

function fullName({ fname, minit, lname }) {
  return [fname, minit, lname].filter(Boolean).join(' ');
}

function row(label, valueHtml) {
  return `<tr><th>${label}</th><td>${valueHtml}</td></tr>`;
}

function winnerRows(winner) {
  const rows = [
    row(
      'نوع المزايد',
      text(BIDDER_TYPE_LABELS[winner.bidderType] ?? winner.bidderType),
    ),
  ];
  if (winner.bidderType === 'DEALER') {
    rows.push(
      row('اسم الشركة', text(winner.companyName)),
      row('رقم السجل التجاري', ltr(winner.commercialRegisterNo)),
      row('رقم البطاقة الضريبية', ltr(winner.taxRegisterNo)),
    );
  } else {
    rows.push(
      row('الاسم', text(fullName(winner))),
      row('الرقم القومي', ltr(winner.nationalId)),
    );
  }
  rows.push(row('اسم المستخدم', ltr(winner.username)));
  return rows.join('');
}

function itemRows(items) {
  return items
    .map((item, index) => {
      const isCar = item.itemType === 'CAR';
      const identifier = isCar
        ? ltr(item.chassisNumber)
        : text(item.materialType);
      const spec = isCar
        ? item.engineCc
          ? `${toArabicDigits(item.engineCc)} سي سي${item.condition ? ` · ${text(item.condition)}` : ''}`
          : text(item.condition)
        : formatArabicAmount(item.estimatedWeight);
      return `<tr>
        <td class="num">${toArabicDigits(index + 1)}</td>
        <td>${text(ITEM_TYPE_LABELS[item.itemType] ?? item.itemType)}</td>
        <td>${text(item.description)}</td>
        <td>${identifier}</td>
        <td>${spec}</td>
        <td>${text(item.governmentBody?.bodyName)}</td>
      </tr>`;
    })
    .join('');
}

/**
 * Builds the self-contained Arabic (RTL) HTML for one release pass. Every
 * value from the database is escaped; the page loads nothing external.
 */
export function buildReleasePassHtml({
  pass,
  lot,
  winner,
  seller,
  printedAt = new Date(),
}) {
  const items = lot?.items ?? [];
  const yard = lot?.storageSite;
  const hasScrap = items.some((item) => item.itemType === 'SCRAP');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<title>تصريح إفراج جمركي ${escapeHtml(pass.releasePassCode)}</title>
<style>
@font-face { font-family: 'Naskh'; src: url('${getFontDataUrl()}') format('truetype'); font-weight: 400 700; }
@page { size: A4; margin: 16mm 14mm; }
* { box-sizing: border-box; }
body { font-family: 'Naskh', serif; color: #111; font-size: 12.5pt; line-height: 1.6; margin: 0; }
header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 3px double #111; padding-bottom: 8px; }
header .gov { font-weight: 700; font-size: 13pt; }
header .portal { font-size: 11pt; }
h1 { text-align: center; font-size: 22pt; margin: 14px 0 6px; }
.code { text-align: center; margin: 0 auto 14px; border: 2px solid #111; padding: 6px 14px; width: fit-content; }
.code .label { font-size: 10.5pt; display: block; }
.code .value { font-size: 20pt; font-weight: 700; letter-spacing: 1px; }
h2 { font-size: 13.5pt; margin: 14px 0 4px; border-right: 4px solid #111; padding-right: 8px; }
table { width: 100%; border-collapse: collapse; }
th, td { border: 1px solid #555; padding: 4px 8px; text-align: right; vertical-align: top; }
table.kv th { width: 40%; background: #f0f0f0; font-weight: 700; }
table.items th { background: #f0f0f0; font-size: 11pt; }
table.items td { font-size: 11pt; }
td.num { text-align: center; width: 6%; }
.ltr { direction: ltr; unicode-bidi: isolate; font-family: 'Naskh', monospace; }
.two { display: flex; gap: 14px; }
.two > div { flex: 1; }
.signatures { display: flex; gap: 24px; margin-top: 28px; }
.signatures div { flex: 1; border-top: 1px solid #111; padding-top: 4px; text-align: center; font-size: 11pt; }
footer { margin-top: 18px; font-size: 10pt; color: #333; border-top: 1px solid #999; padding-top: 6px; }
tr { page-break-inside: avoid; }
</style>
</head>
<body>
<header>
  <div><div class="gov">جمهورية مصر العربية</div><div class="portal">بوابة مزادات الأصول الحكومية</div></div>
  <div class="portal">تاريخ الإصدار: ${formatArabicDate(pass.issueDate)}</div>
</header>

<h1>تصريح إفراج جمركي</h1>
<div class="code"><span class="label">رمز التصريح</span><span class="value">${ltr(pass.releasePassCode)}</span></div>

<div class="two">
<div>
<h2>بيانات التصريح</h2>
<table class="kv">
${row('حالة التصريح', text(RELEASE_STATUS_LABELS[pass.releaseStatus] ?? pass.releaseStatus))}
${row('رقم جلسة المزاد', toArabicDigits(pass.sessionId))}
${row('رقم القائمة', toArabicDigits(pass.listingId))}
${row('رقم اللوط', toArabicDigits(pass.lotId))}
${row('نوع اللوط', text(LOT_TYPE_LABELS[pass.lotType] ?? pass.lotType))}
${row('سعر البيع النهائي', `${formatArabicAmount(pass.winningPrice)} جنيه مصري`)}
</table>
</div>
<div>
<h2>بيانات المشتري</h2>
<table class="kv">${winnerRows(winner)}</table>
</div>
</div>

<h2>الأصناف المفرج عنها (${toArabicDigits(items.length)})</h2>
<table class="items">
<thead><tr><th>م</th><th>النوع</th><th>الوصف</th><th>رقم الشاسيه / نوع المادة</th><th>${hasScrap ? 'المحرك / الوزن التقديري' : 'المحرك والحالة'}</th><th>الجهة الحكومية</th></tr></thead>
<tbody>${itemRows(items)}</tbody>
</table>

<div class="two">
<div>
<h2>مكان الاستلام</h2>
<table class="kv">
${row('ساحة التخزين', text(yard?.yardName))}
${row('العنوان', text(yard?.location))}
</table>
</div>
<div>
<h2>الموظف المُصدِر</h2>
<table class="kv">
${row('الاسم', text(fullName(seller)))}
${row('الإدارة', text(seller.department))}
${row('الرقم الوظيفي', ltr(seller.employeeCode))}
</table>
</div>
</div>

<div class="signatures"><div>توقيع موظف الساحة</div><div>توقيع المستلم</div></div>

<footer>
يمكن لموظف الساحة التحقق من صحة هذا التصريح بإدخال رمز التصريح في البوابة.
· تاريخ الطباعة: ${formatArabicDate(printedAt)}
</footer>
</body>
</html>`;
}
