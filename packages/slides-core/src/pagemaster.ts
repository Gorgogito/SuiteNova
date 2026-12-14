/*
 * The notes master and the handout master: the pages that are printed, not the slides. Each one is a list of shapes on a page
 * (placeholders for header, date, footer and number, and on the notes page the slide picture and the notes text).
 */

import { officeTheme, placeholder } from './defaults';
import { makeDoc } from './text';
import type { Deck, ListStyle, PageHeaderFooter, PageMaster, PhType, ShapeEl, SlideElement, Xfrm } from './types';

export type PageKind = 'notes' | 'handout';

export const PAGE_PLACEHOLDERS: Record<PageKind, PhType[]> = {
  notes: ['hdr', 'dt', 'sldImg', 'body', 'ftr', 'sldNum'],
  handout: ['hdr', 'dt', 'ftr', 'sldNum'],
};

/** PowerPoint's notes page: 7.5 by 10 inches, portrait. */
export const pageSize = (deck: Deck): { w: number; h: number } => deck.notesSize ?? { w: 540, h: 720 };

/** Where PowerPoint puts each placeholder on the portrait page. */
const AT: Record<string, Xfrm> = {
  hdr: { x: 0, y: 0, w: 234, h: 36.125 },
  dt: { x: 305.875, y: 0, w: 234, h: 36.125 },
  sldImg: { x: 54, y: 90, w: 432, h: 243 },
  body: { x: 54, y: 346.5, w: 432, h: 283.5 },
  ftr: { x: 0, y: 683.875, w: 234, h: 36.125 },
  sldNum: { x: 305.875, y: 683.875, w: 234, h: 36.125 },
};
const IDX: Partial<Record<PhType, number>> = { dt: 1, sldImg: 2, body: 3, ftr: 4, sldNum: 5 };
const NAMES: Partial<Record<PhType, string>> = { hdr: 'Marcador de encabezado', dt: 'Marcador de fecha', sldImg: 'Marcador de imagen de diapositiva', body: 'Marcador de notas', ftr: 'Marcador de pie de página', sldNum: 'Marcador de número de diapositiva' };
const PROMPT = 'Haga clic para modificar los estilos de texto del patrón';

const fieldDoc = (ftype: string, text: string) => makeDoc([{ runs: [{ field: { ftype, text } }] }]).toJSON() as unknown;

/** A placeholder of a page master, in its usual place. */
export function pagePlaceholder(type: PhType, size: { w: number; h: number }): ShapeEl {
  const sx = size.w / 540;
  const sy = size.h / 720;
  const a = AT[type]!;
  const xfrm = { x: a.x * sx, y: a.y * sy, w: a.w * sx, h: a.h * sy };
  const right = type === 'dt' || type === 'sldNum';
  const bottom = type === 'ftr' || type === 'sldNum';
  const small = type !== 'body' && type !== 'sldImg';
  const el = placeholder(type, IDX[type], xfrm, type === 'body' ? PROMPT : '');
  el.name = NAMES[type] ?? type;
  if (type === 'sldNum') el.text = { body: {}, doc: fieldDoc('slidenum', '‹#›') as never };
  if (small) {
    el.text = { ...el.text!, body: bottom ? { anchor: 'b' } : {}, lst: { lvl: [{ pPr: { algn: right ? 'r' : 'l' }, rPr: { sz: 12 } }] } };
  }
  if (type === 'sldImg') el.ln = { w: 1, fill: { t: 'solid', c: { rgb: '#000000' } } };
  return el;
}

export function defaultPageMaster(kind: PageKind, size: { w: number; h: number }): PageMaster {
  return {
    shapes: PAGE_PLACEHOLDERS[kind].map((t) => pagePlaceholder(t, size)),
    bg: { ref: { idx: 1001, c: { scheme: 'bg1' } } },
    theme: officeTheme(),
  };
}

