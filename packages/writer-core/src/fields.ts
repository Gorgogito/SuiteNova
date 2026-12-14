// Campos de Word: cómo se lee una instrucción y con qué texto se muestra. Sirve para «Insertar campo», «Actualizar campos»
// y las zonas de encabezado y pie. Lo que no se sabe calcular devuelve null y el campo conserva el resultado que tenía.

import { fieldFormula } from './field-formula';
import { cardinalText, dollarText, ordinalText } from './number-words';

const NOT_REPRESENTABLE = '¡Error! No se puede presentar el número con el formato especificado.';

/** A field inside the instruction of another one is kept between these (private use characters): start, its result, end. */
export const FIELD_OPEN = '\uE000';
export const FIELD_SEP = '\uE001';
export const FIELD_CLOSE = '\uE002';

/** The instruction as Word shows it, with braces around the fields inside it. */
export function displayCode(instr: string): string {
  return instr.replace(new RegExp(`${FIELD_SEP}[^${FIELD_OPEN}${FIELD_CLOSE}]*${FIELD_CLOSE}`, 'g'), ' }').split(FIELD_CLOSE).join(' }').split(FIELD_OPEN).join('{ ').trim();
}

/** What the user typed, braces and all, as an instruction is kept. */
export function codeToInstr(code: string): string {
  return code.replace(/\{\s*/g, FIELD_OPEN).replace(/\s*\}/g, FIELD_CLOSE);
}

export interface NestedField {
  instr: string;
  result: string;
}

/** The instruction cut into plain text and the fields inside it. */
export function splitInstr(instr: string): (string | NestedField)[] {
  const out: (string | NestedField)[] = [];
  let text = '';
  for (let i = 0; i < instr.length; i++) {
    if (instr[i] !== FIELD_OPEN) {
      text += instr[i];
      continue;
    }
    let depth = 1;
    let sep = -1;
    let j = i + 1;
    for (; j < instr.length; j++) {
      if (instr[j] === FIELD_OPEN) depth++;
      else if (instr[j] === FIELD_CLOSE && --depth === 0) break;
      else if (instr[j] === FIELD_SEP && depth === 1) sep = j;
    }
    if (text) out.push(text);
    text = '';
    out.push({ instr: instr.slice(i + 1, sep < 0 ? j : sep), result: sep < 0 ? '' : instr.slice(sep + 1, j) });
    i = j;
  }
  if (text) out.push(text);
  return out;
}

export interface FieldValues {
  now?: Date;
  locale?: string;
  title?: string;
  subject?: string;
  author?: string;
  keywords?: string;
  comments?: string;
  category?: string;
  company?: string;
  custom?: Record<string, string>;
  created?: Date | null;
  saved?: Date | null;
  fileName?: string;
  userName?: string;
  page?: number | string;
  pages?: number;
  words?: number;
  characters?: number;
  /** The text of the nearest paragraph with that style. */
  styleText?: (style: string) => string | null;
  bookmarkText?: (name: string) => string | null;
  /** The variables of the document (DOCVARIABLE). */
  variables?: Record<string, string>;
  template?: string;
  revision?: number;
  editMinutes?: number;
  lastSavedBy?: string;
  section?: number;
  sectionPages?: number;
}

// ------------------------------------------------------------------------------------------------ formats

const DATE_TOKEN = /'([^']*)'|dddd|ddd|dd|d|MMMM|MMM|MM|M|yyyy|yy|HH|H|hh|h|mm|m|ss|s|am\/pm|AM\/PM/g;

