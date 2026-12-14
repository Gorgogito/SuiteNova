import { clrCss, knownTableStyle, styleFill, styleLn, textContext, tableStyleFor, type Clr, type Fill, type ListStyle, type Ln, type TableEl, type TableStyleDef, type TableStylePart, type TextContext } from '@suitenova/slides-core';
import type { CSSProperties } from 'react';
import { xfOf, type CanvasCtx } from './SlideCanvas';
import { withPh } from './paint';
import { TextView } from './TextView';

/** "Medium Style 2 – Accent 1", the style PowerPoint gives new tables, used when a table names a style the file does not define. */
export const mediumStyle = (accent: string): TableStyleDef => tableStyleFor('medium2', Number(accent.replace('accent', '')) || 1);

const MEDIUM2: Record<string, string> = { accent1: '{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}', accent2: '{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}', accent3: '{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}', accent4: '{00A15C55-8517-42AA-B614-E9B94910E393}', accent5: '{7DF18680-E054-41AD-8BC1-D1AEF772440D}', accent6: '{93296810-A885-4BE3-A3E7-6D5BEEA58F35}' };
const NO_STYLE: TableStyleDef = { id: 'none', name: 'Sin estilo' };

export function styleOf(ctx: CanvasCtx, el: TableEl): TableStyleDef {
  const id = el.styleId ?? ctx.deck.defaultTableStyle;
  const found = ctx.deck.tableStyles?.find((s) => s.id === id);
  if (found) return found;
  const own = knownTableStyle(id);
  if (own) return own;
  if (id === '{2D5ABB26-0587-4C30-8999-92F81FD0307C}' || id === '{5940675A-B579-460E-94D1-54222C63F5DA}') return NO_STYLE;
  const accent = Object.entries(MEDIUM2).find(([, g]) => g === id)?.[0] ?? 'accent1';
  return mediumStyle(accent);
}

export function parts(style: TableStyleDef, el: TableEl, r: number, c: number, rows: number, cols: number): TableStylePart[] {
  const out: TableStylePart[] = [];
  if (style.wholeTbl) out.push(style.wholeTbl);
  const body0 = el.firstRow ? 1 : 0;
  if (el.bandRow && r >= body0) {
    const band = (r - body0) % 2 === 0 ? style.band1H : style.band2H;
    if (band) out.push(band);
  }
  if (el.bandCol) {
    const c0 = el.firstCol ? 1 : 0;
    if (c >= c0) {
      const band = (c - c0) % 2 === 0 ? style.band1V : style.band2V;
      if (band) out.push(band);
    }
  }
  if (el.firstCol && c === 0 && style.firstCol) out.push(style.firstCol);
  if (el.lastCol && c === cols - 1 && style.lastCol) out.push(style.lastCol);
  if (el.firstRow && r === 0 && style.firstRow) out.push(style.firstRow);
  if (el.lastRow && r === rows - 1 && style.lastRow) out.push(style.lastRow);
  if (el.firstRow && r === 0 && el.firstCol && c === 0 && style.nwCell) out.push(style.nwCell);
  if (el.firstRow && r === 0 && el.lastCol && c === cols - 1 && style.neCell) out.push(style.neCell);
  if (el.lastRow && r === rows - 1 && el.firstCol && c === 0 && style.swCell) out.push(style.swCell);
  if (el.lastRow && r === rows - 1 && el.lastCol && c === cols - 1 && style.seCell) out.push(style.seCell);
  return out;
}

type EdgeKey = 'l' | 'r' | 't' | 'b' | 'insideH' | 'insideV';
type Edge = { ln: Ln; ph?: Clr };

/** A fill as a CSS background; `ph` is the colour a theme fill stands for. */
function fillCss(f: Fill | undefined, env: CanvasCtx['env'], ph?: Clr): string | undefined {
  const cc = withPh(env.cc, { c: ph });
  if (f?.t === 'solid') return clrCss(f.c, cc);
  if (f?.t === 'grad') return `linear-gradient(${(f.lin?.ang ?? 90) + 90}deg,${[...f.stops].sort((a, b) => a.pos - b.pos).map((s) => `${clrCss(s.c, cc)} ${s.pos / 1000}%`).join(',')})`;
  return undefined;
}

