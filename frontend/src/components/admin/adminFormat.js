const cairoDateFormatter = new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });
const moneyFormatter = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export function formatMoney(value) { if (value === null || value === undefined || value === '') return '—'; const n = Number(value); return Number.isFinite(n) ? `EGP ${moneyFormatter.format(n)}` : '—'; }
export function formatDate(value) { if (!value) return '—'; const parsed = Date.parse(value); return Number.isFinite(parsed) ? cairoDateFormatter.format(new Date(parsed)) : String(value); }
export function formatLabel(value) { return value ? String(value).toLowerCase().replaceAll('_', ' ').replace(/^\w/, c => c.toUpperCase()) : '—'; }
