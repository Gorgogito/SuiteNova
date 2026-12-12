import { CalcError, cellKey, isDateFormat, type Border, type Scalar, type Sheet, type Style, type Workbook } from '@suitenova/calc-engine';
import JSZip from 'jszip';
import { escapeXml } from './xml';

const keyRow = (k: number): number => Math.floor(k / 16384);
const keyCol = (k: number): number => k % 16384;

const NS =
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:number="urn:oasis:names:tc:opendocument:xmlns:datastyle:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" xmlns:calcext="urn:org:documentfoundation:names:experimental:calc:xmlns:calcext:1.0"';

/** A formula of the engine as a formula of OpenDocument: references in brackets, `;` between arguments. */
export function toOdsFormula(text: string): string {
  const body = text.replace(/^=/, '');
  let out = '';
  let i = 0;
  const ref = /^((?:'(?:[^']|'')+'|[A-Za-z_][\w.]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?(?![\w(])/;
  while (i < body.length) {
    const ch = body[i]!;
    if (ch === '"') {
      let j = i + 1;
      while (j < body.length && !(body[j] === '"' && body[j + 1] !== '"')) j += body[j] === '"' ? 2 : 1;
      out += body.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const prev = i > 0 ? body[i - 1]! : '';
    if (!/[\w.$]/.test(prev) && /[A-Za-z_'$]/.test(ch)) {
      const m = ref.exec(body.slice(i));
      if (m) {
        const sheet = m[1] ? m[1].slice(0, -1) : '';
        const sh = sheet ? `$${sheet.startsWith("'") ? sheet : sheet}` : '';
        out += `[${sh}.${m[2]}${m[3] ? `:.${m[3]}` : ''}]`;
        i += m[0].length;
        continue;
      }
    }
    out += ch === ',' ? ';' : ch;
    i++;
  }
  return 'of:=' + out;
}

const isoOf = (serial: number, withTime: boolean): string => {
  const d = new Date(Math.round((serial - 25569) * 86_400_000));
  const s = d.toISOString();
  return withTime ? s.slice(0, 19) : s.slice(0, 10);
};
const durationOf = (frac: number): string => {
  const total = Math.round(frac * 86_400);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `PT${String(h).padStart(2, '0')}H${String(m).padStart(2, '0')}M${String(s).padStart(2, '0')}S`;
};

/** An Excel number format as a data style of OpenDocument; null when it is General or cannot be told. */
function dataStyle(name: string, code: string): { xml: string; kind: 'number' | 'percent' | 'date' | 'time' } | null {
  const sec = (code.split(';')[0] ?? '').trim();
  if (!sec || sec === 'General') return null;
  type Tk = { t: 'lit'; v: string } | { t: 'd'; v: string } | { t: 'dec' } | { t: 'grp' } | { t: 'pct' } | { t: 'dt'; v: string };
  const tk: Tk[] = [];
  for (let i = 0; i < sec.length; ) {
    const ch = sec[i]!;
    if (ch === '"') {
      const j = sec.indexOf('"', i + 1);
      tk.push({ t: 'lit', v: sec.slice(i + 1, j < 0 ? sec.length : j) });
      i = j < 0 ? sec.length : j + 1;
    } else if (ch === '\\' || ch === '_' || ch === '*') {
      if (ch === '\\' && sec[i + 1]) tk.push({ t: 'lit', v: sec[i + 1]! });
      i += 2;
    } else if (ch === '[') {
      const j = sec.indexOf(']', i);
      const inner = sec.slice(i + 1, j < 0 ? sec.length : j);
      const cur = /^\$([^-\]]*)/.exec(inner);
      if (cur?.[1]) tk.push({ t: 'lit', v: cur[1] });
      i = j < 0 ? sec.length : j + 1;
    } else if (/[0#?]/.test(ch)) {
      tk.push({ t: 'd', v: ch });
      i++;
    } else if (ch === '.') {
      tk.push({ t: 'dec' });
      i++;
    } else if (ch === ',') {
      tk.push({ t: 'grp' });
      i++;
    } else if (ch === '%') {
      tk.push({ t: 'pct' });
      i++;
    } else if (/[ymdhsYMDHS]/.test(ch)) {
      let j = i;
      while (j < sec.length && sec[j]!.toLowerCase() === ch.toLowerCase()) j++;
      tk.push({ t: 'dt', v: sec.slice(i, j).toLowerCase() });
      i = j;
    } else if (/^AM\/PM/i.test(sec.slice(i))) {
      tk.push({ t: 'dt', v: 'ampm' });
      i += 5;
    } else {
      tk.push({ t: 'lit', v: ch });
      i++;
    }
  }
  const text = (v: string) => `<number:text>${escapeXml(v)}</number:text>`;
  if (tk.some((t) => t.t === 'dt')) {
    const hasDate = tk.some((t) => t.t === 'dt' && /^[ydm]/.test(t.v) && !(t.v[0] === 'm' && false));
    const hasTime = tk.some((t) => t.t === 'dt' && (t.v[0] === 'h' || t.v[0] === 's' || t.v === 'ampm'));
    const parts: string[] = [];
    tk.forEach((t, idx) => {
      if (t.t === 'lit') parts.push(text(t.v));
      else if (t.t === 'dt') {
        const v = t.v;
        const long = v.length >= 2;
        if (v[0] === 'y') parts.push(`<number:year${v.length >= 4 ? ' number:style="long"' : ''}/>`);
        else if (v[0] === 'd') parts.push(v.length >= 4 ? `<number:day-of-week${' number:style="long"'}/>` : v.length === 3 ? '<number:day-of-week/>' : `<number:day${long ? ' number:style="long"' : ''}/>`);
        else if (v[0] === 'h') parts.push(`<number:hours${long ? ' number:style="long"' : ''}/>`);
        else if (v[0] === 's') parts.push(`<number:seconds${long ? ' number:style="long"' : ''}/>`);
        else if (v === 'ampm') parts.push('<number:am-pm/>');
        else if (v[0] === 'm') {
          // minutes right after hours or before seconds; otherwise the month
          const before = tk.slice(0, idx).reverse().find((x) => x.t === 'dt');
          const after = tk.slice(idx + 1).find((x) => x.t === 'dt');
          const minutes = (before?.t === 'dt' && before.v[0] === 'h') || (after?.t === 'dt' && after.v[0] === 's');
          if (minutes) parts.push(`<number:minutes${long ? ' number:style="long"' : ''}/>`);
          else parts.push(`<number:month${v.length >= 3 ? ' number:textual="true"' : ''}${v.length === 2 || v.length === 4 ? ' number:style="long"' : ''}/>`);
        }
      }
    });
    const kind = hasTime && !hasDate ? 'time' : 'date';
    return { xml: `<number:${kind}-style style:name="${name}">${parts.join('')}</number:${kind}-style>`, kind };
  }
  const pct = tk.some((t) => t.t === 'pct');
  const decIdx = tk.findIndex((t) => t.t === 'dec');
  let decimals = 0;
  if (decIdx >= 0) for (let i = decIdx + 1; i < tk.length && tk[i]!.t === 'd'; i++) decimals++;
  const grouping = tk.some((t) => t.t === 'grp');
  const firstDigit = tk.findIndex((t) => t.t === 'd');
  if (firstDigit < 0) return null;
  const intDigits = tk.slice(0, decIdx < 0 ? tk.length : decIdx).filter((t) => t.t === 'd' && t.v === '0').length;
  let lastDigit = firstDigit;
  tk.forEach((t, i) => t.t === 'd' && (lastDigit = i));
  const pre = tk.slice(0, firstDigit).filter((t) => t.t === 'lit').map((t) => text((t as { v: string }).v));
  const post = tk.slice(lastDigit + 1).map((t) => (t.t === 'lit' ? text(t.v) : t.t === 'pct' ? text('%') : ''));
  const num = `<number:number number:decimal-places="${decimals}" number:min-integer-digits="${Math.max(1, intDigits)}"${grouping ? ' number:grouping="true"' : ''}/>`;
  const tag = pct ? 'percentage-style' : 'number-style';
  const body = pre.join('') + num + post.filter((x) => x && !(pct && x === text('%'))).join('') + (pct ? text('%') : '');
  return { xml: `<number:${tag} style:name="${name}">${body}</number:${tag}>`, kind: pct ? 'percent' : 'number' };
}

const borderCss = (b: Border | undefined): string => {
  if (!b) return 'none';
  const w = { thin: '0.75pt', hair: '0.25pt', dotted: '0.75pt', dashed: '0.75pt', medium: '1.5pt', thick: '2.25pt', double: '2.25pt' }[b.style];
  const kind = b.style === 'double' ? 'double' : b.style === 'dashed' ? 'dashed' : b.style === 'dotted' ? 'dotted' : 'solid';
  return `${w} ${kind} ${b.color ?? '#000000'}`;
};

const px = (v: number): string => `${((v * 25.4) / 96 / 10).toFixed(3)}cm`;

/** Saves the book as an OpenDocument spreadsheet (.ods): values, formulas, dates, formats, fonts, colours, borders, alignment, merged cells, widths and heights, hidden rows and columns. */
export async function writeOds(wb: Workbook): Promise<Uint8Array> {
  const cellStyles: string[] = [];
  const styleName = new Map<number, string>();
  const dataStyles: string[] = [];
  const dataByCode = new Map<string, { name: string; kind: string } | null>();
  const dataFor = (code: string | undefined) => {
    if (!code || code === 'General') return null;
    if (!dataByCode.has(code)) {
      const ds = dataStyle(`N${dataByCode.size + 1}`, code);
      dataByCode.set(code, ds ? { name: `N${dataByCode.size + 1}`, kind: ds.kind } : null);
      if (ds) dataStyles.push(ds.xml);
    }
    return dataByCode.get(code)!;
  };
  const nameOfStyle = (id: number): string | undefined => {
    if (id === 0) return undefined;
    const hit = styleName.get(id);
    if (hit) return hit;
    const s: Style = wb.styles.get(id);
    const name = `ce${styleName.size + 1}`;
    const ds = dataFor(s.numFmt);
    const cell: string[] = [];
    if (s.bg) cell.push(`fo:background-color="${s.bg}"`);
    for (const [side, b] of [['top', s.top], ['right', s.right], ['bottom', s.bottom], ['left', s.left]] as const) if (b) cell.push(`fo:border-${side}="${borderCss(b)}"`);
    if (s.vAlign) cell.push(`style:vertical-align="${s.vAlign === 'middle' ? 'middle' : s.vAlign}"`);
    if (s.wrap) cell.push('fo:wrap-option="wrap"');
    const para: string[] = [];
    if (s.hAlign && s.hAlign !== 'general') para.push(`fo:text-align="${s.hAlign === 'right' ? 'end' : s.hAlign === 'left' ? 'start' : s.hAlign}"`);
    if (s.indent) para.push(`fo:margin-left="${(s.indent * 10).toFixed(0)}pt"`);
    const text: string[] = [];
    if (s.bold) text.push('fo:font-weight="bold"');
    if (s.italic) text.push('fo:font-style="italic"');
    if (s.underline) text.push('style:text-underline-style="solid" style:text-underline-width="auto" style:text-underline-color="font-color"');
    if (s.strike) text.push('style:text-line-through-style="solid"');
    if (s.color) text.push(`fo:color="${s.color}"`);
    if (s.fontSize) text.push(`fo:font-size="${s.fontSize}pt"`);
    if (s.fontName) text.push(`style:font-name="${escapeXml(s.fontName)}" fo:font-family="${escapeXml(s.fontName)}"`);
    cellStyles.push(
      `<style:style style:name="${name}" style:family="table-cell" style:parent-style-name="Default"${ds ? ` style:data-style-name="${ds.name}"` : ''}>` +
        (cell.length ? `<style:table-cell-properties ${cell.join(' ')}/>` : '') +
        (para.length ? `<style:paragraph-properties ${para.join(' ')}/>` : '') +
        (text.length ? `<style:text-properties ${text.join(' ')}/>` : '') +
        '</style:style>',
    );
    styleName.set(id, name);
    return name;
  };
  const sizeStyles: string[] = [];
  const colStyle = new Map<string, string>();
  const rowStyle = new Map<number, string>();
  const colStyleFor = (w: number | undefined): string => {
    const key = String(w ?? 'd');
    let n = colStyle.get(key);
    if (!n) {
      n = `co${colStyle.size + 1}`;
      colStyle.set(key, n);
      sizeStyles.push(`<style:style style:name="${n}" style:family="table-column"><style:table-column-properties ${w ? `style:column-width="${px(w)}"` : ''} fo:break-before="auto"/></style:style>`);
    }
    return n;
  };
  const rowStyleFor = (h: number | undefined): string | undefined => {
    if (!h) return undefined;
    let n = rowStyle.get(h);
    if (!n) {
      n = `ro${rowStyle.size + 1}`;
      rowStyle.set(h, n);
      sizeStyles.push(`<style:style style:name="${n}" style:family="table-row"><style:table-row-properties style:row-height="${px(h)}" style:use-optimal-row-height="false"/></style:style>`);
    }
    return n;
  };

  const tables = wb.sheets.map((sh) => tableXml(sh));
  function tableXml(sheet: Sheet): string {
    const byRow = new Map<number, Map<number, number>>();
    let maxCol = 0;
    for (const k of sheet.cells.keys()) {
      const r = keyRow(k);
      if (!byRow.has(r)) byRow.set(r, new Map());
      byRow.get(r)!.set(keyCol(k), k);
      maxCol = Math.max(maxCol, keyCol(k));
    }
    for (const m of sheet.merges) maxCol = Math.max(maxCol, m.c2);
    for (const c of sheet.colWidths.keys()) maxCol = Math.max(maxCol, c);
    const merges = new Map<number, { cs: number; rs: number }>();
    const covered = new Set<number>();
    for (const m of sheet.merges) {
      merges.set(cellKey(m.r1, m.c1), { cs: m.c2 - m.c1 + 1, rs: m.r2 - m.r1 + 1 });
      for (let r = m.r1; r <= m.r2; r++) for (let c = m.c1; c <= m.c2; c++) if (r !== m.r1 || c !== m.c1) covered.add(cellKey(r, c));
    }
    const layoutRows = new Set<number>([...byRow.keys(), ...sheet.rowHeights.keys(), ...sheet.hiddenRows, ...sheet.merges.flatMap((m) => Array.from({ length: m.r2 - m.r1 + 1 }, (_x, i) => m.r1 + i))]);
    const lastRow = layoutRows.size ? Math.max(...layoutRows) : -1;
    let cols = '';
    for (let c = 0; c <= maxCol; c++) cols += `<table:table-column table:style-name="${colStyleFor(sheet.colWidths.get(c))}"${sheet.hiddenCols.has(c) ? ' table:visibility="collapse"' : ''}/>`;
    let rowsXml = '';
    let empty = 0;
    const flushEmpty = () => {
      if (empty) rowsXml += `<table:table-row table:number-rows-repeated="${empty}"><table:table-cell table:number-columns-repeated="${maxCol + 1}"/></table:table-row>`;
      empty = 0;
    };
    for (let r = 0; r <= lastRow; r++) {
      if (!layoutRows.has(r)) {
        empty++;
        continue;
      }
      flushEmpty();
      const cells = byRow.get(r);
      let xml = '';
      let skipped = 0;
      const flushCells = () => {
        if (skipped) xml += `<table:table-cell${skipped > 1 ? ` table:number-columns-repeated="${skipped}"` : ''}/>`;
        skipped = 0;
      };
      for (let c = 0; c <= maxCol; c++) {
        const key = cellKey(r, c);
        if (covered.has(key)) {
          flushCells();
          xml += '<table:covered-table-cell/>';
          continue;
        }
        const k = cells?.get(c);
        const data = k === undefined ? undefined : sheet.cells.get(k);
        const span = merges.get(key);
        if (!data && !span) {
          skipped++;
          continue;
        }
        flushCells();
        xml += cellXml(data, span);
      }
      // trailing empty cells need no element
      rowsXml += `<table:table-row${rowStyleFor(sheet.rowHeights.get(r)) ? ` table:style-name="${rowStyleFor(sheet.rowHeights.get(r))}"` : ''}${sheet.hiddenRows.has(r) ? ' table:visibility="collapse"' : ''}>${xml || '<table:table-cell/>'}</table:table-row>`;
    }
    return `<table:table table:name="${escapeXml(sheet.name)}"${sheet.state === 'hidden' || sheet.state === 'veryHidden' ? ' table:display="false"' : ''}>${cols}${rowsXml}</table:table>`;
  }
  function cellXml(data: { value: Scalar; formula?: { text: string }; style: number } | undefined, span: { cs: number; rs: number } | undefined): string {
    const sn = data ? nameOfStyle(data.style) : undefined;
    const s: Style = data ? wb.styles.get(data.style) : {};
    const attrs: string[] = [];
    if (sn) attrs.push(`table:style-name="${sn}"`);
    if (span) attrs.push(`table:number-columns-spanned="${span.cs}" table:number-rows-spanned="${span.rs}"`);
    if (data?.formula) attrs.push(`table:formula="${escapeXml(toOdsFormula(data.formula.text))}"`);
    const v = data?.value ?? null;
    const ds = dataFor(s.numFmt);
    let body = '';
    if (v instanceof CalcError) {
      attrs.push('office:value-type="string" office:string-value="" calcext:value-type="error"');
      body = `<text:p>${escapeXml(v.code)}</text:p>`;
    } else if (typeof v === 'number') {
      if (ds?.kind === 'date' && isDateFormat(s.numFmt)) attrs.push(`office:value-type="date" office:date-value="${isoOf(v, v % 1 !== 0)}"`);
      else if (ds?.kind === 'time') attrs.push(`office:value-type="time" office:time-value="${durationOf(v)}"`);
      else if (ds?.kind === 'percent') attrs.push(`office:value-type="percentage" office:value="${v}"`);
      else attrs.push(`office:value-type="float" office:value="${v}"`);
    } else if (typeof v === 'boolean') attrs.push(`office:value-type="boolean" office:boolean-value="${v}"`);
    else if (typeof v === 'string' && v !== '') {
      attrs.push('office:value-type="string"');
      body = v.split('\n').map((l) => `<text:p>${escapeXml(l)}</text:p>`).join('');
    }
    return `<table:table-cell ${attrs.join(' ')}>${body}</table:table-cell>`.replace(' >', '>');
  }

  const content =
    `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-content ${NS} office:version="1.2"><office:automatic-styles>` +
    dataStyles.join('') +
    sizeStyles.join('') +
    cellStyles.join('') +
    `</office:automatic-styles><office:body><office:spreadsheet>${tables.join('')}</office:spreadsheet></office:body></office:document-content>`;
  const styles = `<?xml version="1.0" encoding="UTF-8"?>\n<office:document-styles ${NS} office:version="1.2"><office:styles><style:default-style style:family="table-cell"><style:text-properties style:font-name="${escapeXml(wb.defaultFont.name)}" fo:font-size="${wb.defaultFont.size}pt"/></style:default-style><style:style style:name="Default" style:family="table-cell"/></office:styles></office:document-styles>`;
  const manifest = `<?xml version="1.0" encoding="UTF-8"?>\n<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
  const zip = new JSZip();
  // the type goes first and is not compressed, so programs can tell the file without opening it
  zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', { compression: 'STORE' });
  zip.file('META-INF/manifest.xml', manifest);
  zip.file('content.xml', content);
  zip.file('styles.xml', styles);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE', mimeType: 'application/vnd.oasis.opendocument.spreadsheet' });
}