/** A date with a Word picture (`d 'de' MMMM 'de' yyyy`). */
export function formatDate(d: Date, picture: string, locale = 'es'): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const name = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(locale, o).format(d).replace(/\.$/, '');
  const h12 = d.getHours() % 12 || 12;
  const spanish = locale.startsWith('es');
  return picture.replace(DATE_TOKEN, (t, literal: string | undefined) => {
    if (literal !== undefined) return literal;
    switch (t) {
      case 'dddd': return name({ weekday: 'long' });
      case 'ddd': return name({ weekday: 'short' });
      case 'dd': return two(d.getDate());
      case 'd': return String(d.getDate());
      case 'MMMM': return name({ month: 'long' });
      case 'MMM': return name({ month: 'short' });
      case 'MM': return two(d.getMonth() + 1);
      case 'M': return String(d.getMonth() + 1);
      case 'yyyy': return String(d.getFullYear());
      case 'yy': return two(d.getFullYear() % 100);
      case 'HH': return two(d.getHours());
      case 'H': return String(d.getHours());
      case 'hh': return two(h12);
      case 'h': return String(h12);
      case 'mm': return two(d.getMinutes());
      case 'm': return String(d.getMinutes());
      case 'ss': return two(d.getSeconds());
      case 's': return String(d.getSeconds());
      default: {
        const pm = d.getHours() >= 12;
        if (spanish) return pm ? 'p. m.' : 'a. m.';
        const s = pm ? 'pm' : 'am';
        return t === 'AM/PM' ? s.toUpperCase() : s;
      }
    }
  });
}

/** A number with a Word numeric picture (`#,##0.00`, `$0`). */
export function formatPicture(n: number, picture: string): string {
  const m = /[#0x][#0x.,]*|\.[#0]+/.exec(picture);
  if (!m) return picture;
  const body = m[0];
  const point = body.includes('.') ? '.' : /,0{1,2}$/.test(body) ? ',' : '';
  const [whole = '', fraction = ''] = point ? [body.slice(0, body.lastIndexOf(point)), body.slice(body.lastIndexOf(point) + 1)] : [body, ''];
  const fixed = Math.abs(n).toFixed(fraction.length);
  let [int = '0', dec = ''] = fixed.split('.');
  int = int.padStart((whole.match(/0/g) ?? []).length, '0');
  const group = point === ',' ? '.' : ',';
  if (whole.includes(group)) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, group);
  const sign = n < 0 && Number(fixed) !== 0 ? '-' : '';
  return picture.slice(0, m.index).replace(/'/g, '') + sign + int + (point ? point + dec : '') + picture.slice(m.index + body.length).replace(/'/g, '');
}

function toRoman(n: number): string {
  const map: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];
  let out = '';
  for (const [v, s] of map) while (n >= v) (out += s), (n -= v);
  return out;
}
const toLetters = (n: number): string => (n > 0 ? String.fromCharCode(97 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1) : '');

/** The general switches (`\* Upper`, `\* roman`) and the numeric picture (`\# "0.0"`) applied to a result. */
export function applyFieldFormat(value: string, switches: string | null | undefined, locale = 'es'): string {
  if (!switches) return value;
  let out = value;
  const number = () => Number(out.trim().replace(',', '.'));
  const picture = /\\#\s*(?:"([^"]*)"|(\S+))/.exec(switches);
  if (picture && out.trim() !== '' && Number.isFinite(number())) out = formatPicture(number(), picture[1] ?? picture[2]!);
  for (const m of switches.matchAll(/\\\*\s*(\S+)/g)) {
    const f = m[1]!;
    const n = number();
    const whole = out.trim() !== '' && Number.isInteger(n) && n >= 0;
    switch (f.toLowerCase()) {
      case 'upper': out = out.toLocaleUpperCase(locale); break;
      case 'lower': out = out.toLocaleLowerCase(locale); break;
      case 'firstcap': out = out.charAt(0).toLocaleUpperCase(locale) + out.slice(1); break;
      case 'caps': out = out.replace(/(^|\s)(\S)/g, (_x, s: string, c: string) => s + c.toLocaleUpperCase(locale)); break;
      // the case of the switch is the case of the letters
      case 'roman': if (whole) out = f[0] === 'R' ? toRoman(n).toUpperCase() : toRoman(n); break;
      case 'alphabetic': if (whole) out = f[0] === 'A' ? toLetters(n).toUpperCase() : toLetters(n); break;
      case 'hex': if (whole) out = n.toString(16).toUpperCase(); break;
      case 'cardtext':
      case 'ordtext':
      case 'dollartext': {
        if (out.trim() === '' || !Number.isFinite(n)) break;
        const words = f.toLowerCase() === 'cardtext' ? cardinalText(Math.round(n), locale) : f.toLowerCase() === 'ordtext' ? ordinalText(Math.round(n), locale) : dollarText(n, locale);
        out = words ?? NOT_REPRESENTABLE;
        break;
      }
      case 'ordinal': if (whole) out = locale.startsWith('es') ? `${n}.º` : `${n}${['th', 'st', 'nd', 'rd'][n % 10 < 4 && Math.floor(n / 10) % 10 !== 1 ? n % 10 : 0]}`; break;
      default: break;
    }
  }
  return out;
}

