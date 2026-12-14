/*
 * Formato de números de las etiquetas de los ejes y de los estadísticos. Cada producto registra el suyo (los de Office: «0.00», «#,##0»,
 * «0%»…); mientras no haya ninguno se usa uno general.
 */
export type NumberFormatter = (value: number, format?: string) => string;

const general: NumberFormatter = (v) => (Number.isFinite(v) ? String(Math.round(v * 1e10) / 1e10) : String(v));
let formatter: NumberFormatter = general;

/** Registra el formato de números (p. ej. el de `calc-engine`). Sin argumento vuelve al general. */
export function setChartNumberFormatter(f?: NumberFormatter): void {
  formatter = f ?? general;
}

export const formatChartNumber: NumberFormatter = (v, f) => formatter(v, f);

const MONTHS = { es: ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'], en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] };

/** An Excel date serial with a date format; undefined when the format is not one of dates. */
export function formatChartDate(serial: number, format: string, locale: 'es' | 'en'): string | undefined {
  const code = format.replace(/\[[^\]]*\]|"[^"]*"|\\./g, '').split(';')[0]!;
  if (!/[dy]|mmm/i.test(code) || !Number.isFinite(serial)) return undefined;
  const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(serial) * 86400000);
  const d = date.getUTCDate();
  const m = date.getUTCMonth();
  const y = date.getUTCFullYear();
  const two = (n: number) => String(n).padStart(2, '0');
  // «m/d/yyyy» is Office's short date: it follows the language
  if (/^m\/d\/yy(yy)?$/i.test(code)) return locale === 'es' ? `${d}/${two(m + 1)}/${y}` : `${m + 1}/${d}/${y}`;
  return code.replace(/yyyy|yy|mmmm|mmm|mm|m|dd|d/gi, (t) => {
    const k = t.toLowerCase();
    if (k === 'yyyy') return String(y);
    if (k === 'yy') return two(y % 100);
    if (k === 'mmmm') return MONTHS[locale][m]!;
    if (k === 'mmm') return MONTHS[locale][m]!.slice(0, 3);
    if (k === 'mm') return two(m + 1);
    if (k === 'm') return String(m + 1);
    return k === 'dd' ? two(d) : String(d);
  });
}
