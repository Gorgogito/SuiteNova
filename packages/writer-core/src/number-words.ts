// Los formatos «\* CardText», «\* OrdText» y «\* DollarText» de Word: un número escrito con letras, con las mismas palabras que
// usa Word (comprobadas en Word 16: «Ciento» para 100 y «Veintiuno mil» para 21 000). Word solo llega hasta 999 999.

const ES_UNITS = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciséis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidós', 'veintitrés', 'veinticuatro', 'veinticinco', 'veintiséis', 'veintisiete', 'veintiocho', 'veintinueve'];
const ES_TENS = ['', '', '', 'treinta', 'cuarenta', 'cincuenta', 'sesenta', 'setenta', 'ochenta', 'noventa'];
const ES_HUNDREDS = ['', 'ciento', 'doscientos', 'trescientos', 'cuatrocientos', 'quinientos', 'seiscientos', 'setecientos', 'ochocientos', 'novecientos'];
const ES_ORD_UNITS = ['', 'primero', 'segundo', 'tercero', 'cuarto', 'quinto', 'sexto', 'séptimo', 'octavo', 'noveno', 'décimo', 'undécimo', 'duodécimo'];
const ES_ORD_TENS = ['', 'décimo', 'vigésimo', 'trigésimo', 'cuadragésimo', 'quincuagésimo', 'sexagésimo', 'septuagésimo', 'octogésimo', 'nonagésimo'];
const ES_ORD_HUNDREDS = ['', 'centésimo', 'ducentésimo', 'tricentésimo', 'cuadringentésimo', 'quingentésimo', 'sexcentésimo', 'septingentésimo', 'octingentésimo', 'noningentésimo'];

const EN_UNITS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function esBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const tail = !rest ? '' : rest < 30 ? ES_UNITS[rest]! : ES_TENS[Math.floor(rest / 10)]! + (rest % 10 ? ` y ${ES_UNITS[rest % 10]!}` : '');
  return [h ? ES_HUNDREDS[h]! : '', tail].filter(Boolean).join(' ');
}

function enBelow1000(n: number): string {
  const h = Math.floor(n / 100);
  const rest = n % 100;
  const tail = !rest ? '' : rest < 20 ? EN_UNITS[rest]! : EN_TENS[Math.floor(rest / 10)]! + (rest % 10 ? `-${EN_UNITS[rest % 10]!}` : '');
  return [h ? `${EN_UNITS[h]!} hundred` : '', tail].filter(Boolean).join(' ');
}

const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** A whole number from 0 to 999 999 in words; null outside that range. */
export function cardinalText(n: number, locale: string): string | null {
  if (!Number.isInteger(n) || n < 0 || n > 999999) return null;
  const es = locale.startsWith('es');
  if (n === 0) return es ? 'Cero' : 'zero';
  const thousands = Math.floor(n / 1000);
  const rest = n % 1000;
  const below = es ? esBelow1000 : enBelow1000;
  const head = !thousands ? '' : es ? (thousands === 1 ? 'mil' : `${below(thousands)} mil`) : `${below(thousands)} thousand`;
  const out = [head, rest ? below(rest) : ''].filter(Boolean).join(' ');
  return es ? capital(out) : out;
}

/** The ordinal in words («vigésimo primero», «twenty-first»). */
export function ordinalText(n: number, locale: string): string | null {
  if (!Number.isInteger(n) || n < 1 || n > 999999) return null;
  if (locale.startsWith('es')) {
    const thousands = Math.floor(n / 1000);
    const rest = n % 1000;
    const h = Math.floor(rest / 100);
    const t = rest % 100;
    const tail = !t ? '' : t < 13 ? ES_ORD_UNITS[t]! : [ES_ORD_TENS[Math.floor(t / 10)]!, ES_ORD_UNITS[t % 10]!].filter(Boolean).join(' ');
    const head = !thousands ? '' : thousands === 1 ? 'milésimo' : `${esBelow1000(thousands)} milésimo`;
    return capital([head, h ? ES_ORD_HUNDREDS[h]! : '', tail].filter(Boolean).join(' '));
  }
  const words = cardinalText(n, 'en')!;
  const irregular: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
  return words.replace(/[a-z]+$/, (last) => irregular[last] ?? (last.endsWith('y') ? `${last.slice(0, -1)}ieth` : `${last}th`));
}

/** An amount as Word writes it for a cheque: the whole part in words and the cents over 100. */
export function dollarText(n: number, locale: string): string | null {
  const cents = Math.round(Math.abs(n) * 100);
  const whole = cardinalText(Math.floor(cents / 100), locale);
  if (whole === null) return null;
  return `${whole} ${locale.startsWith('es') ? 'con' : 'and'} ${String(cents % 100).padStart(2, '0')}/100`;
}
