/** A number written with a point or a comma for the decimals, with or without thousands. */
export function numberOf(value: string): number | null {
  let v = value.trim().replace(/\s/g, '').replace(/^[$€£]|[%$€£]$/g, '');
  if (!/^-?[\d.,]+$/.test(v) || !/\d/.test(v)) return null;
  const comma = v.lastIndexOf(',');
  const point = v.lastIndexOf('.');
  if (comma >= 0 && point >= 0) v = comma > point ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '');
  else if (comma >= 0) v = v.indexOf(',') === comma ? v.replace(',', '.') : v.replace(/,/g, '');
  else if (v.indexOf('.') !== point) v = v.replace(/\./g, '');
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
