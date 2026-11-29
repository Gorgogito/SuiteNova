import { PAPERS } from './print';
import { UNITS } from './units';
import type { DataGraphic, DataLink, PageTheme, PrintSetup, QuickStyle, CommentMessage, CommentThread, ContainerProps, DataField, Group, Guide, Lane, Layer, ShapeImage, ShapeLink } from './model';
import { defaultFont, defaultStyle, newId, type Outline, type Arrow, type Connector, type Dash, type Diagram, type End, type Font, type Page, type Routing, type Shape, type Style, type TextSpan } from './model';
import { normalizeSpans } from './richtext';
import { hasStencil } from './stencils';

export function serializeDiagram(d: Diagram): string {
  return JSON.stringify({ format: 'novadiagram', ...d }, null, 1);
}

const num = (v: unknown, d = 0): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v : d);
const bool = (v: unknown, d = false): boolean => (typeof v === 'boolean' ? v : d);
const oneOf = <T extends string>(v: unknown, list: readonly T[], d: T): T => (typeof v === 'string' && (list as readonly string[]).includes(v) ? (v as T) : d);
const color = (v: unknown, d: string): string => (typeof v === 'string' && /^(none|#[0-9a-fA-F]{3,8}|[a-zA-Z]{3,20}|rgba?\([\d\s.,%]+\))$/.test(v) ? v : d);

const DASH = ['solid', 'dash', 'dot', 'dashdot'] as const satisfies readonly Dash[];
const ARROWS = ['none', 'arrow', 'open', 'diamond', 'diamondOpen', 'oval', 'bar'] as const satisfies readonly Arrow[];
const ROUTING = ['straight', 'elbow', 'curve'] as const satisfies readonly Routing[];

function readStyle(r: any): Style {
  const d = defaultStyle();
  return {
    fill: color(r?.fill, d.fill),
    stroke: color(r?.stroke, d.stroke),
    strokeWidth: Math.min(40, Math.max(0, num(r?.strokeWidth, d.strokeWidth))),
    dash: oneOf(r?.dash, DASH, 'solid'),
    opacity: Math.min(1, Math.max(0, num(r?.opacity, 1))),
    shadow: bool(r?.shadow),
    ...(r?.gradient && color(r.gradient.color, '') && r.gradient.color !== 'none' ? { gradient: { color: color(r.gradient.color, ''), angle: ((num(r.gradient.angle) % 360) + 360) % 360, ...(r.gradient.radial === true ? { radial: true } : {}) } } : {}),
  };
}

const QUICK_COLORS = ['dk1', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'] as const;
const QUICK_KINDS = ['outline', 'subtle', 'gradient', 'filled', 'intense'] as const;
const DECO = ['background', 'border', 'title', 'legend', 'report'] as const;

/** A quick style, checked. */
export function readQuick(q: any): QuickStyle | undefined {
  const c = oneOf(q?.color, [...QUICK_COLORS, ''] as const, '');
  const k = oneOf(q?.kind, [...QUICK_KINDS, ''] as const, '');
  return c && k ? { color: c, kind: k } : undefined;
}

/** The theme of a page, checked: all its colours or none. */
export function readTheme(t: any): PageTheme | undefined {
  const keys = [...QUICK_COLORS, 'lt1', 'dk2', 'lt2'] as const;
  if (!t || typeof t !== 'object' || !keys.every((k) => typeof t.colors?.[k] === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.colors[k]))) return undefined;
  return { name: str(t.name, 'Tema').slice(0, 100), colors: Object.fromEntries(keys.map((k) => [k, t.colors[k].toLowerCase()])) as PageTheme['colors'], font: str(t.font, 'Segoe UI').slice(0, 80) || 'Segoe UI' };
}

/** The print setup of a page, checked. */
export function readPrint(p: any): PrintSetup | undefined {
  if (!p || typeof p !== 'object') return undefined;
  const n = (v: unknown, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, num(v, d)));
  return { paper: oneOf(p.paper, PAPERS, 'page'), landscape: bool(p.landscape), mode: oneOf(p.mode, ['scale', 'fit'] as const, 'scale'), scale: n(p.scale, 5, 1000, 100), across: Math.round(n(p.across, 1, 10, 1)), down: Math.round(n(p.down, 1, 10, 1)), margin: n(p.margin, 0, 400, 0) };
}

function readFont(r: any): Font {
  const d = defaultFont();
  return {
    family: str(r?.family, d.family).slice(0, 80),
    size: Math.min(200, Math.max(4, num(r?.size, d.size))),
    color: color(r?.color, d.color),
    bold: bool(r?.bold),
    italic: bool(r?.italic),
    underline: bool(r?.underline),
    align: oneOf(r?.align, ['left', 'center', 'right'] as const, 'center'),
    valign: oneOf(r?.valign, ['top', 'middle', 'bottom'] as const, 'middle'),
  };
}

/** The formats of parts of a text and its bulleted paragraphs, checked. */
export function readFormats(s: any, text: string): { spans?: TextSpan[]; bullets?: number[] } {
  const spans = normalizeSpans(
    text.length,
    (Array.isArray(s?.spans) ? s.spans.slice(0, 2000) : []).map((x: any): TextSpan => ({
      from: num(x?.from),
      to: num(x?.to),
      ...(typeof x?.bold === 'boolean' ? { bold: x.bold } : {}),
      ...(typeof x?.italic === 'boolean' ? { italic: x.italic } : {}),
      ...(typeof x?.underline === 'boolean' ? { underline: x.underline } : {}),
      ...(color(x?.color, '') ? { color: color(x.color, '') } : {}),
      ...(typeof x?.size === 'number' && Number.isFinite(x.size) ? { size: Math.min(200, Math.max(4, x.size)) } : {}),
      ...(typeof x?.family === 'string' && x.family ? { family: x.family.slice(0, 80) } : {}),
    })),
  );
  const lines = text.split('\n').length;
  const bullets = [...new Set<number>((Array.isArray(s?.bullets) ? s.bullets.slice(0, 2000) : []).filter((i: unknown) => Number.isInteger(i) && (i as number) >= 0 && (i as number) < lines))].sort((a, b) => a - b);
  return { ...(spans.length ? { spans } : {}), ...(bullets.length ? { bullets } : {}) };
}

function readOutlines(raw: any[]): Outline[] {
  return raw.slice(0, 200).map((o: any): Outline => ({
    pts: (Array.isArray(o?.pts) ? o.pts : []).slice(0, 5000).map((p: any): [number, number] => [num(p?.[0]), num(p?.[1])]),
    closed: bool(o?.closed),
    fill: bool(o?.fill, true),
    stroke: bool(o?.stroke, true),
  }));
}

/** A container or pool, checked. */
export function readContainer(r: any): ContainerProps | undefined {
  if (!r || typeof r !== 'object') return undefined;
  const kind = oneOf(r.kind, ['box', 'pool'] as const, 'box');
  const lanes: Lane[] = [];
  if (kind === 'pool') {
    for (const l of Array.isArray(r.lanes) ? r.lanes.slice(0, 100) : []) {
      let id = str(l?.id).slice(0, 60) || newId('ln');
      while (lanes.some((x) => x.id === id)) id = newId('ln');
      lanes.push({ id, title: str(l?.title).slice(0, 200), size: Math.min(1_000_000, Math.max(20, num(l?.size, 100))) });
    }
    if (!lanes.length) return undefined;
  }
  return {
    kind,
    autoSize: oneOf(r.autoSize, ['never', 'grow', 'fit'] as const, 'grow'),
    margin: Math.min(200, Math.max(0, num(r.margin, 16))),
    header: Math.min(200, Math.max(0, num(r.header, 28))),
    ...(kind === 'pool' ? { dir: oneOf(r.dir, ['h', 'v'] as const, 'h'), lanes } : {}),
  };
}

const FIELD_TYPES = ['text', 'number', 'date', 'bool'] as const;
const MAX_SIZE = 1_000_000;

/** Picture, link and data of a shape, checked: a damaged file cannot put odd values into the editor. */
/** Comments of a page: damaged ones are dropped, and one on a shape that is not there goes to the page. */
function readThreads(raw: any, shapeIds: Set<string>): CommentThread[] {
  const out: CommentThread[] = [];
  const seen = new Set<string>();
  const iso = (v: unknown): string => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : new Date(0).toISOString());
  for (const t of Array.isArray(raw) ? raw.slice(0, 5000) : []) {
    const messages: CommentMessage[] = [];
    for (const m of Array.isArray(t?.messages) ? t.messages.slice(0, 500) : []) {
      if (typeof m?.text !== 'string') continue;
      let id = str(m.id, '') || newId('m');
      while (seen.has(id)) id = newId('m');
      seen.add(id);
      messages.push({ id, author: str(m.author, 'Autor').slice(0, 100) || 'Autor', ...(typeof m.initials === 'string' && m.initials ? { initials: m.initials.slice(0, 5) } : {}), date: iso(m.date), text: m.text.slice(0, 20000), ...(typeof m.edited === 'string' ? { edited: iso(m.edited) } : {}) });
    }
    if (!messages.length) continue;
    let id = str(t.id, '') || messages[0]!.id;
    while (out.some((x) => x.id === id)) id = newId('t');
    out.push({ id, ...(typeof t.shape === 'string' && shapeIds.has(t.shape) ? { shape: t.shape } : {}), messages, ...(t.resolved === true ? { resolved: true, ...(typeof t.resolvedBy === 'string' ? { resolvedBy: t.resolvedBy.slice(0, 100) } : {}) } : {}) });
  }
  return out;
}

