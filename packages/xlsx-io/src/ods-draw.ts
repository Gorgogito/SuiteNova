// Pictures and charts of an OpenDocument spreadsheet: the frames (`draw:frame`) of a sheet.
import { colOffsetPx, rowOffsetPx, type ChartDef, type ChartType, type Sheet, type Workbook } from '@suitenova/calc-engine';
import { XMLParser } from 'fast-xml-parser';
import type JSZip from 'jszip';

export type ONode = Record<string, unknown>;
const ordered = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_', preserveOrder: true, parseTagValue: false, parseAttributeValue: false, trimValues: false });
const tagOf = (n: ONode): string => Object.keys(n).find((k) => k !== ':@' && k !== '#text') ?? '';
const kids = (n: ONode): ONode[] => (n[tagOf(n)] as ONode[]) ?? [];
const at = (n: ONode, name: string): string | undefined => (n[':@'] as Record<string, string> | undefined)?.['@_' + name];
const deep = (nodes: ONode[], tag: string, out: ONode[] = []): ONode[] => {
  for (const n of nodes) {
    if (tagOf(n) === tag) out.push(n);
    deep(kids(n), tag, out);
  }
  return out;
};
const textOf = (n: ONode): string => kids(n).map((c) => (c['#text'] !== undefined ? String(c['#text']) : textOf(c))).join('');

/** A length of OpenDocument (`2.5cm`, `1in`, `10pt`) in pixels at 96 dpi. */
export function odsPx(v: string | undefined): number | undefined {
  const m = /^(-?[\d.]+)(cm|mm|in|pt|px)?$/.exec(v ?? '');
  if (!m) return undefined;
  const n = Number(m[1]);
  const k = { cm: 96 / 2.54, mm: 96 / 25.4, in: 96, pt: 96 / 72, px: 1 }[(m[2] ?? 'px') as 'cm'];
  return n * k;
}

/** `Hoja1.$B$2:.$B$5` or `$'Mi hoja'.A1:.A4` → `Hoja1!$B$2:$B$5`. */
export function odsRange(text: string | undefined): string | undefined {
  const first = (text ?? '').match(/(?:'[^']*'|\S)+/)?.[0];
  const m = first ? /^\$?(?:'([^']+)'|([^.:']+))\.(\$?[A-Za-z]+\$?\d+)(?::\$?(?:'[^']+'|[^.:']+)?\.?(\$?[A-Za-z]+\$?\d+))?$/.exec(first) : null;
  if (!m) return undefined;
  const sheet = m[1] ?? m[2]!;
  const name = /^[A-Za-z_]\w*$/.test(sheet) ? sheet : `'${sheet}'`;
  return `${name}!${m[3]}${m[4] ? ':' + m[4] : ''}`;
}

const CLASSES: Record<string, ChartType> = { 'chart:bar': 'column', 'chart:line': 'line', 'chart:area': 'area', 'chart:circle': 'pie', 'chart:ring': 'doughnut', 'chart:scatter': 'scatter', 'chart:radar': 'radar', 'chart:filled-radar': 'radar' };

