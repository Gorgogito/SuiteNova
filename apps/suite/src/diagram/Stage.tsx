import { t } from '@suitenova/core-ui';
import {
  boundsOf, centerOf, connectorRender, hitContainerFrame, laneBoxes, withMembers, expandSelection, rotateBlock, scaleShapes, topGroupId, visibleConnectors, visibleShapes, drawnShapes, contentBounds, cornersOf, hitConnector, hitShape, isGlued, newConnector, normalizeAngle, portsOf, resizeShape, resolveEnd, referencePoint, rotatePoint, shapeRender, shapesInRect, snap, unionRects, updateConnectors, updateShapes,
  type Connector, type End, type Handle, type Page, type Point, type Shape, type TextRun,
} from '@suitenova/diagram-core';
import { addGuide, distToPolyline, insertIntoConnector, jumpPaths, moveGuide, moveSegment, quickShapes, routeOf, snapBox, stencilOf, type Side, type SnapLine } from '@suitenova/diagram-core';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { DiagramCtl } from './ctl';
import { Ruler, type View } from './Rulers';
import { StencilThumb } from './StencilPanel';
import { TextEditor } from './TextEditor';
import { masterOfGallery } from './galleries';
import { backgroundChain, fromUnit, paperOf, type DrawnGradient, type FieldContext } from '@suitenova/diagram-core';

const MARGIN = 160;
const HANDLES: [Handle, number, number][] = [
  ['nw', 0, 0], ['n', 0.5, 0], ['ne', 1, 0], ['e', 1, 0.5], ['se', 1, 1], ['s', 0.5, 1], ['sw', 0, 1], ['w', 0, 0.5],
];
const CURSOR: Record<Handle, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize' };

type Gesture =
  | { k: 'move'; start: Point; ids: string[]; conns: string[]; primary: Shape | null; moved: boolean; sub: string | null; into?: string | null }
  | { k: 'segment'; id: string; index: number; start: Point; points: Point[]; moved: boolean }
  | { k: 'label'; id: string; start: Point; at: Point; moved: boolean }
  | { k: 'lanegrip'; pool: string; lane: string }
  | { k: 'block'; mode: 'resize' | 'rotate'; handle?: Handle; ids: string[]; box: { x: number; y: number; w: number; h: number }; a0: number }
  | { k: 'resize'; id: string; handle: Handle }
  | { k: 'rotate'; id: string }
  | { k: 'marquee'; start: Point; additive: boolean; base: { s: string[]; c: string[] } }
  | { k: 'connect'; from: End; start: Point; sourceShape: string | null }
  | { k: 'endpoint'; id: string; which: 'from' | 'to' }
  | { k: 'pan'; x: number; y: number; left: number; top: number }
  | { k: 'guide'; id: string; axis: 'x' | 'y'; fresh: boolean; moved: boolean };

/** What a menu opened with the secondary button is about. */
export interface MenuTarget {
  kind: 'shape' | 'connector' | 'canvas' | 'guide';
  id?: string;
  /** Where on the page (to paste there). */
  point: Point;
}

/** Where each arrow of the automatic connection sits: a side of the box and how it points. */
const SIDES: [Side, number, number, number][] = [
  ['n', 0.5, 0, -90],
  ['e', 1, 0.5, 0],
  ['s', 0.5, 1, 90],
  ['w', 0, 0.5, 180],
];

/** A key that writes a character (typing on a selected shape starts writing in it). */
const writes = (e: React.KeyboardEvent): boolean => {
  const graph = e.getModifierState?.('AltGraph');
  if ((e.ctrlKey || e.metaKey || e.altKey) && !graph) return false;
  return e.key === 'Dead' || ([...e.key].length === 1 && e.key !== ' ');
};

const TextView = ({ run }: { run: TextRun }) => (
  <text
    fontFamily={`${run.font.family}, sans-serif`}
    fontSize={run.font.size}
    fill={run.font.color}
    textAnchor={run.anchor}
    fontWeight={run.font.bold ? 700 : undefined}
    fontStyle={run.font.italic ? 'italic' : undefined}
    textDecoration={run.font.underline ? 'underline' : undefined}
    transform={run.rotate ? `rotate(${run.rotate.deg} ${run.rotate.cx} ${run.rotate.cy})` : undefined}
    style={{ userSelect: 'none' }}
  >
    {run.lines.map((l, i) => (
      <tspan key={i} x={l.x} y={l.y}>
        {l.text || ' '}
      </tspan>
    ))}
  </text>
);

/** The `<defs>` of a shaded fill, kept with its shape. */
const Shading = ({ g }: { g: DrawnGradient }) => {
  const stops = (
    <>
      <stop offset="0" stopColor={g.from} />
      <stop offset="1" stopColor={g.to} />
    </>
  );
  return (
    <defs>
      {g.radial ? (
        <radialGradient id={g.id} gradientUnits="userSpaceOnUse" cx={g.radial.cx} cy={g.radial.cy} r={g.radial.r}>
          {stops}
        </radialGradient>
      ) : (
        <linearGradient id={g.id} gradientUnits="userSpaceOnUse" {...g.linear!}>
          {stops}
        </linearGradient>
      )}
    </defs>
  );
};

const ShapeView = memo(function ShapeView({ shape, fields }: { shape: Shape; fields: FieldContext }) {
  const r = shapeRender(shape, fields);
  return (
    <g data-shape-id={shape.id} data-stencil={shape.stencil} transform={r.transform} opacity={r.opacity < 1 ? r.opacity : undefined} filter={r.shadow ? 'url(#dg-shadow)' : undefined}>
      {r.gradient && <Shading g={r.gradient} />}
      <g transform={r.flip || undefined}>
        {r.image && <image href={r.image.href} x={0} y={0} width={r.image.w} height={r.image.h} preserveAspectRatio={r.image.par} pointerEvents="none" role="img" aria-label={r.image.alt || undefined} />}
        {r.paths.map((p, i) => (
          <path key={i} d={p.d} fillRule={p.evenOdd ? 'evenodd' : undefined} fill={p.fill} stroke={p.stroke} strokeWidth={p.strokeWidth} strokeDasharray={p.dasharray} strokeLinejoin="round" />
        ))}
      </g>
      {r.texts.map((tx, i) => (
        <TextView key={i} run={tx} />
      ))}
      {r.caption && <TextView run={r.caption} />}
      {shape.link && (
        <g className="dg-linkbadge" transform={`translate(${shape.w - 14} -4)`} pointerEvents="none">
          <circle cx="7" cy="7" r="7" fill="#0f6cbd" />
          <path d="M4.5 7h5M6 5H5a2 2 0 0 0 0 4h1M8 5h1a2 2 0 0 1 0 4H8" stroke="#fff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
        </g>
      )}
    </g>
  );
});

const ConnectorView = memo(
  function ConnectorView({ c, page, d, fields, paper }: { c: Connector; page: Page; d: string; fields: FieldContext; paper: string }) {
    const r = connectorRender(c, page, fields);
    return (
      <g data-connector-id={c.id}>
        <path d={d} fill="none" stroke={r.stroke} strokeWidth={r.strokeWidth} strokeDasharray={r.dasharray} strokeLinejoin="round" />
        {r.arrows.map((a, i) => (
          <path key={i} d={a.d} fill={a.fill ? r.stroke : paper} stroke={r.stroke} strokeWidth={r.strokeWidth} strokeLinejoin="round" />
        ))}
        {r.label && (
          <>
            <rect x={r.label.box.x} y={r.label.box.y} width={r.label.box.w} height={r.label.box.h} fill={paper} />
            <TextView run={r.label.run} />
          </>
        )}
      </g>
    );
  },
  // the path says all of the route: it also changes with the shapes in the way and the lines it crosses
  (p, n) => p.c === n.c && p.d === n.d && p.paper === n.paper && p.fields === n.fields,
);