function readExtras(s: any): { image?: ShapeImage; link?: ShapeLink; data?: DataField[]; showData?: boolean } {
  const out: { image?: ShapeImage; link?: ShapeLink; data?: DataField[]; showData?: boolean } = {};
  if (s?.image && typeof s.image.src === 'string' && /^data:image\/(png|jpeg|gif|webp|svg\+xml|bmp);/.test(s.image.src) && s.image.src.length < 12_000_000) {
    out.image = { src: s.image.src, fit: oneOf(s.image.fit, ['stretch', 'contain', 'cover'] as const, 'contain') };
    const o = s.image.orig;
    if (typeof o === 'string' && /^data:image\/(png|jpeg|gif|webp|bmp);/.test(o) && o.length < 12_000_000) out.image.orig = o;
    if (out.image.orig && typeof s.image.edits === 'string' && s.image.edits.length < 200_000) out.image.edits = s.image.edits;
    if (typeof s.image.alt === 'string' && s.image.alt.trim()) out.image.alt = s.image.alt.slice(0, 500);
    if (s.image.ocr && typeof s.image.ocr === 'object' && typeof s.image.ocr.text === 'string' && JSON.stringify(s.image.ocr).length < 2_000_000) out.image.ocr = s.image.ocr;
  }
  if (s?.link && typeof s.link === 'object') {
    const url = str(s.link.url).slice(0, 2000);
    const page = str(s.link.page).slice(0, 100);
    const tip = str(s.link.tip).slice(0, 300);
    // only web, mail and file addresses are followed; anything else (javascript:, data:) is dropped
    const safeUrl = /^(https?:|mailto:|file:|\/\/|#)/i.test(url) ? url : '';
    if (safeUrl || page) out.link = { ...(safeUrl ? { url: safeUrl } : {}), ...(page ? { page } : {}), ...(tip ? { tip } : {}) };
  }
  if (Array.isArray(s?.data)) {
    const data = s.data.slice(0, 200).map((d: any): DataField => ({ name: str(d?.name).slice(0, 80), value: str(d?.value).slice(0, 2000), type: oneOf(d?.type, FIELD_TYPES, 'text') })).filter((d: DataField) => d.name);
    if (data.length) out.data = data;
  }
  if (bool(s?.showData)) out.showData = true;
  return out;
}

const DATA_KINDS = ['org', 'flow', 'shapes', 'attach'] as const;
const LINK_COLUMNS = ['sheet', 'text', 'title', 'parent', 'next', 'label', 'lane', 'type', 'stencil', 'match'] as const;

/** The data link of a page, checked. */
export function readDataLink(l: any): DataLink | undefined {
  const kind = oneOf(l?.kind, [...DATA_KINDS, ''] as const, '');
  const file = str(l?.file).slice(0, 260);
  const key = str(l?.key).slice(0, 80);
  if (!kind || !file || !key) return undefined;
  const extra = Object.fromEntries(LINK_COLUMNS.filter((k) => typeof l[k] === 'string' && l[k]).map((k) => [k, (l[k] as string).slice(0, 80)]));
  const columns = Array.isArray(l.columns) ? l.columns.filter((c: unknown): c is string => typeof c === 'string').slice(0, 200) : undefined;
  return { file, kind, key, ...extra, ...(columns ? { columns } : {}), updated: str(l.updated).slice(0, 40) };
}

/** The data graphics of a page, checked. */
export function readGraphics(list: any): DataGraphic[] | undefined {
  const out: DataGraphic[] = [];
  for (const g of Array.isArray(list) ? list.slice(0, 50) : []) {
    const kind = oneOf(g?.kind, ['text', 'bar', 'icons', 'color', ''] as const, '');
    const field = str(g?.field).slice(0, 80);
    if (!kind || !field) continue;
    let id = str(g.id).slice(0, 60) || newId('dg');
    while (out.some((x) => x.id === id)) id = newId('dg');
    const numbers = Object.fromEntries((['min', 'max', 'low', 'high'] as const).filter((k) => typeof g[k] === 'number' && Number.isFinite(g[k])).map((k) => [k, g[k] as number]));
    const icons = oneOf(g.icons, ['lights', 'arrows', 'checks', ''] as const, '');
    out.push({ id, field, kind, ...numbers, ...(icons ? { icons } : {}), ...(g.reverse === true ? { reverse: true } : {}), ...(g.hideName === true ? { hideName: true } : {}) });
  }
  return out.length ? out : undefined;
}

export const readIgnored = (list: any): string[] | undefined => {
  const out = Array.isArray(list) ? list.filter((x: unknown): x is string => typeof x === 'string').slice(0, 5000).map((x) => x.slice(0, 120)) : [];
  return out.length ? out : undefined;
};

export interface ParseResult {
  diagram: Diagram;
  warnings: string[];
}

/** Read a .novadiagram file. Values are checked and repaired so a damaged file cannot break the editor. */
export function parseDiagram(text: string): ParseResult {
  let raw: any;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('El archivo no es un diagrama de Nova Diagram (JSON no válido).');
  }
  if (!raw || raw.format !== 'novadiagram' || !Array.isArray(raw.pages) || raw.pages.length === 0) throw new Error('El archivo no es un diagrama de Nova Diagram.');
  const warnings: string[] = [];
  const pageIds = new Set<string>();
  const pages: Page[] = raw.pages.map((rp: any, pi: number): Page => {
    let pid = str(rp?.id) || newId('pg');
    while (pageIds.has(pid)) pid = newId('pg');
    pageIds.add(pid);
    const ids = new Set<string>();
    const unique = (v: unknown, prefix: string) => {
      let id = str(v) || newId(prefix);
      while (ids.has(id)) id = newId(prefix);
      ids.add(id);
      return id;
    };
    const shapes: Shape[] = (Array.isArray(rp?.shapes) ? rp.shapes : []).map((s: any): Shape => {
      const text = str(s?.text).slice(0, 5000);
      const stencil = str(s?.stencil);
      if (!hasStencil(stencil)) warnings.push(`Página ${pi + 1}: la forma "${stencil}" no existe y se dibuja como rectángulo.`);
      return {
        id: unique(s?.id, 's'),
        stencil: hasStencil(stencil) ? stencil : 'rect',
        x: num(s?.x),
        y: num(s?.y),
        w: Math.min(MAX_SIZE, Math.max(1, num(s?.w, 100))),
        h: Math.min(MAX_SIZE, Math.max(1, num(s?.h, 60))),
        rot: ((num(s?.rot) % 360) + 360) % 360,
        text,
        style: readStyle(s?.style),
        ...readFormats(s, text),
        font: readFont(s?.font),
        locked: bool(s?.locked),
        ...(Array.isArray(s?.geometry) && s.geometry.length ? { geometry: readOutlines(s.geometry) } : {}),
        ...(s?.flipH === true ? { flipH: true } : {}),
        ...(s?.flipV === true ? { flipV: true } : {}),
        ...(readQuick(s?.quick) ? { quick: readQuick(s?.quick) } : {}),
        ...(DECO.includes(s?.deco) ? { deco: s.deco } : {}),
        ...(typeof s?.row === 'string' && s.row ? { row: s.row.slice(0, 2100) } : {}),
        ...readExtras(s),
      };
    });
    const layers: Layer[] = [];
    for (const l of Array.isArray(rp?.layers) ? rp.layers.slice(0, 100) : []) {
      let id = str(l?.id).slice(0, 60) || newId('ly');
      while (layers.some((x) => x.id === id)) id = newId('ly');
      layers.push({ id, name: str(l?.name, 'Capa').slice(0, 80) || 'Capa', visible: bool(l?.visible, true), locked: bool(l?.locked), printable: bool(l?.printable, true) });
    }
    const layerSet = new Set(layers.map((l) => l.id));
    const threads = readThreads(rp?.threads, new Set(shapes.map((x) => x.id)));
    const groups: Group[] = [];
    for (const g of Array.isArray(rp?.groups) ? rp.groups.slice(0, 5000) : []) {
      const id = str(g?.id).slice(0, 60);
      if (id && !groups.some((x) => x.id === id)) groups.push({ id, ...(typeof g?.parent === 'string' && g.parent !== id ? { parent: g.parent } : {}) });
    }
    // a group that sits inside itself (a damaged file) is cut loose
    for (const g of groups) {
      let p = g.parent;
      for (let i = 0; p && i < 60; i++) p = groups.find((x) => x.id === p)?.parent;
      if (p) delete g.parent;
      else if (g.parent && !groups.some((x) => x.id === g.parent)) delete g.parent;
    }
    const groupSet = new Set(groups.map((g) => g.id));
    const guides: Guide[] = [];
    for (const g of Array.isArray(rp?.guides) ? rp.guides.slice(0, 200) : []) {
      if ((g?.axis !== 'x' && g?.axis !== 'y') || typeof g.pos !== 'number' || !Number.isFinite(g.pos)) continue;
      let id = str(g.id).slice(0, 60) || newId('gd');
      while (guides.some((x) => x.id === id)) id = newId('gd');
      guides.push({ id, axis: g.axis, pos: Math.min(60000, Math.max(-60000, g.pos)) });
    }
    for (const sh of shapes) {
      const raw = (Array.isArray(rp?.shapes) ? rp.shapes : []).find((x: any) => x?.id === sh.id);
      if (layers.length && typeof raw?.layer === 'string' && layerSet.has(raw.layer)) sh.layer = raw.layer;
      if (typeof raw?.group === 'string' && groupSet.has(raw.group)) sh.group = raw.group;
      const cont = readContainer(raw?.container);
      if (cont) sh.container = cont;
      if (typeof raw?.parent === 'string' && raw.parent !== sh.id) sh.parent = raw.parent.slice(0, 80);
      if (typeof raw?.lane === 'string') sh.lane = raw.lane.slice(0, 80);
    }
    // a parent that is not a container of this page (a damaged file) is dropped
    const containerIds = new Set(shapes.filter((s) => s.container).map((s) => s.id));
    for (const sh of shapes) {
      if (sh.parent && !containerIds.has(sh.parent)) {
        delete sh.parent;
        delete sh.lane;
      }
    }
    const shapeIds = new Set(shapes.map((s) => s.id));
    const end = (e: any): End | null => {
      if (e && typeof e.shape === 'string') {
        if (!shapeIds.has(e.shape)) return null;
        return { shape: e.shape, port: e.port === 'auto' ? 'auto' : Math.max(0, Math.round(num(e.port))) };
      }
      if (e && typeof e.x === 'number' && typeof e.y === 'number') return { x: e.x, y: e.y };
      return null;
    };
    const connectors: Connector[] = [];
    for (const c of Array.isArray(rp?.connectors) ? rp.connectors : []) {
      const from = end(c?.from);
      const to = end(c?.to);
      if (!from || !to) {
        warnings.push(`Página ${pi + 1}: se omitió un conector que apuntaba a una forma que no existe.`);
        continue;
      }
      connectors.push({
        id: unique(c?.id, 'c'),
        from,
        to,
        routing: oneOf(c?.routing, ROUTING, 'elbow'),
        stroke: color(c?.stroke, '#2f4f6f'),
        strokeWidth: Math.min(40, Math.max(0.25, num(c?.strokeWidth, 1.5))),
        dash: oneOf(c?.dash, DASH, 'solid'),
        startArrow: oneOf(c?.startArrow, ARROWS, 'none'),
        endArrow: oneOf(c?.endArrow, ARROWS, 'arrow'),
        text: str(c?.text).slice(0, 1000),
        font: readFont(c?.font ?? { size: 12 }),
        ...(c?.avoid === true ? { avoid: true } : {}),
        ...(Array.isArray(c?.bends) && c.bends.length ? { bends: c.bends.slice(0, 200).map((b: any) => ({ x: num(b?.x), y: num(b?.y) })) } : {}),
        ...(c?.labelOffset && (num(c.labelOffset.x) || num(c.labelOffset.y)) ? { labelOffset: { x: num(c.labelOffset.x), y: num(c.labelOffset.y) } } : {}),
        ...(layers.length && typeof c?.layer === 'string' && layerSet.has(c.layer) ? { layer: c.layer } : {}),
        ...(c?.linked === true ? { linked: true } : {}),
      });
    }
    return {
      id: pid,
      name: str(rp?.name, `Página ${pi + 1}`).slice(0, 100) || `Página ${pi + 1}`,
      // drawings made from large tables are very wide
      width: Math.min(MAX_SIZE, Math.max(100, num(rp?.width, 1123))),
      height: Math.min(MAX_SIZE, Math.max(100, num(rp?.height, 794))),
      grid: Math.min(200, Math.max(0, num(rp?.grid, 8))),
      background: color(rp?.background, '#ffffff'),
      shapes,
      connectors,
      ...(layers.length ? { layers, ...(typeof rp?.activeLayer === 'string' && layerSet.has(rp.activeLayer) ? { activeLayer: rp.activeLayer } : {}) } : {}),
      ...(groups.length ? { groups } : {}),
      ...(threads.length ? { threads } : {}),
      ...(guides.length ? { guides } : {}),
      ...(rp?.jumps === false ? { jumps: false } : {}),
      ...(readTheme(rp?.theme) ? { theme: readTheme(rp?.theme) } : {}),
      ...(rp?.isBackground === true ? { isBackground: true } : {}),
      ...(typeof rp?.backPage === 'string' ? { backPage: rp.backPage } : {}),
      ...(UNITS.includes(rp?.units) && rp.units !== 'px' ? { units: rp.units } : {}),
      ...(typeof rp?.scale === 'number' && Number.isFinite(rp.scale) && rp.scale !== 1 ? { scale: Math.min(100000, Math.max(0.001, rp.scale)) } : {}),
      ...(readPrint(rp?.print) ? { print: readPrint(rp?.print) } : {}),
      ...(readDataLink(rp?.dataLink) ? { dataLink: readDataLink(rp?.dataLink) } : {}),
      ...(readGraphics(rp?.graphics) ? { graphics: readGraphics(rp?.graphics) } : {}),
      ...(readIgnored(rp?.ignored) ? { ignored: readIgnored(rp?.ignored) } : {}),
      ...(typeof rp?.spread === 'number' && Number.isFinite(rp.spread) ? { spread: Math.min(60, Math.max(0, rp.spread)) } : {}),
    };
  });
  // a drawing always has a page that shows, and only a background page can be behind another (never in a circle)
  if (pages.every((p) => p.isBackground)) delete pages[0]!.isBackground;
  for (const p of pages) {
    const back = pages.find((q) => q.id === p.backPage);
    if (p.backPage && (!back?.isBackground || back === p)) delete p.backPage;
  }
  for (const p of pages) {
    const seen = new Set<string>([p.id]);
    let at: Page = p;
    while (at.backPage) {
      if (seen.has(at.backPage)) {
        delete at.backPage;
        break;
      }
      seen.add(at.backPage);
      at = pages.find((q) => q.id === at.backPage)!;
    }
  }
  const macros = Array.isArray(raw.macros) ? raw.macros.filter((m: any) => typeof m?.name === 'string' && typeof m?.code === 'string').map((m: any) => ({ name: m.name, code: m.code })) : [];
  return { diagram: { version: 1, name: str(raw.name, 'Diagrama').slice(0, 200), pages, ...(macros.length ? { macros } : {}) }, warnings };
}