/** How the cells of a table look: fill, borders (table style first, the cell's own on top) and the text context. */
export function tableLook(ctx: CanvasCtx, el: TableEl) {
  const { deck, env } = ctx;
  const style = styleOf(ctx, el);
  const rows = el.rows.length;
  const cols = el.cols.length;
  const dummy = { kind: 'shape' as const, id: el.id };
  const baseTc = textContext(deck, ctx.chain, dummy, false);
  const cellCss = (e: Edge | undefined): string | undefined => {
    const ln = e?.ln;
    if (!ln || !ln.fill || ln.fill.t === 'none') return undefined;
    if (ln.fill.t !== 'solid') return undefined;
    return `${Math.max(0.5, ln.w ?? 0.75)}px solid ${clrCss(ln.fill.c, withPh(env.cc, { c: e.ph }))}`;
  };
  return (r: number, c: number): { td: CSSProperties; tc: TextContext; bg?: string } => {
    const cell = el.rows[r]!.cells[c]!;
    const ps = parts(style, el, r, c, rows, cols);
    let fill: Fill | undefined;
    let fillPh: Clr | undefined;
    let rPr: Record<string, unknown> = {};
    const borders: { l?: Edge; r?: Edge; t?: Edge; b?: Edge } = {};
    // a merged cell reaches the table's edge through its far side
    const first = c === 0;
    const last = c + (cell.gridSpan ?? 1) - 1 === cols - 1;
    const top = r === 0;
    const bottom = r + (cell.rowSpan ?? 1) - 1 === rows - 1;
    for (const p of ps) {
      const themed = styleFill(ctx.chain.theme, p.fillRef);
      if (themed) {
        fill = themed.fill;
        fillPh = themed.c?.c;
      }
      if (p.fill) {
        fill = p.fill;
        fillPh = undefined;
      }
      if (p.rPr) rPr = { ...rPr, ...p.rPr };
      const edge = (k: EdgeKey): Edge | undefined => {
        const own = p.ln?.[k];
        if (own) return { ln: own };
        const ref = p.lnRef?.[k];
        const ln = styleLn(ctx.chain.theme, ref);
        return ln ? { ln, ph: ref?.c } : undefined;
      };
      const l = edge('l');
      const right = edge('r');
      const t = edge('t');
      const bt = edge('b');
      const iv = edge('insideV');
      const ih = edge('insideH');
      if (l && first) borders.l = l;
      if (right && last) borders.r = right;
      if (t && top) borders.t = t;
      if (bt && bottom) borders.b = bt;
      if (iv) {
        if (!first) borders.l = iv;
        if (!last) borders.r = iv;
      }
      if (ih) {
        if (!top) borders.t = ih;
        if (!bottom) borders.b = ih;
      }
      // a part that gives its own edge (header's bottom, last row's top)
      if (bt && !bottom && !ih) borders.b = bt;
      if (t && !top && !ih) borders.t = t;
    }
    if (cell.fill) {
      fill = cell.fill;
      fillPh = undefined;
    }
    if (cell.lnL) borders.l = { ln: cell.lnL };
    if (cell.lnR) borders.r = { ln: cell.lnR };
    if (cell.lnT) borders.t = { ln: cell.lnT };
    if (cell.lnB) borders.b = { ln: cell.lnB };
    const tc: TextContext = { ...baseTc, lists: [...baseTc.lists, { def: { rPr: rPr as never } } as ListStyle, cell.text?.lst], body: cell.text?.body ?? {} };
    const bg = fillCss(fill, env, fillPh);
    const td: CSSProperties = {
      background: bg,
      borderLeft: cellCss(borders.l),
      borderRight: cellCss(borders.r),
      borderTop: cellCss(borders.t),
      borderBottom: cellCss(borders.b),
      padding: `${cell.marT ?? 3.6}px ${cell.marR ?? 7.2}px ${cell.marB ?? 3.6}px ${cell.marL ?? 7.2}px`,
      verticalAlign: cell.anchor === 'ctr' ? 'middle' : cell.anchor === 'b' ? 'bottom' : 'top',
      overflow: 'hidden',
      wordBreak: 'break-word',
    };
    return { td, tc, bg };
  };
}

export function TableView({ el, ctx }: { el: TableEl; ctx: CanvasCtx }) {
  const { env } = ctx;
  const x = xfOf(ctx, el);
  const width = el.cols.reduce((a, b) => a + b, 0);
  const look = tableLook(ctx, el);
  // the seams between cells (fractional borders) show the table's own colour, not what is behind it
  const style = styleOf(ctx, el);
  const wf = style.wholeTbl?.fill;
  const themedBg = styleFill(ctx.chain.theme, style.tblBg?.fillRef);
  const under = style.tblBg?.fill ? fillCss(style.tblBg.fill, env) : themedBg ? fillCss(themedBg.fill, env, themedBg.c?.c) : undefined;
  const seam = under ?? (wf && wf.t === 'solid' ? clrCss(wf.c, env.cc) : undefined);
  const ec = ctx.editingCell && ctx.editingCell.id === el.id ? ctx.editingCell : null;
  return (
    <div className="sl-el sl-table" data-id={el.id} style={{ position: 'absolute', left: x.x, top: x.y, width }}>
      <table style={{ borderCollapse: 'collapse', tableLayout: 'fixed', width, borderSpacing: 0, background: seam }}>
        <colgroup>
          {el.cols.map((w, i) => (
            <col key={i} style={{ width: w }} />
          ))}
        </colgroup>
        <tbody>
          {el.rows.map((row, r) => (
            <tr key={r} data-r={r} style={{ height: row.h }}>
              {row.cells.map((cell, c) => {
                if (cell.hMerge || cell.vMerge) return null;
                const { td, tc } = look(r, c);
                const hide = !!ec && ec.r === r && ec.c === c;
                return (
                  <td key={c} data-r={r} data-c={c} colSpan={cell.gridSpan} rowSpan={cell.rowSpan} style={td}>
                    {cell.text && (hide ? <div style={{ visibility: 'hidden' }}><TextView tb={cell.text} tc={tc} env={env} /></div> : <TextView tb={cell.text} tc={tc} env={env} />)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