/** A background page, drawn behind and out of reach. */
const Behind = memo(function Behind({ page, fields, paper }: { page: Page; fields: FieldContext; paper: string }) {
  const hops = jumpPaths(page);
  const drawn = drawnShapes(page);
  return (
    <g data-background={page.id}>
      {drawn.shapes.map((s) => (
        <ShapeView key={s.id} shape={s} fields={fields} />
      ))}
      {visibleConnectors(page).map((c) => (
        <ConnectorView key={c.id} c={c} page={page} d={hops.get(c.id) ?? routeOf(c, page).d} fields={fields} paper={paper} />
      ))}
      {drawn.marks.map((s) => (
        <ShapeView key={s.id} shape={s} fields={fields} />
      ))}
    </g>
  );
});

/** A connector label shows where it can be grabbed; a short stretch has no handle. */
const MIN_STRETCH = 14;

export function Stage({ ctl, onMenu }: { ctl: DiagramCtl; onMenu?: (at: { x: number; y: number }, target: MenuTarget) => void }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const scroller = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const g = useRef<Gesture | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [rubber, setRubber] = useState<{ a: Point; b: Point; target: { shape: string; port: number | 'auto' } | null } | null>(null);
  const [snapLines, setSnapLines] = useState<SnapLine[]>([]);
  const [space, setSpace] = useState(false);
  /** The connector a shape being dragged over it would split. */
  const [insertAt, setInsertAt] = useState<string | null>(null);
  const [quick, setQuick] = useState<{ shape: string; side: Side } | null>(null);
  // where the pointer is, on the rulers: moved by hand so that the canvas is not drawn again at every move
  const markH = useRef<HTMLDivElement>(null);
  const markV = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState({ left: 0, top: 0, width: 0, height: 0 });

  const page = ctl.page;
  const scale = ctl.zoom / 100;
  const content = contentBounds(page);
  const drawn = drawnShapes(page);
  const ext = unionRects([{ x: 0, y: 0, w: page.width, h: page.height }, ...(content ? [content] : [])])!;
  const ox = Math.min(0, ext.x) - MARGIN;
  const oy = Math.min(0, ext.y) - MARGIN;
  const ew = Math.max(page.width, ext.x + ext.w) - ox + MARGIN;
  const eh = Math.max(page.height, ext.y + ext.h) - oy + MARGIN;

  const toPage = (e: { clientX: number; clientY: number }): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: ox + (e.clientX - r.left) / scale, y: oy + (e.clientY - r.top) / scale };
  };

  // ---- hit testing
  /** The shape under a point. Shapes of hidden layers are never found; those of locked layers only when `any` (to glue connectors to them). */
  const shapeAt = (p: Point, margin = 0, any = false): Shape | null => {
    for (let i = page.shapes.length - 1; i >= 0; i--) {
      const sh = page.shapes[i]!;
      if (!(any ? isVisibleItem(sh) : ctl.canSelect(sh))) continue;
      if (sh.container ? hitContainerFrame(sh, p, margin) : hitShape(sh, p, margin)) return sh;
    }
    return null;
  };
  const isVisibleItem = (it: { layer?: string }) => visibleShapes({ ...page, shapes: [it as Shape] }).length === 1;
  const connectorAt = (p: Point): Connector | null => {
    for (let i = page.connectors.length - 1; i >= 0; i--) if (ctl.canSelect(page.connectors[i]!) && hitConnector(page.connectors[i]!, page, p, 6 / scale)) return page.connectors[i]!;
    return null;
  };
  /** The connector whose label is under a point. */
  const labelUnder = (p: Point): Connector | null => {
    for (let i = page.connectors.length - 1; i >= 0; i--) {
      const c = page.connectors[i]!;
      if (!c.text.trim() || !ctl.canSelect(c)) continue;
      const b = connectorRender(c, page, ctl.fields()).label?.box;
      if (b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return c;
    }
    return null;
  };
  /** The connector near the middle of a shape, which it would split if it were let go there. */
  const splitBy = (on: Page, centre: Point): string | null => {
    for (let i = on.connectors.length - 1; i >= 0; i--) {
      const c = on.connectors[i]!;
      if (ctl.canSelect(c) && distToPolyline(centre, routeOf(c, on).points) <= 10 / scale) return c.id;
    }
    return null;
  };
  /** The glue target under the pointer: a port when close to one, else "auto" on the shape under it. */
  const targetAt = (p: Point, exclude?: string): { shape: string; port: number | 'auto' } | null => {
    const s = shapeAt(p, 6 / scale, true);
    if (!s || s.id === exclude) return null;
    let best: { i: number; d: number } | null = null;
    for (const port of portsOf(s)) {
      const d = Math.hypot(port.point.x - p.x, port.point.y - p.y);
      if (d <= 14 / scale && (!best || d < best.d)) best = { i: port.index, d };
    }
    return { shape: s.id, port: best ? best.i : 'auto' };
  };
  const gridStep = (e: { altKey: boolean }) => (ctl.snapToGrid && !e.altKey ? page.grid : 0);

  // ---- pointer handling
  /** A guide pulled out of a ruler: it follows the pointer until it is let go. */
  const pullGuide = (axis: 'x' | 'y', e: React.PointerEvent) => {
    if (ctl.editing) return;
    if (!ctl.options.guides) ctl.setOption('guides', true);
    scroller.current?.focus({ preventScroll: true });
    svgRef.current!.setPointerCapture(e.pointerId);
    g.current = { k: 'guide', id: `new-${Date.now().toString(36)}`, axis, fresh: true, moved: false };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (ctl.editing) return;
    // the middle button, or the space bar held, drag the drawing around
    if (e.button === 1 || (e.button === 0 && space)) {
      e.preventDefault();
      const sc = scroller.current!;
      svgRef.current!.setPointerCapture(e.pointerId);
      g.current = { k: 'pan', x: e.clientX, y: e.clientY, left: sc.scrollLeft, top: sc.scrollTop };
      return;
    }
    if (e.button !== 0) return;
    scroller.current?.focus({ preventScroll: true });
    const p = toPage(e);
    const el = e.target as Element;

    const auto = el.getAttribute('data-auto') as Side | null;
    if (auto) {
      ctl.autoConnectFrom(el.getAttribute('data-auto-for')!, auto, null);
      setQuick(null);
      setHover(null);
      return;
    }
    svgRef.current!.setPointerCapture(e.pointerId);

    if (ctl.painter) {
      const c = connectorAt(p);
      const s = c ? null : shapeAt(p);
      if (c) ctl.paint([], [c.id]);
      else if (s) ctl.paint(expandSelection(page, [s.id]).filter((id) => ctl.canSelect(page.shapes.find((x) => x.id === id)!)), []);
      else if (!ctl.painter.sticky) ctl.stopPainter();
      return;
    }
    const guide = el.getAttribute('data-guide');
    if (guide) {
      ctl.setSelection([], []);
      ctl.selGuide = guide;
      ctl.touch();
      g.current = { k: 'guide', id: guide, axis: el.getAttribute('data-guide-axis') as 'x' | 'y', fresh: false, moved: false };
      return;
    }
    ctl.selGuide = null;

    const portShape = el.getAttribute('data-port-shape');
    if (portShape) {
      const idx = Number(el.getAttribute('data-port-index'));
      const s = page.shapes.find((x) => x.id === portShape)!;
      g.current = { k: 'connect', from: { shape: portShape, port: idx }, start: portsOf(s)[idx]!.point, sourceShape: portShape };
      setRubber({ a: portsOf(s)[idx]!.point, b: p, target: null });
      return;
    }
    const gripLane = el.getAttribute('data-lane-grip');
    if (gripLane) {
      g.current = { k: 'lanegrip', pool: el.getAttribute('data-lane-pool')!, lane: gripLane };
      return;
    }
    const act = el.closest('[data-lane-act]');
    if (act) {
      ctl.activeLane = { pool: act.getAttribute('data-lane-pool')!, lane: act.getAttribute('data-lane')! };
      if (act.getAttribute('data-lane-act') === 'add') ctl.addLaneAfter();
      else ctl.removeActiveLane();
      return;
    }
    const bh = el.getAttribute('data-bhandle') as Handle | null;
    if (bh || el.getAttribute('data-brotate')) {
      const sel = ctl.selectedShapes();
      const box = unionRects(sel.map(boundsOf))!;
      const c = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
      g.current = { k: 'block', mode: bh ? 'resize' : 'rotate', handle: bh ?? undefined, ids: sel.map((x) => x.id), box, a0: Math.atan2(p.y - c.y, p.x - c.x) };
      return;
    }
    const handle = el.getAttribute('data-handle') as Handle | null;
    if (handle) {
      g.current = { k: 'resize', id: el.getAttribute('data-handle-for')!, handle };
      return;
    }
    if (el.getAttribute('data-rotate')) {
      g.current = { k: 'rotate', id: el.getAttribute('data-rotate')! };
      return;
    }
    const stretch = el.getAttribute('data-segment');
    if (stretch !== null) {
      const c = page.connectors.find((x) => x.id === el.getAttribute('data-segment-for'));
      if (c) g.current = { k: 'segment', id: c.id, index: Number(stretch), start: p, points: routeOf(c, page).points, moved: false };
      return;
    }
    const endpoint = el.getAttribute('data-endpoint') as 'from' | 'to' | null;
    if (endpoint) {
      g.current = { k: 'endpoint', id: el.getAttribute('data-endpoint-for')!, which: endpoint };
      return;
    }

    const additive = (e.shiftKey || e.ctrlKey || e.metaKey) && !(shapeAt(p)?.link && (e.ctrlKey || e.metaKey));
    if (ctl.tool === 'connector') {
      const s = shapeAt(p, 0, true);
      const t0 = s ? targetAt(p) : null;
      const from: End = t0 ? { shape: t0.shape, port: t0.port } : { x: snap(p.x, gridStep(e)), y: snap(p.y, gridStep(e)) };
      const startPt = s && t0 ? resolveEnd(from, page, p).point : (from as Point);
      g.current = { k: 'connect', from, start: startPt, sourceShape: s?.id ?? null };
      setRubber({ a: startPt, b: p, target: null });
      return;
    }

    const label = labelUnder(p);
    const c = label ?? connectorAt(p);
    const s = shapeAt(p);
    // connectors lie above shapes, so they win where both are under the pointer
    if (label && !additive) {
      if (!ctl.selConnectors.includes(label.id) || ctl.selShapes.length) ctl.setSelection([], [label.id]);
      g.current = { k: 'label', id: label.id, start: p, at: label.labelOffset ?? { x: 0, y: 0 }, moved: false };
      return;
    }
    if (c) {
      if (additive) ctl.toggle('connector', c.id);
      else if (!ctl.selConnectors.includes(c.id) || ctl.selShapes.length) ctl.setSelection([], [c.id]);
      g.current = { k: 'move', start: p, ids: [], conns: [c.id], primary: null, moved: false, sub: null };
      return;
    }
    if (s && s.link && (e.ctrlKey || e.metaKey)) {
      ctl.openLinkHandler?.(s);
      return;
    }
    if (s?.container?.kind === 'pool') {
      const lb = laneBoxes(s).find((l) => p.x >= l.rect.x && p.x <= l.rect.x + l.rect.w && p.y >= l.rect.y && p.y <= l.rect.y + l.rect.h);
      if (lb) ctl.activeLane = { pool: s.id, lane: lb.lane.id };
    }
    if (s) {
      const members = topGroupId(page, s) ? expandSelection(page, [s.id]).filter((id) => ctl.canSelect(page.shapes.find((x) => x.id === id)!)) : [s.id];
      const wholeSelected = members.every((id) => ctl.selShapes.includes(id));
      let sub: string | null = null;
      if (additive) {
        // Shift/Ctrl adds or removes the whole group
        const next = wholeSelected ? ctl.selShapes.filter((id) => !members.includes(id)) : [...new Set([...ctl.selShapes, ...members])];
        ctl.setSelection(next, ctl.selConnectors);
      } else if (!wholeSelected) ctl.setSelection(members, []);
      else if (members.length > 1 && ctl.selShapes.length === members.length) sub = s.id;
      const ids = withMembers(page, ctl.selShapes.includes(s.id) ? ctl.selShapes : [s.id]);
      g.current = { k: 'move', start: p, ids, conns: ctl.selConnectors, primary: s, moved: false, sub };
      return;
    }
    if (!additive) ctl.clearSelection();
    g.current = { k: 'marquee', start: p, additive, base: { s: ctl.selShapes, c: ctl.selConnectors } };
  };

  /** A group is picked by a marquee only when all of it is inside. */
  const wholeGroupsOnly = (ids: string[]): string[] => ids.filter((id) => {
    const sh = page.shapes.find((x) => x.id === id)!;
    const t = topGroupId(page, sh);
    return !t || expandSelection(page, [id]).every((m) => ids.includes(m));
  });

  const showPointer = (p: Point | null) => {
    for (const [ref, axis] of [[markH, 'x'], [markV, 'y']] as const) {
      const el = ref.current;
      if (!el) continue;
      el.style.display = p ? '' : 'none';
      if (!p) continue;
      const at = axis === 'x' ? (p.x - ox) * scale - seen.left : (p.y - oy) * scale - seen.top;
      el.style.transform = axis === 'x' ? `translateX(${at}px)` : `translateY(${at}px)`;
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const p = toPage(e);
    // dragging on a crowded page, moving the mark of the rulers makes every frame slower: it rests until the end
    showPointer(g.current && page.shapes.length > 200 ? null : p);
    const cur = g.current;
    if (!cur) {
      const el = e.target as Element;
      const auto = el.getAttribute('data-auto') as Side | null;
      if (auto) {
        const shape = el.getAttribute('data-auto-for')!;
        if (quick?.shape !== shape || quick.side !== auto) setQuick({ shape, side: auto });
        return;
      }
      if (quick) setQuick(null);
      const s = shapeAt(p);
      if (s) {
        if (s.id !== hover) setHover(s.id);
        return;
      }
      // the arrows of the automatic connection sit just outside: the shape stays while the pointer goes to them
      const held = hover ? page.shapes.find((x) => x.id === hover) : undefined;
      const b = held && boundsOf(held);
      const m = 26 / scale;
      if (b && p.x >= b.x - m && p.x <= b.x + b.w + m && p.y >= b.y - m && p.y <= b.y + b.h + m) return;
      if (hover !== null) setHover(null);
      return;
    }
    if (cur.k === 'pan') {
      scroller.current!.scrollLeft = cur.left - (e.clientX - cur.x);
      scroller.current!.scrollTop = cur.top - (e.clientY - cur.y);
      return;
    }
    const base = ctl.basePage;
    const step = gridStep(e);
    if (cur.k === 'guide') {
      cur.moved = true;
      const pos = snap(cur.axis === 'x' ? p.x : p.y, step);
      ctl.previewWith((pg) => {
        if (!cur.fresh) return moveGuide(pg, cur.id, pos);
        const r = addGuide(pg, cur.axis, pos);
        return { ...r.page, guides: r.page.guides!.map((x) => (x.id === r.guide.id ? { ...x, id: cur.id } : x)) };
      });
      return;
    }
    if (cur.k === 'segment') {
      if (!cur.moved && Math.hypot(p.x - cur.start.x, p.y - cur.start.y) * scale < 3) return;
      cur.moved = true;
      const bends = moveSegment(cur.points, cur.index, { x: snap(p.x, step), y: snap(p.y, step) });
      ctl.previewWith((pg) => updateConnectors(pg, [cur.id], { bends: bends.length ? bends : undefined }));
    } else if (cur.k === 'label') {
      if (!cur.moved && Math.hypot(p.x - cur.start.x, p.y - cur.start.y) * scale < 4) return;
      cur.moved = true;
      const off = { x: Math.round(cur.at.x + p.x - cur.start.x), y: Math.round(cur.at.y + p.y - cur.start.y) };
      // let go near the middle of the line, the label goes back to it
      ctl.previewWith((pg) => updateConnectors(pg, [cur.id], { labelOffset: Math.hypot(off.x, off.y) * scale < 6 ? undefined : off }));
    } else if (cur.k === 'move') {
      const dx0 = p.x - cur.start.x;
      const dy0 = p.y - cur.start.y;
      if (!cur.moved && Math.hypot(dx0, dy0) * scale < 4) return;
      cur.moved = true;
      let dx = dx0;
      let dy = dy0;
      if (step && cur.primary) {
        dx = snap(cur.primary.x + dx0, step) - cur.primary.x;
        dy = snap(cur.primary.y + dy0, step) - cur.primary.y;
      }
      // lining up with other shapes or with a guide wins over the grid, on the axis where something is near
      const chosen = new Set(cur.ids);
      const moving = base.shapes.filter((s) => chosen.has(s.id) && !ctl.isFrozen(s));
      const box = unionRects(moving.map(boundsOf));
      const others = ctl.options.smartGuides ? visibleShapes(base).filter((s) => !chosen.has(s.id)).map(boundsOf) : [];
      const guides = ctl.options.guides ? (base.guides ?? []) : [];
      let lines: SnapLine[] = [];
      if (box && !e.altKey && (others.length || guides.length)) {
        const near = snapBox({ ...box, x: box.x + dx0, y: box.y + dy0 }, others, guides, 6 / scale);
        if (near.dx !== null) dx = dx0 + near.dx;
        if (near.dy !== null) dy = dy0 + near.dy;
        lines = snapBox({ ...box, x: box.x + dx, y: box.y + dy }, others, guides, 0.5).lines;
      }
      setSnapLines(lines);
      // a single shape with no lines of its own, let go on a connector, goes into it
      const lone = cur.ids.length === 1 && !cur.conns.length ? moving[0] : undefined;
      const free = lone && !lone.container && !base.connectors.some((c) => [c.from, c.to].some((e) => isGlued(e) && e.shape === lone.id));
      cur.into = free ? splitBy(base, { x: lone.x + dx + lone.w / 2, y: lone.y + dy + lone.h / 2 }) : null;
      setInsertAt(cur.into);
      ctl.previewWith((pg) => {
        const moved = pg.shapes.map((s) => (cur.ids.includes(s.id) && !ctl.isFrozen(s) ? { ...s, x: s.x + dx, y: s.y + dy } : s));
        let q: Page = { ...pg, shapes: moved };
        const free = cur.conns;
        if (free.length) q = updateConnectors(q, free, (c) => ({ from: isGlued(c.from) ? c.from : { x: c.from.x + dx, y: c.from.y + dy }, to: isGlued(c.to) ? c.to : { x: c.to.x + dx, y: c.to.y + dy } }));
        return q;
      });
    } else if (cur.k === 'resize') {
      const s = base.shapes.find((x) => x.id === cur.id);
      if (!s || ctl.isFrozen(s)) return;
      const corner = cur.handle.length === 2;
      const next = resizeShape(s, cur.handle, p, { keepAspect: e.shiftKey && corner, grid: step, fromCenter: e.altKey });
      ctl.previewWith((pg) => ({ ...pg, shapes: pg.shapes.map((x) => (x.id === s.id ? next : x)) }));
    } else if (cur.k === 'rotate') {
      const s = base.shapes.find((x) => x.id === cur.id);
      if (!s || ctl.isFrozen(s)) return;
      const c = centerOf(s);
      let deg = (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI + 90;
      deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
      ctl.previewWith((pg) => updateShapes(pg, [s.id], { rot: normalizeAngle(deg) }));
    } else if (cur.k === 'lanegrip') {
      const pool = base.shapes.find((x) => x.id === cur.pool);
      const lb = pool && laneBoxes(pool).find((l) => l.lane.id === cur.lane);
      if (!pool || !lb) return;
      const horizontal = (pool.container!.dir ?? 'h') === 'h';
      ctl.setLaneSize(cur.pool, cur.lane, Math.max(60, snap(horizontal ? p.y - lb.rect.y : p.x - lb.rect.x, step)), true);
    } else if (cur.k === 'block') {
      const b0 = cur.box;
      if (cur.mode === 'rotate') {
        const c = { x: b0.x + b0.w / 2, y: b0.y + b0.h / 2 };
        let deg = ((Math.atan2(p.y - c.y, p.x - c.x) - cur.a0) * 180) / Math.PI;
        deg = e.shiftKey ? Math.round(deg / 15) * 15 : Math.round(deg);
        ctl.previewWith(() => rotateBlock(base, cur.ids, c, deg));
      } else {
        const h = cur.handle!;
        let x0 = b0.x;
        let y0 = b0.y;
        let x1 = b0.x + b0.w;
        let y1 = b0.y + b0.h;
        const q = { x: snap(p.x, step), y: snap(p.y, step) };
        if (h.includes('w')) x0 = Math.min(q.x, x1 - 8);
        if (h.includes('e')) x1 = Math.max(q.x, x0 + 8);
        if (h.includes('n')) y0 = Math.min(q.y, y1 - 8);
        if (h.includes('s')) y1 = Math.max(q.y, y0 + 8);
        if (e.shiftKey && h.length === 2) {
          const k = Math.max((x1 - x0) / b0.w, (y1 - y0) / b0.h);
          if (h.includes('w')) x0 = x1 - b0.w * k;
          else x1 = x0 + b0.w * k;
          if (h.includes('n')) y0 = y1 - b0.h * k;
          else y1 = y0 + b0.h * k;
        }
        ctl.previewWith(() => scaleShapes(base, cur.ids, b0, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }));
      }
    } else if (cur.k === 'marquee') {
      setMarquee({ x: Math.min(cur.start.x, p.x), y: Math.min(cur.start.y, p.y), w: Math.abs(p.x - cur.start.x), h: Math.abs(p.y - cur.start.y) });
    } else if (cur.k === 'connect') {
      const tg = targetAt(p, cur.sourceShape ?? undefined);
      const b = tg ? resolveEnd({ shape: tg.shape, port: tg.port }, page, cur.start).point : { x: snap(p.x, step), y: snap(p.y, step) };
      setRubber({ a: cur.start, b, target: tg });
    } else if (cur.k === 'endpoint') {
      const c = base.connectors.find((x) => x.id === cur.id);
      if (!c) return;
      const tg = targetAt(p);
      const end: End = tg ? { shape: tg.shape, port: tg.port } : { x: snap(p.x, step), y: snap(p.y, step) };
      // joined somewhere else, the line chooses its way again
      ctl.previewWith((pg) => updateConnectors(pg, [c.id], { [cur.which]: end, bends: undefined }));
      setRubber(tg ? { a: p, b: p, target: tg } : null);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const cur = g.current;
    g.current = null;
    setSnapLines([]);
    setInsertAt(null);
    if (!cur) return;
    if (cur.k === 'pan') return;
    const p = toPage(e);
    const step = gridStep(e);
    if (cur.k === 'guide') {
      // let go back over its ruler, a guide is taken away
      const r = scroller.current!.getBoundingClientRect();
      const out = cur.axis === 'x' ? e.clientX < r.left : e.clientY < r.top;
      if (cur.fresh) {
        const pos = ctl.preview?.guides?.find((x) => x.id === cur.id)?.pos;
        ctl.endGesture(false);
        if (!out && cur.moved && pos !== undefined) {
          const id = ctl.addGuideAt(cur.axis, pos);
          ctl.selGuide = id;
          ctl.touch();
        }
      } else if (out && cur.moved) {
        ctl.endGesture(false);
        ctl.removeGuideById(cur.id);
      } else ctl.endGesture(cur.moved);
      return;
    }
    if (cur.k === 'segment' || cur.k === 'label') ctl.endGesture(cur.moved);
    else if (cur.k === 'move') {
      const into = cur.moved ? cur.into : null;
      ctl.endGesture(cur.moved, into ? (pg) => insertIntoConnector(pg, into, cur.ids[0]!) ?? pg : undefined);
      // a click on a member of an already selected group picks just that member
      if (!cur.moved && cur.sub) ctl.setSelection([cur.sub], []);
    } else if (cur.k === 'block' || cur.k === 'lanegrip') ctl.endGesture(true);
    else if (cur.k === 'resize' || cur.k === 'rotate' || cur.k === 'endpoint') {
      ctl.endGesture(true);
      setRubber(null);
    } else if (cur.k === 'marquee') {
      const r = marquee;
      setMarquee(null);
      if (r && (r.w > 3 || r.h > 3)) {
        const shapes = wholeGroupsOnly(shapesInRect(page, r).filter((id) => ctl.canSelect(page.shapes.find((x) => x.id === id)!)));
        const conns = page.connectors.filter((c) => ctl.canSelect(c)).filter((c) => {
          const pts = connectorRender(c, page).route.points;
          return pts.every((q) => q.x >= r.x && q.y >= r.y && q.x <= r.x + r.w && q.y <= r.y + r.h);
        }).map((c) => c.id);
        ctl.setSelection(cur.additive ? [...new Set([...cur.base.s, ...shapes])] : shapes, cur.additive ? [...new Set([...cur.base.c, ...conns])] : conns);
      }
    } else if (cur.k === 'connect') {
      setRubber(null);
      const tg = targetAt(p, cur.sourceShape ?? undefined);
      const to: End = tg ? { shape: tg.shape, port: tg.port } : { x: snap(p.x, step), y: snap(p.y, step) };
      const far = Math.hypot(p.x - cur.start.x, p.y - cur.start.y) * scale > 8;
      if (far) ctl.addConnectorBetween(cur.from, to);
    }
  };

  const onDoubleClick = (e: React.MouseEvent) => {
    const p = toPage(e);
    const c = labelUnder(p) ?? connectorAt(p);
    const hitShapeAt = c ? null : shapeAt(p);
    if (hitShapeAt?.container?.kind === 'pool') {
      const lb = laneBoxes(hitShapeAt).find((l) => p.x >= l.title.x && p.x <= l.title.x + l.title.w && p.y >= l.title.y && p.y <= l.title.y + l.title.h);
      if (lb) {
        ctl.setSelection([hitShapeAt.id], []);
        ctl.startLaneEdit(hitShapeAt.id, lb.lane.id);
        return;
      }
    }
    const id = c ? c.id : hitShapeAt?.id;
    if (!id) return;
    if (c) ctl.setSelection([], [c.id]);
    else ctl.setSelection([id], []);
    ctl.startEditing(id);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (ctl.editing || e.defaultPrevented) return;
    const only = ctl.selShapes.length === 1 && !ctl.selConnectors.length ? ctl.selShapes[0]! : ctl.selConnectors.length === 1 && !ctl.selShapes.length ? ctl.selConnectors[0]! : null;
    if (e.key === ' ') {
      e.preventDefault();
      if (!space) setSpace(true);
      return;
    }
    if (only && writes(e)) {
      const item = page.shapes.find((x) => x.id === only) ?? page.connectors.find((x) => x.id === only);
      if (item && ctl.canSelect(item) && !(item as Shape).locked) {
        // an accent typed first goes on into the editor, which opens with the text chosen
        if (e.key !== 'Dead') e.preventDefault();
        ctl.startEditing(only, e.key === 'Dead' ? null : e.key);
        return;
      }
    }
    const stepBy = e.shiftKey ? 1 : page.grid || 8;
    switch (e.key) {
      case 'Delete':
      case 'Backspace':
        if (ctl.selGuide) ctl.removeGuideById(ctl.selGuide);
        else ctl.deleteSelection();
        break;
      case 'ArrowLeft': ctl.nudge(-stepBy, 0); break;
      case 'ArrowRight': ctl.nudge(stepBy, 0); break;
      case 'ArrowUp': ctl.nudge(0, -stepBy); break;
      case 'ArrowDown': ctl.nudge(0, stepBy); break;
      case 'Enter':
      case 'F2': {
        const id = ctl.selShapes.length === 1 && !ctl.selConnectors.length ? ctl.selShapes[0] : ctl.selConnectors.length === 1 && !ctl.selShapes.length ? ctl.selConnectors[0] : null;
        if (id) ctl.startEditing(id);
        break;
      }
      case 'Escape':
        if (g.current) {
          g.current = null;
          ctl.endGesture(false);
          setRubber(null);
          setMarquee(null);
          setSnapLines([]);
          setInsertAt(null);
        } else if (ctl.painter) ctl.stopPainter();
        else if (ctl.tool !== 'select') ctl.setTool('select');
        else {
          ctl.selGuide = null;
          ctl.clearSelection();
        }
        break;
      default: return;
    }
    e.preventDefault();
  };

  const onContextMenu = (e: React.MouseEvent) => {
    if (ctl.editing || ctl.editingLane || !onMenu) return;
    e.preventDefault();
    // opened with the keyboard: at the selection
    const mouse = e.nativeEvent.button === 2;
    let client = { x: e.clientX, y: e.clientY };
    if (!mouse) {
      const first = ctl.selectedShapes()[0];
      const r = svgRef.current!.getBoundingClientRect();
      const mid = first ? centerOf(first) : ctl.selectedConnectors()[0] ? connectorRender(ctl.selectedConnectors()[0]!, page).route.mid : null;
      const sc = scroller.current!.getBoundingClientRect();
      client = mid ? { x: r.left + (mid.x - ox) * scale, y: r.top + (mid.y - oy) * scale } : { x: sc.left + sc.width / 2, y: sc.top + sc.height / 2 };
    }
    const point = toPage({ clientX: client.x, clientY: client.y });
    const guide = (e.target as Element).getAttribute('data-guide');
    if (guide && mouse) {
      ctl.setSelection([], []);
      ctl.selGuide = guide;
      ctl.touch();
      return onMenu(client, { kind: 'guide', id: guide, point });
    }
    const c = mouse ? (labelUnder(point) ?? connectorAt(point)) : (ctl.selectedShapes().length ? null : (ctl.selectedConnectors()[0] ?? null));
    const sh = c ? null : mouse ? shapeAt(point) : (ctl.selectedShapes()[0] ?? null);
    if (c) {
      if (!ctl.selConnectors.includes(c.id)) ctl.setSelection([], [c.id]);
      onMenu(client, { kind: 'connector', id: c.id, point });
    } else if (sh) {
      if (!ctl.selShapes.includes(sh.id)) ctl.selectWithGroup(sh.id);
      onMenu(client, { kind: 'shape', id: sh.id, point });
    } else {
      ctl.clearSelection();
      onMenu(client, { kind: 'canvas', point });
    }
  };

  // what of the canvas is on screen (for the rulers)
  const measure = () => {
    const el = scroller.current;
    if (el) setSeen((v) => (v.left === el.scrollLeft && v.top === el.scrollTop && v.width === el.clientWidth && v.height === el.clientHeight ? v : { left: el.scrollLeft, top: el.scrollTop, width: el.clientWidth, height: el.clientHeight }));
  };
  // measured when what is shown changes, not at every drawing (reading it makes the browser lay out the canvas)
  useLayoutEffect(measure, [ox, oy, ew, eh, scale, ctl.pageId, ctl.options.rulers]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const el = scroller.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    const up = (e: KeyboardEvent) => e.key === ' ' && setSpace(false);
    const gone = () => setSpace(false);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', gone);
    return () => {
      watch.disconnect();
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', gone);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // start each page with its top-left corner in view
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    el.scrollLeft = Math.max(0, (-ox - 24) * scale);
    el.scrollTop = Math.max(0, (-oy - 24) * scale);
  }, [ctl.pageId]); // eslint-disable-line react-hooks/exhaustive-deps

  // zoom with Ctrl + wheel, keeping the point under the pointer where it is
  const view = useRef({ ox, oy, scale });
  const anchor = useRef<{ at: Point; clientX: number; clientY: number } | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      // several turns of the wheel before the next drawing keep the first anchor: the canvas has not moved yet
      if (!anchor.current) {
        const r = svgRef.current!.getBoundingClientRect();
        const v = view.current;
        anchor.current = { at: { x: v.ox + (e.clientX - r.left) / v.scale, y: v.oy + (e.clientY - r.top) / v.scale }, clientX: e.clientX, clientY: e.clientY };
      }
      ctl.setZoom(ctl.zoom + (e.deltaY < 0 ? 10 : -10));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [ctl]);
  useLayoutEffect(() => {
    view.current = { ox, oy, scale };
    const a = anchor.current;
    const el = scroller.current;
    if (!a || !el) return;
    anchor.current = null;
    const r = svgRef.current!.getBoundingClientRect();
    el.scrollLeft += r.left + (a.at.x - ox) * scale - a.clientX;
    el.scrollTop += r.top + (a.at.y - oy) * scale - a.clientY;
  });

  // bring into view what was asked for (a search result, a shape just added)
  useLayoutEffect(() => {
    const el = scroller.current;
    const want = ctl.reveal?.id;
    if (!el || !want) return;
    const sh = page.shapes.find((x) => x.id === want);
    const c = sh ? null : page.connectors.find((x) => x.id === want);
    const b = sh ? boundsOf(sh) : c ? { ...connectorRender(c, page).route.mid, w: 0, h: 0 } : null;
    if (!b) return;
    const x0 = (b.x - ox) * scale;
    const y0 = (b.y - oy) * scale;
    if (x0 >= el.scrollLeft && y0 >= el.scrollTop && x0 + b.w * scale <= el.scrollLeft + el.clientWidth && y0 + b.h * scale <= el.scrollTop + el.clientHeight) return;
    el.scrollLeft = x0 + (b.w * scale - el.clientWidth) / 2;
    el.scrollTop = y0 + (b.h * scale - el.clientHeight) / 2;
  }, [ctl.reveal?.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // text editor
  const editingShape = ctl.editing ? page.shapes.find((s) => s.id === ctl.editing) : undefined;
  const editingConn = ctl.editing ? page.connectors.find((c) => c.id === ctl.editing) : undefined;
  const typedLane = useRef<{ type: (v: string) => void } | null>(null);
  useLayoutEffect(() => {
    const le = ctl.editingLane;
    const pool = le && ctl.basePage.shapes.find((s) => s.id === le.pool);
    const lane = pool?.container?.lanes?.find((l) => l.id === le!.lane);
    if (!le || !lane) return;
    const y = ctl.startTyping(lane.title, (v) => v.trim() && ctl.renameLaneTo(le.pool, le.lane, v.trim()));
    typedLane.current = y;
    return y.done;
  }, [ctl.editingLane]); // eslint-disable-line react-hooks/exhaustive-deps
  // ---- drawing helpers
  const single = ctl.selShapes.length === 1 && !ctl.selConnectors.length ? page.shapes.find((s) => s.id === ctl.selShapes[0]) : undefined;
  const showPorts = (id: string | null) => (id ? page.shapes.find((s) => s.id === id) : undefined);
  const portShape = showPorts(rubber?.target?.shape ?? (ctl.tool === 'connector' ? hover : null) ?? hover ?? (single ? single.id : null));
  const handleSize = 8 / scale;
  const gridOn = ctl.showGrid && page.grid > 0 && page.grid * scale >= 4;
  const shapeById = new Map(page.shapes.map((s) => [s.id, s]));
  // the selection as it is being drawn: during a gesture it goes with what is moved
  const chosenShapes = page.shapes.filter((s) => ctl.selShapes.includes(s.id));
  const chosenLines = page.connectors.filter((c) => ctl.selConnectors.includes(c.id));
  // the arrows that connect to the next shape, around the one under the pointer
  const hovered = ctl.options.autoConnect && ctl.tool === 'select' && !ctl.painter && !ctl.editing && !g.current && !space ? page.shapes.find((s) => s.id === (quick?.shape ?? hover)) : undefined;
  const autoShape = hovered && !hovered.container && ctl.canSelect(hovered) ? hovered : undefined;
  const guides = ctl.options.guides ? (page.guides ?? []) : [];
  const guideLine = (gd: { axis: 'x' | 'y'; pos: number }) => (gd.axis === 'x' ? { x1: gd.pos, y1: oy, x2: gd.pos, y2: oy + eh } : { x1: ox, y1: gd.pos, x2: ox + ew, y2: gd.pos });
  const onScreen: View = { ox, oy, scale, unit: fromUnit(page, 1), ...seen };
  const rulers = ctl.options.rulers;
  const jumps = jumpPaths(page);
  const said = ctl.fields();
  // the same object while what the fields show is the same, so that the shapes are not drawn again
  const fieldsKey = `${said.page}|${said.pages}|${said.pageName}|${said.file}|${said.now.toDateString()} ${said.now.getHours()}:${said.now.getMinutes()}`;
  const fields = useMemo(() => said, [fieldsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const backs = backgroundChain(ctl.diagram, page);
  const paper = paperOf(page, backs);
  const oneLine = chosenLines.length === 1 && !chosenShapes.length && chosenLines[0]!.routing === 'elbow' && ctl.canSelect(chosenLines[0]!) ? chosenLines[0]! : undefined;
  // the connector a shape is going into keeps its path: it does not go around that shape while it is dragged over it
  const before = insertAt ? ctl.basePage.connectors.find((c) => c.id === insertAt) : undefined;
  const insertPath = before ? routeOf(before, ctl.basePage).d : null;

  return (
    <div className={`dg-stage${rulers ? ' has-rulers' : ''}`}>
    {rulers && <div className="dg-corner" aria-hidden="true" />}
    {rulers && <Ruler dir="h" view={onScreen} mark={markH} onPull={pullGuide} />}
    {rulers && <Ruler dir="v" view={onScreen} mark={markV} onPull={pullGuide} />}
    <div
      className={`dg-scroller dg-tool-${ctl.tool}${ctl.painter ? ' is-painting' : ''}${space ? ' is-panning' : ''}`}
      ref={scroller}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onScroll={() => {
        measure();
        setQuick(null);
      }}
      onContextMenu={onContextMenu}
      onDragOver={(e) => {
        const stencil = e.dataTransfer.types.includes('application/x-nova-stencil');
        if (stencil || e.dataTransfer.types.includes('application/x-nova-master') || e.dataTransfer.types.includes('Files')) e.preventDefault();
        if (stencil) setInsertAt(splitBy(page, toPage(e)));
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) setInsertAt(null);
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault();
          ctl.onImageFiles?.([...e.dataTransfer.files], toPage(e));
          return;
        }
        const [gallery, master] = e.dataTransfer.getData('application/x-nova-master').split('|');
        const kept = gallery && master ? masterOfGallery(gallery, master) : undefined;
        if (kept) {
          e.preventDefault();
          ctl.addMaster(kept, toPage(e));
          return;
        }
        const id = e.dataTransfer.getData('application/x-nova-stencil');
        if (!id) return;
        e.preventDefault();
        const p = toPage(e);
        setInsertAt(null);
        ctl.addStencil(id, p, splitBy(page, p) ?? undefined);
      }}
    >
      <div className="dg-canvas" style={{ width: ew * scale, height: eh * scale }}>
        <svg
          ref={svgRef}
          className="dg-svg"
          width={ew * scale}
          height={eh * scale}
          viewBox={`${ox} ${oy} ${ew} ${eh}`}
          role="img"
          aria-label={t('Lienzo del diagrama')}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onDoubleClick={onDoubleClick}
          onPointerLeave={(e) => {
            showPointer(null);
            // the pointer may be going into the shapes offered next to an arrow
            if (!g.current && !(e.relatedTarget instanceof Element && e.relatedTarget.closest('.dg-quick'))) {
              setHover(null);
              setQuick(null);
            }
          }}
        >
          <defs>
            <filter id="dg-shadow" x="-20%" y="-20%" width="150%" height="150%">
              <feDropShadow dx="3" dy="3" stdDeviation="2" floodOpacity="0.35" />
            </filter>
            <pattern id="dg-grid" width={page.grid} height={page.grid} patternUnits="userSpaceOnUse">
              <circle cx="0.5" cy="0.5" r="0.7" className="dg-gridcircle" />
            </pattern>
          </defs>
          <rect className="dg-pageshadow" x={3} y={3} width={page.width} height={page.height} />
          <rect className="dg-page" x={0} y={0} width={page.width} height={page.height} fill={paper} data-testid="page" />
          {backs.length > 0 && (
            <g className="dg-back" pointerEvents="none">
              {backs.map((b) => (
                <Behind key={b.id} page={b} fields={fields} paper={paper} />
              ))}
            </g>
          )}
          {gridOn && <rect x={0} y={0} width={page.width} height={page.height} fill="url(#dg-grid)" pointerEvents="none" />}
          {/* what is grabbed of a guide lies under the shapes, so that they are clicked first */}
          {guides.map((gd) => (
            <line key={gd.id} className={`dg-guidehit dg-guidehit--${gd.axis}`} {...guideLine(gd)} strokeWidth={7 / scale} data-guide={gd.id} data-guide-axis={gd.axis} />
          ))}
          <g className="dg-shapes">
            {drawn.shapes.map((s) => (
              <ShapeView key={s.id} shape={s} fields={fields} />
            ))}
          </g>
          <g className="dg-connectors">
            {visibleConnectors(page).map((c) => (
              <ConnectorView key={c.id} c={c} page={page} d={c.id === insertAt && insertPath ? insertPath : (jumps.get(c.id) ?? routeOf(c, page).d)} fields={fields} paper={paper} />
            ))}
          </g>
          {/* the data graphics: drawn, never grabbed */}
          {drawn.marks.length > 0 && (
            <g className="dg-marks" pointerEvents="none">
              {drawn.marks.map((s) => (
                <ShapeView key={s.id} shape={s} fields={fields} />
              ))}
            </g>
          )}

          {guides.map((gd) => (
            <line key={gd.id} className={`dg-guide${ctl.selGuide === gd.id ? ' is-sel' : ''}`} {...guideLine(gd)} strokeWidth={1 / scale} strokeDasharray={`${6 / scale} ${4 / scale}`} data-guide-line={gd.axis} />
          ))}

          {/* selection */}
          <g className="dg-selection">
            {chosenShapes.map((s) => (
              <polygon key={s.id} className="dg-outline" points={cornersOf(s).map((q) => `${q.x},${q.y}`).join(' ')} data-selected={s.id} />
            ))}
            {chosenLines.map((c) => (
              <g key={c.id} data-selected-connector={c.id}>
                <path d={connectorRender(c, page).route.d} className="dg-connsel" fill="none" />
              </g>
            ))}
            {single && !single.locked && (
              <g data-testid="handles">
                {HANDLES.map(([h, fx, fy]) => {
                  const q = rotatePoint({ x: single.x + fx * single.w, y: single.y + fy * single.h }, centerOf(single), single.rot);
                  return <rect key={h} className="dg-handle" x={q.x - handleSize / 2} y={q.y - handleSize / 2} width={handleSize} height={handleSize} data-handle={h} data-handle-for={single.id} style={{ cursor: CURSOR[h] }} />;
                })}
                {(() => {
                  const top = rotatePoint({ x: single.x + single.w / 2, y: single.y }, centerOf(single), single.rot);
                  const up = rotatePoint({ x: single.x + single.w / 2, y: single.y - 26 / scale }, centerOf(single), single.rot);
                  return (
                    <>
                      <line className="dg-rotline" x1={top.x} y1={top.y} x2={up.x} y2={up.y} />
                      <circle className="dg-rotate" cx={up.x} cy={up.y} r={5 / scale} data-rotate={single.id} />
                    </>
                  );
                })()}
              </g>
            )}
            {single?.container?.kind === 'pool' && !ctl.editingLane && (() => {
              const horizontal = (single.container!.dir ?? 'h') === 'h';
              const r = 8 / scale;
              return (
                <g data-testid="lanes-ui">
                  {laneBoxes(single).map((lb, i, all) => (
                    <g key={lb.lane.id}>
                      {i < all.length - 1 && (
                        <rect className="dg-lanegrip" data-lane-grip={lb.lane.id} data-lane-pool={single.id} x={horizontal ? single.x : lb.rect.x + lb.rect.w - 3 / scale} y={horizontal ? lb.rect.y + lb.rect.h - 3 / scale : single.y} width={horizontal ? single.w : 6 / scale} height={horizontal ? 6 / scale : single.h} style={{ cursor: horizontal ? 'ns-resize' : 'ew-resize' }} />
                      )}
                      {([['add', '+', 0], ['del', '×', 1]] as const).map(([kind, glyph, k]) => {
                        const cx = horizontal ? lb.title.x + lb.title.w / 2 : lb.title.x + 14 / scale + k * 20 / scale;
                        const cy = horizontal ? lb.title.y + 14 / scale + k * 20 / scale : lb.title.y + lb.title.h / 2;
                        if (kind === 'del' && all.length <= 1) return null;
                        return (
                          <g key={kind} className="dg-laneact" data-lane-act={kind} data-lane-pool={single.id} data-lane={lb.lane.id} role="button" aria-label={kind === 'add' ? t('Agregar un carril después de {name}', { name: lb.lane.title }) : t('Quitar el carril {name}', { name: lb.lane.title })}>
                            <circle cx={cx} cy={cy} r={r} />
                            <text x={cx} y={cy + 4 / scale} textAnchor="middle" fontSize={12 / scale}>{glyph}</text>
                          </g>
                        );
                      })}
                    </g>
                  ))}
                </g>
              );
            })()}
            {single?.locked && <text className="dg-lock" x={single.x + single.w + 4} y={single.y + 12}>🔒</text>}
            {ctl.selShapes.length > 1 && (() => {
              const sel = chosenShapes;
              const b = unionRects(sel.map(boundsOf));
              if (!b) return null;
              const frozen = sel.some((x) => ctl.isFrozen(x));
              const groupSel = sel.every((x) => topGroupId(page, x) === topGroupId(page, sel[0]!)) && !!topGroupId(page, sel[0]!);
              return (
                <g data-testid="block" data-group-selected={groupSel ? '1' : undefined}>
                  <rect className={`dg-multibox${groupSel ? ' is-group' : ''}`} x={b.x} y={b.y} width={b.w} height={b.h} />
                  {!frozen && (
                    <>
                      {HANDLES.map(([h, fx, fy]) => (
                        <rect key={h} className="dg-handle" x={b.x + fx * b.w - handleSize / 2} y={b.y + fy * b.h - handleSize / 2} width={handleSize} height={handleSize} data-bhandle={h} style={{ cursor: CURSOR[h] }} />
                      ))}
                      <line className="dg-rotline" x1={b.x + b.w / 2} y1={b.y} x2={b.x + b.w / 2} y2={b.y - 26 / scale} />
                      <circle className="dg-rotate" cx={b.x + b.w / 2} cy={b.y - 26 / scale} r={5 / scale} data-brotate="1" />
                    </>
                  )}
                </g>
              );
            })()}
          </g>

          {/* connection points of the shape under the pointer */}
          {portShape && !ctl.editing && (
            <g className="dg-ports">
              {portsOf(portShape).map((p) => (
                <circle key={p.index} className={`dg-port${rubber?.target?.shape === portShape.id && rubber.target.port === p.index ? ' is-target' : ''}`} cx={p.point.x} cy={p.point.y} r={5 / scale} data-port-shape={portShape.id} data-port-index={p.index} />
              ))}
            </g>
          )}
          {/* the ends of the selected connectors go above the connection points: a glued end sits on one and must be the one that is dragged */}
          <g className="dg-endpoints">
            {ctl.selectedConnectors().map((c) => {
              const route = connectorRender(c, page).route;
              return (['from', 'to'] as const).map((w) => {
                const pt = w === 'from' ? route.points[0]! : route.points[route.points.length - 1]!;
                return <circle key={`${c.id}-${w}`} className="dg-endpoint" cx={pt.x} cy={pt.y} r={5 / scale} data-endpoint={w} data-endpoint-for={c.id} />;
              });
            })}
          </g>
          {/* the stretches of the selected connector can be dragged */}
          {oneLine && (() => {
            const route = routeOf(oneLine, page);
            const box = connectorRender(oneLine, page, fields).label?.box;
            const k = 1 / scale;
            return (
              <g className="dg-segments">
                {route.points.slice(1).map((b, i) => {
                  const a = route.points[i]!;
                  if (Math.hypot(b.x - a.x, b.y - a.y) < MIN_STRETCH * k) return null;
                  const level = Math.abs(a.y - b.y) < 0.01;
                  let x = (a.x + b.x) / 2;
                  let y = (a.y + b.y) / 2;
                  // the label keeps its own room
                  if (box && x >= box.x - 4 && x <= box.x + box.w + 4 && y >= box.y - 4 && y <= box.y + box.h + 4) {
                    x = a.x + (b.x - a.x) * 0.15;
                    y = a.y + (b.y - a.y) * 0.15;
                  }
                  return <rect key={i} className="dg-segment" x={x - 4 * k} y={y - 4 * k} width={8 * k} height={8 * k} transform={`rotate(45 ${x} ${y})`} data-segment={i} data-segment-for={oneLine.id} style={{ cursor: level ? 'ns-resize' : 'ew-resize' }} />;
                })}
              </g>
            );
          })()}
          {insertPath && <path className="dg-insert" d={insertPath} />}
          {snapLines.map((l, i) => (
            <line key={i} className={`dg-snap dg-snap--${l.kind}`} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} strokeWidth={1 / scale} data-snap={l.kind} />
          ))}
          {autoShape && (() => {
            const b = boundsOf(autoShape);
            const k = 1 / scale;
            return (
              <g className="dg-autos">
                {SIDES.map(([side, fx, fy, turn]) => {
                  const off = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] }[side];
                  const x = b.x + fx * b.w + off[0]! * 13 * k;
                  const y = b.y + fy * b.h + off[1]! * 13 * k;
                  return <path key={side} className="dg-auto" d="M-4,-6 L5,0 L-4,6 Z" transform={`translate(${x} ${y}) rotate(${turn}) scale(${k})`} data-auto={side} data-auto-for={autoShape.id} role="button" aria-label={t(side === 'n' ? 'Conectar hacia arriba' : side === 's' ? 'Conectar hacia abajo' : side === 'e' ? 'Conectar a la derecha' : 'Conectar a la izquierda')} />;
                })}
              </g>
            );
          })()}
          {rubber && <line className="dg-rubber" x1={rubber.a.x} y1={rubber.a.y} x2={rubber.b.x} y2={rubber.b.y} />}
          {rubber?.target && (() => {
            const s = page.shapes.find((x) => x.id === rubber.target!.shape);
            return s ? <polygon className="dg-target" points={cornersOf(s).map((q) => `${q.x},${q.y}`).join(' ')} /> : null;
          })()}
          {marquee && <rect className="dg-marquee" x={marquee.x} y={marquee.y} width={marquee.w} height={marquee.h} />}
                  {/* comments: a mark at the top right of the shape (the page ones, at the top left of the page) */}
          <g className="dg-cmarks">
            {(page.threads ?? []).map((th, i) => {
              const sh = th.shape ? shapeById.get(th.shape) : undefined;
              if (th.shape && !sh) return null;
              const b = sh ? boundsOf(sh) : null;
              const r = 9 / scale;
              const cx = b ? b.x + b.w : 14 / scale + (i % 20) * 2.2 * r;
              const cy = b ? b.y : 14 / scale;
              const on = ctl.selComment === th.id;
              return (
                <g
                  key={th.id}
                  className={`dg-cmark${on ? ' is-sel' : ''}${th.resolved ? ' is-done' : ''}`}
                  transform={`translate(${cx} ${cy})`}
                  role="button"
                  aria-label={t('Comentario de {name}', { name: th.messages[0]!.author })}
                  data-comment={th.id}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    ctl.selComment = th.id;
                    ctl.pane = 'comments';
                    ctl.touch();
                  }}
                >
                  <title>{`${th.messages[0]!.author}: ${th.messages[0]!.text}`}</title>
                  <circle r={r} />
                  <text fontSize={11 / scale} textAnchor="middle" dominantBaseline="central">
                    {th.messages.length}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {autoShape && quick && (() => {
          const b = boundsOf(autoShape);
          const place: Record<Side, React.CSSProperties> = {
            n: { left: (b.x + b.w / 2 - ox) * scale, top: (b.y - oy) * scale - 17, transform: 'translate(-50%, -100%)' },
            s: { left: (b.x + b.w / 2 - ox) * scale, top: (b.y + b.h - oy) * scale + 17, transform: 'translate(-50%, 0)' },
            e: { left: (b.x + b.w - ox) * scale + 17, top: (b.y + b.h / 2 - oy) * scale, transform: 'translate(0, -50%)' },
            w: { left: (b.x - ox) * scale - 17, top: (b.y + b.h / 2 - oy) * scale, transform: 'translate(-100%, -50%)' },
          };
          return (
            <div
              className="dg-quick"
              role="toolbar"
              aria-label={t('Formas rápidas')}
              style={place[quick.side]}
              onMouseLeave={(e) => {
                if (!(e.relatedTarget instanceof Element && e.relatedTarget.closest('.dg-svg'))) {
                  setQuick(null);
                  setHover(null);
                }
              }}
            >
              {quickShapes(autoShape.stencil).map((id) => (
                <button
                  key={id}
                  type="button"
                  title={t(stencilOf(id).name)}
                  aria-label={t(stencilOf(id).name)}
                  data-quick={id}
                  onClick={() => {
                    ctl.autoConnectFrom(quick.shape, quick.side, id);
                    setQuick(null);
                    setHover(null);
                    scroller.current?.focus({ preventScroll: true });
                  }}
                >
                  <StencilThumb st={stencilOf(id)} />
                </button>
              ))}
            </div>
          );
        })()}
        {ctl.editingLane && (() => {
          const pool = page.shapes.find((x) => x.id === ctl.editingLane!.pool);
          const lb = pool && laneBoxes(pool).find((l) => l.lane.id === ctl.editingLane!.lane);
          if (!pool || !lb) return null;
          const horizontal = (pool.container!.dir ?? 'h') === 'h';
          return (
            <input
              className="dg-laneeditor"
              aria-label={t('Nombre del carril')}
              autoFocus
              defaultValue={lb.lane.title}
              style={{ left: (lb.title.x + (horizontal ? lb.title.w : 0) - ox) * scale + 4, top: (lb.title.y + lb.title.h / 2 - oy) * scale - 14, width: 180 }}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => typedLane.current?.type(e.target.value)}
              onBlur={(e) => {
                const v = e.target.value.trim();
                const le = ctl.editingLane!;
                ctl.editingLane = null;
                if (v && v !== lb.lane.title) ctl.renameLaneTo(le.pool, le.lane, v);
                else ctl.touch();
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') {
                  ctl.editingLane = null;
                  ctl.touch();
                }
              }}
            />
          );
        })()}
        {(editingShape || editingConn) &&
          (() => {
            const item = (editingShape ?? editingConn)!;
            const box = editingShape ? { x: editingShape.x, y: editingShape.y, w: editingShape.w, h: editingShape.h, rot: editingShape.rot } : (() => {
              const mid = routeOf(editingConn!, page).mid;
              return { x: mid.x - 70, y: mid.y - 14, w: 140, h: 28, rot: 0 };
            })();
            return (
              <TextEditor
                key={item.id}
                ctl={ctl}
                id={item.id}
                rich={!!editingShape}
                initial={{ text: item.text, spans: editingShape?.spans ?? [], bullets: editingShape?.bullets ?? [] }}
                font={item.font}
                scale={scale}
                style={{ left: (box.x - ox) * scale, top: (box.y - oy) * scale, width: Math.max(60, box.w * scale), height: Math.max(28, box.h * scale), transform: `rotate(${box.rot}deg)` }}
                onLeave={() => scroller.current?.focus({ preventScroll: true })}
              />
            );
          })()}
      </div>
    </div>
    </div>
  );
}

void newConnector;
void referencePoint;
