const cairoDateFormatter = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Africa/Cairo",
});
const moneyFormatter = new Intl.NumberFormat("en-GB", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatMoney(value) {
  if (value === null || value === undefined || value === "") {
    return "�";
  }

  const numericValue = Number(value);
  return Number.isFinite(numericValue)
    ? `EGP ${moneyFormatter.format(numericValue)}`
    : "�";
}

export function formatDate(value) {
  if (!value) {
    return "�";
  }

  const parsedDate = Date.parse(value);
  return Number.isFinite(parsedDate)
    ? cairoDateFormatter.format(new Date(parsedDate))
    : String(value);
}

export function formatLabel(value) {
  return value
    ? String(value)
        .toLowerCase()
        .replaceAll("_", " ")
        .replace(/^\w/, (character) => character.toUpperCase())
    : "�";
}