export const pageMasterOf = (deck: Deck, kind: PageKind): PageMaster => (kind === 'notes' ? deck.notesMaster : deck.handoutMaster) ?? defaultPageMaster(kind, pageSize(deck));

/** Puts an edited page master in the deck; the XML read from the file is no longer written (its theme still is). */
export function setPageMaster(deck: Deck, kind: PageKind, pm: PageMaster): Deck {
  const key = kind === 'notes' ? 'notesMasterXml' : 'handoutMasterXml';
  const raw = deck[key];
  return { ...deck, [kind === 'notes' ? 'notesMaster' : 'handoutMaster']: pm, [key]: raw ? { theme: raw.theme } : undefined };
}

export const hasPagePlaceholder = (deck: Deck, kind: PageKind, type: PhType): boolean => pageMasterOf(deck, kind).shapes.some((s) => s.kind === 'shape' && s.ph?.type === type);

export function togglePagePlaceholder(deck: Deck, kind: PageKind, type: PhType): Deck {
  const pm = pageMasterOf(deck, kind);
  const is = (s: SlideElement) => s.kind === 'shape' && s.ph?.type === type;
  return setPageMaster(deck, kind, { ...pm, shapes: pm.shapes.some(is) ? pm.shapes.filter((s) => !is(s)) : [...pm.shapes, pagePlaceholder(type, pageSize(deck))] });
}

/** Portrait or landscape; what is on the two page masters keeps its place relative to the page. */
export function setPageOrientation(deck: Deck, landscape: boolean): Deck {
  const old = pageSize(deck);
  if (old.w > old.h === landscape) return deck;
  const size = { w: old.h, h: old.w };
  const sx = size.w / old.w;
  const sy = size.h / old.h;
  const move = (s: SlideElement): SlideElement => (s.xfrm ? { ...s, xfrm: { ...s.xfrm, x: s.xfrm.x * sx, y: s.xfrm.y * sy, w: s.xfrm.w * sx, h: s.xfrm.h * sy } } : s);
  let d: Deck = { ...deck, notesSize: size };
  for (const kind of ['notes', 'handout'] as const) {
    const pm = pageMasterOf(deck, kind);
    d = setPageMaster(d, kind, { ...pm, shapes: pm.shapes.map(move) });
  }
  return d;
}

// ------------------------------------------------------------------------------------------------ header and footer of the pages

export const NO_PAGE_HF: PageHeaderFooter = { hdr: null, ftr: null, dt: null, sldNum: false };

const unescapeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