/** The chart of an `Object N/content.xml`; null when its kind is not one Nova draws. */
export function parseOdsChart(xml: string): Omit<ChartDef, 'id' | 'x' | 'y' | 'width' | 'height'> | null {
  const doc = ordered.parse(xml) as ONode[];
  const chart = deep(doc, 'chart:chart')[0];
  if (!chart) return null;
  let type = CLASSES[at(chart, 'chart:class') ?? ''];
  if (!type) return null;
  // the properties of the plot area decide horizontal and stacked bars
  const styles = new Map<string, Record<string, string>>();
  for (const s of deep(doc, 'style:style')) {
    const props = deep(kids(s), 'style:chart-properties')[0];
    if (props) styles.set(at(s, 'style:name') ?? '', (props[':@'] as Record<string, string>) ?? {});
  }
  const plot = deep(kids(chart), 'chart:plot-area')[0];
  const pp = styles.get(at(plot ?? {}, 'chart:style-name') ?? '') ?? {};
  if (type === 'column' && pp['@_chart:vertical'] === 'true') type = 'bar';
  const titleNode = deep(kids(chart), 'chart:title')[0];
  const title = titleNode ? deep(kids(titleNode), 'text:p').map(textOf).join(' ').trim() : '';
  const cats = odsRange(at(deep(kids(plot ?? {}), 'chart:categories')[0] ?? {}, 'table:cell-range-address'));
  const series = deep(kids(plot ?? {}), 'chart:series').map((s) => {
    const values = odsRange(at(s, 'chart:values-cell-range-address'));
    const dom = odsRange(at(kids(s).find((k) => tagOf(k) === 'chart:domain') ?? {}, 'table:cell-range-address'));
    const nameRef = odsRange(at(s, 'chart:label-cell-address'));
    return values ? { values, ...(type === 'scatter' ? { categories: dom ?? cats } : cats ? { categories: cats } : {}), ...(nameRef ? { nameRef } : {}) } : null;
  });
  const ok = series.filter((s): s is NonNullable<typeof s> => s !== null);
  if (!ok.length) return null;
  return {
    type,
    legend: deep(kids(chart), 'chart:legend').length > 0,
    ...(title ? { title } : {}),
    ...(pp['@_chart:stacked'] === 'true' || pp['@_chart:percentage'] === 'true' ? { stacked: true } : {}),
    ...(pp['@_chart:percentage'] === 'true' ? { percent: true } : {}),
    series: ok,
  } as never;
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };

export interface OdsFrame {
  node: ONode;
  /** The cell that holds it, when it is anchored to one. */
  row?: number;
  col?: number;
}

/** Puts the pictures and charts of the frames in the sheet. Returns how many could not be imported. */
export async function loadOdsFrames(wb: Workbook, sheet: Sheet, frames: OdsFrame[], zip: JSZip, warnings: string[]): Promise<void> {
  let n = 0;
  let lostCharts = 0;
  let lostPictures = 0;
  for (const fr of frames) {
    const w = odsPx(at(fr.node, 'svg:width'));
    const h = odsPx(at(fr.node, 'svg:height'));
    if (!w || !h) continue;
    const ox = fr.col !== undefined ? colOffsetPx(sheet, fr.col) : 0;
    const oy = fr.row !== undefined ? rowOffsetPx(sheet, fr.row) : 0;
    const x = Math.round(ox + (odsPx(at(fr.node, 'svg:x')) ?? 0));
    const y = Math.round(oy + (odsPx(at(fr.node, 'svg:y')) ?? 0));
    const rect = { x, y, width: Math.round(w), height: Math.round(h) };
    const img = deep(kids(fr.node), 'draw:image')[0];
    const obj = deep(kids(fr.node), 'draw:object')[0];
    const name = at(fr.node, 'draw:name');
    if (img) {
      const href = (at(img, 'xlink:href') ?? '').replace(/^\.\//, '');
      const file = href ? zip.file(href) : null;
      const mime = MIME[href.split('.').pop()?.toLowerCase() ?? ''];
      if (!file || !mime) {
        lostPictures++;
        continue;
      }
      sheet.images.push({ id: `img-ods-${sheet.id}-${++n}`, media: wb.addMedia(mime, await file.async('uint8array')), ...(name ? { name } : {}), ...rect });
    } else if (obj) {
      const href = (at(obj, 'xlink:href') ?? '').replace(/^\.\//, '');
      const file = href ? zip.file(`${href}/content.xml`) : null;
      const def = file ? parseOdsChart(await file.async('string')) : null;
      if (!def) {
        lostCharts++;
        continue;
      }
      sheet.charts.push({ ...def, id: `chart-ods-${sheet.id}-${++n}`, ...rect } as ChartDef);
    }
  }
  if (lostCharts) warnings.push(`La hoja "${sheet.name}" tiene ${lostCharts} gráfico(s) u objeto(s) de OpenDocument que no se pudieron importar.`);
  if (lostPictures) warnings.push(`La hoja "${sheet.name}" tiene ${lostPictures} imagen(es) de OpenDocument en un formato que no se puede importar.`);
}
