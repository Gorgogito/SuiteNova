/**
 * Puts the floating objects of a Word document where Word puts them: relative to the page, the margin, the column or the
 * paragraph, with the text going around them. It is done with a style sheet of its own once the pages are laid out, so
 * that what ProseMirror draws is not touched.
 */
import { keptAnchor, type Anchor } from '@suitenova/writer-core';
import type { EditorView } from 'prosemirror-view';

const EMU_PER_PX = 9525;
const PT = 96 / 72;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Start of a position in one direction: the room it refers to (`from`, `size`) and what is asked there. */
function place(axis: Anchor['h'], from: number, size: number, own: number): number {
  if (axis.align === 'center') return from + (size - own) / 2;
  if (axis.align === 'right' || axis.align === 'bottom' || axis.align === 'outside') return from + size - own;
  if (axis.align) return from;
  return from + (axis.offset ?? 0) / EMU_PER_PX;
}

/** Where each anchored object ended up, in EMU from what it is relative to. */
const resolved = new Map<string, [number, number]>();

/**
 * Attributes to set when the object starts to be dragged or resized: an alignment (centred, right…) becomes the distance
 * it has now, so that it can be moved from there.
 */
export function freezeAnchor(attrs: Record<string, unknown>): Record<string, unknown> {
  const a = keptAnchor(attrs);
  const at = a && resolved.get(a.key);
  if (!a || !at) return {};
  const base = { wrap: (attrs.wrap ?? null) as string | null, x: Number(attrs.x ?? 0), y: Number(attrs.y ?? 0) };
  return { anchor: { ...a, h: { rel: a.h.rel, offset: at[0] }, v: { rel: a.v.rel, offset: at[1] }, base } };
}

export function floatRules(view: EditorView, root: HTMLElement): string {
  const sheets = Array.from(root.querySelectorAll<HTMLElement>('.nw-page'));
  const rules: string[] = [];
  // floats already placed: two on the same side push each other, so the next one has to give that room back
  const placed: { page: number; left: boolean; top: number; bottom: number; reach: number }[] = [];
  view.state.doc.descendants((node, pos) => {
    const a = keptAnchor(node.attrs);
    if (!a) return true;
    const dom = view.nodeDOM(pos) as HTMLElement | null;
    // a cropped picture is drawn inside a box of its own, which is the thing to move
    const el = dom?.closest<HTMLElement>('.nw-imgbox') ?? dom?.querySelector<HTMLElement>('.nw-imgbox') ?? dom;
    const p = el?.closest<HTMLElement>('.nw-p');
    if (!el || !p) return true;
    const $pos = view.state.doc.resolve(pos);
    let section = null;
    for (let d = $pos.depth; d > 0 && !section; d--) if ($pos.node(d).type.name === 'section') section = $pos.node(d);
    const page = section?.attrs.page as { width: number; height: number; marginTop: number; marginRight: number; marginBottom: number; marginLeft: number } | undefined;
    const pr = p.getBoundingClientRect();
    const sheet = sheets.find((s) => {
      const r = s.getBoundingClientRect();
      return pr.top >= r.top - 2 && pr.top < r.bottom;
    });
    if (!page || !sheet || !sheet.offsetWidth) return true;
    const sr = sheet.getBoundingClientRect();
    const zoom = sr.width / sheet.offsetWidth || 1;
    // everything below in unzoomed pixels, from the corner of the page
    const para: Box = { left: (pr.left - sr.left) / zoom, top: (pr.top - sr.top) / zoom, width: pr.width / zoom, height: pr.height / zoom };
    const cs = getComputedStyle(p);
    const column = { left: para.left - parseFloat(cs.marginLeft || '0'), width: para.width + parseFloat(cs.marginLeft || '0') + parseFloat(cs.marginRight || '0') };
    const margin: Box = { left: page.marginLeft * PT, top: page.marginTop * PT, width: (page.width - page.marginLeft - page.marginRight) * PT, height: (page.height - page.marginTop - page.marginBottom) * PT };
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const hBox = a.h.rel === 'page' ? { left: 0, width: page.width * PT } : a.h.rel === 'margin' ? margin : a.h.rel === 'leftMargin' ? { left: 0, width: margin.left } : a.h.rel === 'rightMargin' ? { left: margin.left + margin.width, width: page.marginRight * PT } : column;
    const vBox = a.v.rel === 'page' ? { top: 0, height: page.height * PT } : a.v.rel === 'margin' ? margin : a.v.rel === 'topMargin' ? { top: 0, height: margin.top } : { top: para.top, height: para.height };
    const x = place(a.h, hBox.left, hBox.width, w) - para.left;
    const y = place(a.v, vBox.top, vBox.height, h) - para.top;
    const [distT, distB, distL, distR] = a.dist.map((d) => Math.round(d / EMU_PER_PX)) as [number, number, number, number];
    resolved.set(a.key, [Math.round((x + para.left - hBox.left) * EMU_PER_PX), Math.round((y + para.top - vBox.top) * EMU_PER_PX)]);
    const sel = el.classList.contains('nw-imgbox') ? `.nw-doc .nw-imgbox:has(> img[data-anchor="${a.key}"])` : `.nw-doc [data-anchor="${a.key}"]`;
    const n = (v: number) => `${Math.round(v * 10) / 10}px`;
    // an absolute object is placed from the box that holds it, which is not always its paragraph
    const absolute = () => {
      const holder = (el.offsetParent as HTMLElement | null)?.getBoundingClientRect() ?? pr;
      rules.push(`${sel}{position:absolute!important;float:none!important;margin:0!important;left:${n(x + para.left - (holder.left - sr.left) / zoom)}!important;top:${n(y + para.top - (holder.top - sr.top) / zoom)}!important}`);
    };
    if (a.wrap === 'none') absolute();
    // far above its paragraph the text cannot be made to go around it: it is shown in its place, over the text
    else if (y < -24) absolute();
    else {
      // the text goes above, beside and below: a float whose outline starts where the object does. For "top and bottom"
      // the float takes the whole line, so nothing fits beside it
      const whole = a.wrap === 'topAndBottom';
      const top = Math.max(0, y);
      const onLeft = whole || x + w / 2 < para.width / 2;
      const side = onLeft ? 'left' : 'right';
      const wanted = onLeft ? x : para.width - x - w;
      const inner = whole ? para.width - x - w - 2 : onLeft ? distR : distL;
      const pageIndex = sheets.indexOf(sheet);
      const from = para.top + top;
      const used = placed.filter((f) => f.page === pageIndex && f.left === onLeft && f.top < from + h && f.bottom > from).reduce((m, f) => Math.max(m, f.reach), 0);
      placed.push({ page: pageIndex, left: onLeft, top: from, bottom: from + h + distB, reach: wanted + w + inner });
      // an object that starts within the first line wraps it too, as in Word. Not when it is stacked beside another float:
      // with an outline of its own the browser forgets the floats further out and the text would run over them
      const shape = top > 24 && !used ? `;shape-outside:inset(${n(Math.max(0, top - distT))} 0 0 0) margin-box` : '';
      const margin = onLeft ? `${n(top)} ${n(inner)} ${n(distB)} ${n(wanted - used)}` : `${n(top)} ${n(wanted - used)} ${n(distB)} ${n(inner)}`;
      rules.push(`${sel}{display:block!important;float:${side}!important;margin:${margin}!important${shape}}`);
    }
    return true;
  });
  return rules.join('\n');
}
