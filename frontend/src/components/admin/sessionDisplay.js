const cairo = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: 'Africa/Cairo',
});
const money = new Intl.NumberFormat('en-GB', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
export const amount = (value) =>
  value == null ? '—' : 'EGP ' + money.format(value);
export const dateText = (value) =>
  value && Number.isFinite(Date.parse(value))
    ? cairo.format(new Date(value))
    : '—';
export const label = (value) =>
  value ? value[0] + value.slice(1).toLowerCase().replaceAll('_', ' ') : '—';
export const typeText = (value) =>
  ({ SINGLE_VEHICLES: 'Single vehicles', BULK_AND_SCRAP: 'Bulk & scrap' })[
    value
  ] ?? label(value);