/** The header and footer of the notes pages: what was chosen, or what the notes pages of the file carry. */
export function pageHeaderFooter(deck: Deck): PageHeaderFooter {
  if (deck.notesHf) return deck.notesHf;
  const extra = deck.slides.find((s) => s.notesExtra?.length)?.notesExtra ?? [];
  const find = (type: string) => extra.find((x) => new RegExp(`<p:ph\\b[^>]*type="${type}"`).test(x));
  const text = (x: string) => unescapeXml([...x.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join(''));
  const hdr = find('hdr');
  const ftr = find('ftr');
  const dt = find('dt');
  const auto = dt && /<a:fld\b[^>]*type="(datetime\d*)"/.exec(dt)?.[1];
  return { hdr: hdr ? text(hdr) : null, ftr: ftr ? text(ftr) : null, dt: dt ? (auto ? { auto } : { fixed: text(dt) }) : null, sldNum: !!find('sldNum') };
}

/** «Header and footer», notes and handouts tab: applies to every notes page and to the handouts. */
export function applyPageHeaderFooter(deck: Deck, spec: PageHeaderFooter, today = new Date()): Deck {
  let d: Deck = { ...deck, notesHf: spec, slides: deck.slides.map((s) => (s.notesExtra ? { ...s, notesExtra: undefined } : s)) };
  const content: Partial<Record<PhType, unknown>> = {
    hdr: makeDoc([{ text: spec.hdr ?? '' }]).toJSON(),
    ftr: makeDoc([{ text: spec.ftr ?? '' }]).toJSON(),
    dt: spec.dt && 'auto' in spec.dt ? fieldDoc(spec.dt.auto, today.toLocaleDateString()) : makeDoc([{ text: spec.dt?.fixed ?? '' }]).toJSON(),
  };
  for (const kind of ['notes', 'handout'] as const) {
    const pm = pageMasterOf(d, kind);
    const shapes = pm.shapes.map((s) => {
      const c = s.kind === 'shape' && s.ph ? content[s.ph.type] : undefined;
      return c ? ({ ...s, text: { ...((s as ShapeEl).text ?? { body: {} }), doc: c as never } } as SlideElement) : s;
    });
    d = setPageMaster(d, kind, { ...pm, shapes, hf: { hdr: spec.hdr !== null, ftr: spec.ftr !== null, dt: spec.dt !== null, sldNum: spec.sldNum } });
  }
  return d;
}

// ------------------------------------------------------------------------------------------------ the printed pages

export const PAGE_LAYOUT = '__page_layout';
export const PAGE_MASTER = '__page_master';

/** A one-slide deck that is a page: what the page views and the printing draw. */
export function pageDeck(deck: Deck, pm: PageMaster, shapes: SlideElement[]): Deck {
  const theme = { ...(pm.theme ?? officeTheme()), id: 'theme-page' };
  const style: ListStyle = pm.textStyle ?? { def: { rPr: { sz: 12 } } };
  return {
    ...deck,
    size: { ...pageSize(deck), type: 'custom' },
    themes: [...deck.themes, theme],
    masters: [{ id: PAGE_MASTER, name: '', themeId: theme.id, shapes: [], txStyles: { title: style, body: style, other: style }, clrMap: { bg1: 'lt1', tx1: 'dk1', bg2: 'lt2', tx2: 'dk2', accent1: 'accent1', accent2: 'accent2', accent3: 'accent3', accent4: 'accent4', accent5: 'accent5', accent6: 'accent6', hlink: 'hlink', folHlink: 'folHlink' }, layoutIds: [PAGE_LAYOUT] }],
    layouts: [{ id: PAGE_LAYOUT, name: '', masterId: PAGE_MASTER, shapes: [], showMasterSp: false }],
    slides: [{ id: PAGE_MASTER, layoutId: PAGE_LAYOUT, shapes, ...(pm.bg ? { bg: pm.bg } : {}) }],
    defaultText: undefined,
  };
}

/** The header, date, footer and number of a page, where the master has their placeholders. */
function pageFurniture(pm: PageMaster, hf: PageHeaderFooter, number: number, today: Date): SlideElement[] {
  const out: SlideElement[] = [];
  for (const s of pm.shapes) {
    if (s.kind !== 'shape' || !s.ph) {
      out.push(s);
      continue;
    }
    const t = s.ph.type;
    let doc: unknown;
    if (t === 'hdr' && hf.hdr !== null) doc = makeDoc([{ text: hf.hdr }]).toJSON();
    else if (t === 'ftr' && hf.ftr !== null) doc = makeDoc([{ text: hf.ftr }]).toJSON();
    else if (t === 'dt' && hf.dt) doc = makeDoc([{ text: 'auto' in hf.dt ? today.toLocaleDateString() : hf.dt.fixed }]).toJSON();
    else if (t === 'sldNum' && hf.sldNum) doc = makeDoc([{ text: String(number) }]).toJSON();
    else continue;
    const { ph: _ph, ...rest } = s;
    void _ph;
    out.push({ ...rest, text: { ...(s.text ?? { body: {} }), doc: doc as never } });
  }
  return out;
}

/** The notes page of a slide; `image` is the asset with the picture of the slide. */
export function notesPageDeck(deck: Deck, index: number, image: string, today = new Date()): Deck {
  const pm = pageMasterOf(deck, 'notes');
  const slide = deck.slides[index]!;
  const hf = pageHeaderFooter(deck);
  const shapes: SlideElement[] = [];
  const rest: SlideElement[] = [];
  for (const s of pm.shapes) {
    if (s.kind === 'shape' && s.ph?.type === 'sldImg') {
      // the picture keeps the shape of the slide inside its box
      const b = s.xfrm ?? AT.sldImg!;
      const k = Math.min(b.w / deck.size.w, b.h / deck.size.h);
      const w = deck.size.w * k;
      const h = deck.size.h * k;
      shapes.push({ kind: 'pic', id: s.id, name: s.name, src: image, xfrm: { x: b.x + (b.w - w) / 2, y: b.y + (b.h - h) / 2, w, h }, ...(s.ln ? { ln: s.ln } : {}) });
    } else if (s.kind === 'shape' && s.ph?.type === 'body') {
      if (!slide.notes) continue;
      const { ph: _ph, ...box } = s;
      void _ph;
      shapes.push({ ...box, text: { ...(s.text ?? { body: {} }), doc: slide.notes.doc } });
    } else rest.push(s);
  }
  return pageDeck(deck, pm, [...pageFurniture({ ...pm, shapes: rest }, hf, index + 1, today), ...shapes]);
}

/** Where the slides go on a handout page with `per` of them (1, 2, 3, 4, 6 or 9); 3 leaves room to write beside each. */
export function handoutCells(per: number, size: { w: number; h: number }, slide: { w: number; h: number }): Xfrm[] {
  const [cols, rows] = per === 1 ? [1, 1] : per === 2 ? [1, 2] : per === 3 ? [1, 3] : per === 4 ? [2, 2] : per === 6 ? [2, 3] : [3, 3];
  const area = { x: size.w * 0.08, y: size.h * 0.09, w: size.w * 0.84, h: size.h * 0.82 };
  const gap = Math.min(size.w, size.h) * 0.035;
  const cw = ((area.w - gap * (cols! - 1)) / cols!) * (per === 3 ? 0.55 : 1);
  const ch = (area.h - gap * (rows! - 1)) / rows!;
  const k = Math.min(cw / slide.w, ch / slide.h);
  return Array.from({ length: cols! * rows! }, (_x, i) => {
    const col = i % cols!;
    const row = Math.floor(i / cols!);
    const left = area.x + col * ((area.w + gap) / cols!);
    const top = area.y + row * (ch + gap);
    return { x: left + (cw - slide.w * k) / 2, y: top + (ch - slide.h * k) / 2, w: slide.w * k, h: slide.h * k };
  });
}

/** A handout page; `images` are the assets with the slide pictures of this page. */
export function handoutPageDeck(deck: Deck, images: string[], per: number, page: number, frame: boolean, today = new Date()): Deck {
  const pm = pageMasterOf(deck, 'handout');
  const size = pageSize(deck);
  const ln = { w: 0.75, fill: { t: 'solid' as const, c: { rgb: '#888888' } } };
  const cells = handoutCells(per, size, deck.size);
  const shapes: SlideElement[] = images.map((src, i) => ({ kind: 'pic', id: `img${i}`, name: '', src, xfrm: cells[i]!, ...(frame ? { ln } : {}) }));
  if (per === 3) {
    images.forEach((_x, i) => {
      const c = cells[i]!;
      const x = c.x + c.w + size.w * 0.04;
      for (let n = 1; n <= 6; n++) shapes.push({ kind: 'cxn', id: `l${i}-${n}`, name: '', geom: { prst: 'line' }, xfrm: { x, y: c.y + (c.h * n) / 7, w: Math.max(0, size.w * 0.92 - x), h: 0 }, ln });
    });
  }
  return pageDeck(deck, pm, [...pageFurniture(pm, pageHeaderFooter(deck), page, today), ...shapes]);
}