// ------------------------------------------------------------------------------------------------ evaluation

interface Parsed {
  name: string;
  args: string[];
  /** Everything from the first switch on. */
  switches: string;
  picture: string | null;
}

export function parseInstruction(instr: string): Parsed {
  const tokens = [...instr.matchAll(/\\[*#@]\s*(?:"(?:[^"\\]|\\.)*"|[^\s"]+)|\\[A-Za-z!]|"((?:[^"\\]|\\.)*)"|<>|<=|>=|[<>=]|[^\s"<>=\\]+/g)];
  const name = (tokens[0]?.[0] ?? '').toUpperCase();
  const args: string[] = [];
  const switches: string[] = [];
  let picture: string | null = null;
  for (const m of tokens.slice(1)) {
    const t = m[0];
    if (t.startsWith('\\')) {
      const p = /^\\@\s*"?([^"]*)"?$/.exec(t);
      if (p) picture = p[1]!;
      else switches.push(t);
    } else args.push(m[1] !== undefined ? m[1].replace(/\\(["\\])/g, '$1') : t);
  }
  return { name, args, switches: switches.join(' '), picture };
}

function compare(a: string, op: string, b: string): boolean {
  const n = (s: string) => (s.trim() === '' ? NaN : Number(s.replace(',', '.')));
  const [x, y] = [n(a), n(b)];
  const numeric = Number.isFinite(x) && Number.isFinite(y);
  if (op === '=' || op === '<>') {
    const wild = /[*?]/.test(b) ? new RegExp(`^${b.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'i') : null;
    const same = numeric ? x === y : wild ? wild.test(a) : a.localeCompare(b, undefined, { sensitivity: 'accent' }) === 0;
    return op === '=' ? same : !same;
  }
  const d = numeric ? x - y : a.localeCompare(b);
  return op === '<' ? d < 0 : op === '>' ? d > 0 : op === '<=' ? d <= 0 : d >= 0;
}

const PROPERTY: Record<string, (v: FieldValues) => string | number | Date | null | undefined> = {
  title: (v) => v.title,
  subject: (v) => v.subject,
  author: (v) => v.author,
  keywords: (v) => v.keywords,
  comments: (v) => v.comments,
  category: (v) => v.category,
  company: (v) => v.company,
  pages: (v) => v.pages,
  words: (v) => v.words,
  characters: (v) => v.characters,
  createtime: (v) => v.created,
  lastsavedtime: (v) => v.saved,
};

/** The text a field shows, or null when it cannot be worked out here (it keeps what it had). */
export function evaluateField(instr: string, values: FieldValues): string | null {
  const formula = /^\s*=/.test(instr);
  // the fields inside are worked out first; the one that cannot keeps its result
  const flat = splitInstr(instr)
    .map((p) => (typeof p === 'string' ? p : ((v) => (formula ? v : quoted(v)))(evaluateField(p.instr, values) ?? p.result)))
    .join('');
  if (formula) {
    const cut = flat.search(/\\[*#]/);
    const body = flat.slice(flat.indexOf('=') + 1, cut < 0 ? undefined : cut);
    const n = fieldFormula(body, (name) => {
      const text = values.bookmarkText?.(name);
      const value = text === null || text === undefined ? NaN : Number(text.replace(/[^0-9.\-]/g, ''));
      return Number.isFinite(value) && /\d/.test(text!) ? value : null;
    });
    return n === null ? null : applyFieldFormat(String(n), cut < 0 ? '' : flat.slice(cut), values.locale ?? 'es');
  }
  const { name, args, switches, picture } = parseInstruction(flat);
  const locale = values.locale ?? 'es';
  const date = (d: Date | null | undefined, or: string): string | null => (d ? formatDate(d, picture ?? or, locale) : null);
  const text = (): string | null => {
    switch (name) {
      case 'DATE': return date(values.now ?? new Date(), 'dd/MM/yyyy');
      case 'TIME': return date(values.now ?? new Date(), 'HH:mm');
      case 'CREATEDATE': return date(values.created, 'dd/MM/yyyy HH:mm');
      case 'SAVEDATE':
      case 'PRINTDATE': return date(values.saved, 'dd/MM/yyyy HH:mm');
      case 'TITLE': return values.title ?? '';
      case 'SUBJECT': return values.subject ?? '';
      case 'AUTHOR': return values.author ?? '';
      case 'KEYWORDS': return values.keywords ?? '';
      case 'COMMENTS': return values.comments ?? '';
      case 'FILENAME': return values.fileName ?? null;
      case 'USERNAME':
      case 'LASTSAVEDBY': return values.lastSavedBy ?? values.userName ?? null;
      case 'USERINITIALS': return values.userName === undefined ? null : values.userName.split(/\s+/).map((w) => w.charAt(0)).join('').toUpperCase();
      case 'DOCVARIABLE': return Object.entries(values.variables ?? {}).find(([k]) => k.toLowerCase() === (args[0] ?? '').toLowerCase())?.[1] ?? 'Error: no se encuentra la variable del documento.';
      case 'TEMPLATE': return values.template ?? null;
      case 'REVNUM': return values.revision === undefined ? null : String(values.revision);
      case 'EDITTIME': return values.editMinutes === undefined ? null : String(values.editMinutes);
      case 'SECTION': return values.section === undefined ? null : String(values.section);
      case 'SECTIONPAGES': return values.sectionPages === undefined ? null : String(values.sectionPages);
      case 'SYMBOL': {
        const code = Number(args[0]);
        return Number.isInteger(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : (args[0] ?? '');
      }
      // the name of the macro comes first; what is left is the text of the button
      case 'MACROBUTTON': return args.slice(1).join(' ');
      case 'SET': return args.slice(1).join(' ');
      case 'COMPARE': {
        const [a, op, b] = args;
        return a === undefined || b === undefined || !op || !/^(=|<>|<|>|<=|>=)$/.test(op) ? null : compare(a, op, b) ? '1' : '0';
      }
      case 'PAGE': return values.page === undefined ? null : String(values.page);
      case 'NUMPAGES': return values.pages === undefined ? null : String(values.pages);
      case 'NUMWORDS': return values.words === undefined ? null : String(values.words);
      case 'NUMCHARS': return values.characters === undefined ? null : String(values.characters);
      case 'DOCPROPERTY': {
        const key = args[0] ?? '';
        const own = Object.entries(values.custom ?? {}).find(([k]) => k.toLowerCase() === key.toLowerCase());
        const v = own ? own[1] : PROPERTY[key.toLowerCase()]?.(values);
        if (v instanceof Date) return formatDate(v, picture ?? 'dd/MM/yyyy', locale);
        return v === undefined || v === null ? 'Error: nombre de propiedad de documento desconocido.' : String(v);
      }
      case 'STYLEREF': return values.styleText?.(args[0] ?? '') ?? 'Error: no hay texto con ese estilo en el documento.';
      case 'QUOTE': return args.join(' ');
      case 'IF': {
        const [a, op, b, yes, no] = args;
        if (a === undefined || b === undefined || !op || !/^(=|<>|<|>|<=|>=)$/.test(op)) return null;
        return compare(a, op, b) ? (yes ?? '') : (no ?? '');
      }
      case 'REF': return values.bookmarkText?.(args[0] ?? '') ?? null;
      default: return null;
    }
  };
  const out = text();
  return out === null ? null : applyFieldFormat(out, switches, locale);
}

const quoted = (s: string): string => `"${s.replace(/(["\\])/g, '\\$1')}"`;

/** The fields «Insertar campo» offers, by category, with what each one takes. */
export interface FieldInfo {
  name: string;
  category: string;
  description: string;
  /** What it needs: a date format, a property, a style, a bookmark, a sequence name or free text. */
  takes?: 'date' | 'property' | 'style' | 'bookmark' | 'sequence' | 'text' | 'if' | 'formula' | 'compare' | 'variable';
  /** Whether «\*» formats make sense: letters or numbers. */
  format?: 'text' | 'number';
}

export const FIELD_CATALOG: FieldInfo[] = [
  { name: 'DATE', category: 'Fecha y hora', description: 'La fecha de hoy.', takes: 'date' },
  { name: 'TIME', category: 'Fecha y hora', description: 'La hora actual.', takes: 'date' },
  { name: 'CREATEDATE', category: 'Fecha y hora', description: 'Cuándo se creó el documento.', takes: 'date' },
  { name: 'SAVEDATE', category: 'Fecha y hora', description: 'Cuándo se guardó por última vez.', takes: 'date' },
  { name: 'PAGE', category: 'Numeración', description: 'El número de la página.', format: 'number' },
  { name: 'NUMPAGES', category: 'Numeración', description: 'Cuántas páginas tiene el documento.', format: 'number' },
  { name: 'SEQ', category: 'Numeración', description: 'Un número correlativo (figuras, tablas…).', takes: 'sequence', format: 'number' },
  { name: 'SECTION', category: 'Numeración', description: 'El número de la sección.', format: 'number' },
  { name: 'TITLE', category: 'Información del documento', description: 'El título del documento.', format: 'text' },
  { name: 'SUBJECT', category: 'Información del documento', description: 'El asunto.', format: 'text' },
  { name: 'AUTHOR', category: 'Información del documento', description: 'Quién es el autor.', format: 'text' },
  { name: 'KEYWORDS', category: 'Información del documento', description: 'Las palabras clave.', format: 'text' },
  { name: 'FILENAME', category: 'Información del documento', description: 'El nombre del archivo.', format: 'text' },
  { name: 'DOCPROPERTY', category: 'Información del documento', description: 'Una propiedad del documento.', takes: 'property', format: 'text' },
  { name: 'NUMWORDS', category: 'Información del documento', description: 'Cuántas palabras tiene.', format: 'number' },
  { name: 'NUMCHARS', category: 'Información del documento', description: 'Cuántos caracteres tiene.', format: 'number' },
  { name: 'STYLEREF', category: 'Vínculos y referencias', description: 'El texto del párrafo más cercano con un estilo.', takes: 'style', format: 'text' },
  { name: 'REF', category: 'Vínculos y referencias', description: 'El texto de un marcador.', takes: 'bookmark', format: 'text' },
  { name: 'PAGEREF', category: 'Vínculos y referencias', description: 'La página de un marcador.', takes: 'bookmark', format: 'number' },
  { name: 'IF', category: 'Ecuaciones y condiciones', description: 'Un texto u otro según una comparación.', takes: 'if' },
  { name: '=', category: 'Ecuaciones y condiciones', description: 'El resultado de una fórmula.', takes: 'formula' },
  { name: 'QUOTE', category: 'Ecuaciones y condiciones', description: 'Un texto literal.', takes: 'text', format: 'text' },
  { name: 'COMPARE', category: 'Ecuaciones y condiciones', description: '1 si la comparación se cumple y 0 si no.', takes: 'compare' },
  { name: 'DOCVARIABLE', category: 'Información del documento', description: 'Una variable del documento.', takes: 'variable', format: 'text' },
  { name: 'SYMBOL', category: 'Ecuaciones y condiciones', description: 'Un carácter por su número.', takes: 'text' },
  { name: 'MERGEFIELD', category: 'Correspondencia', description: 'Una columna del origen de datos.', takes: 'text', format: 'text' },
];

export const DATE_PICTURES = ['dd/MM/yyyy', 'd/MM/yyyy', "d 'de' MMMM 'de' yyyy", "dddd, d 'de' MMMM 'de' yyyy", "MMMM 'de' yyyy", 'd-MMM-yy', 'yyyy-MM-dd', 'dd.MM.yy', 'dd/MM/yyyy HH:mm', 'HH:mm', 'HH:mm:ss', 'h:mm am/pm'];
