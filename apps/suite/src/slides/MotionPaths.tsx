import { t } from '@suitenova/core-ui';
import { motionPath, withMotionPath, type AnimEffect, type PathSegment } from '@suitenova/slides-core';
import { useRef, type RefObject } from 'react';
import { effectsOf, patchEffect } from './animctl';
import type { SlidesCtl } from './ctl';

/*
 * The motion paths of the slide, drawn over it while the animation pane is open (or the object is selected). The points of the chosen
 * one can be dragged; the green one is where the object starts and the red one where it ends.
 */
export function MotionPaths({ ctl, surface, zoom }: { ctl: SlidesCtl; surface: RefObject<HTMLDivElement | null>; zoom: number }) {
  const drag = useRef<{ id: string; seg: number; pt: number; segments: PathSegment[] } | null>(null);
  const { w, h } = ctl.deck.size;
  const shown = effectsOf(ctl.slide).filter((e) => e.cls === 'path' && (ctl.pane === 'animations' || ctl.selection.includes(e.target)));
  if (!shown.length) return null;

  const draw = (e: AnimEffect) => {
    const el = ctl.element(e.target);
    const segments = drag.current?.id === e.id ? drag.current.segments : motionPath(e);
    if (!el || !segments?.length) return null;
    const box = ctl.xfrmOf(el);
    const at = ([x, y]: [number, number]) => [box.x + box.w / 2 + x * w, box.y + box.h / 2 + y * h] as [number, number];
    const d = segments.map((s) => (s.c === 'Z' ? 'Z' : `${s.c} ${s.p.map((p) => at(p).join(' ')).join(' ')}`)).join(' ');
    const selected = e.id === ctl.selEffect;
    const last = segments.length - 1;

    const move = (ev: React.PointerEvent) => {
      const g = drag.current;
      if (!g) return;
      const r = surface.current!.getBoundingClientRect();
      const p: [number, number] = [((ev.clientX - r.left) / zoom - box.x - box.w / 2) / w, ((ev.clientY - r.top) / zoom - box.y - box.h / 2) / h];
      g.segments = g.segments.map((s, i) => (i === g.seg ? { ...s, p: s.p.map((q, k) => (k === g.pt ? p : q)) } : s));
      ctl.touch();
    };
    const up = () => {
      const g = drag.current;
      drag.current = null;
      if (g) patchEffect(ctl, e.id, withMotionPath(e, g.segments), 'Editar trayectoria');
    };
    const handle = (seg: number, pt: number, point: [number, number], end: boolean) => {
      const [cx, cy] = at(point);
      return (
        <circle
          key={`${seg}:${pt}`}
          className={end ? 'sl-motion__end' : undefined}
          role="button"
          aria-label={t('Punto de la trayectoria')}
          cx={cx}
          cy={cy}
          r={5 / zoom}
          strokeWidth={1.5 / zoom}
          onPointerDown={(ev) => {
            ev.stopPropagation();
            (ev.target as Element).setPointerCapture(ev.pointerId);
            drag.current = { id: e.id, seg, pt, segments };
          }}
          onPointerMove={move}
          onPointerUp={up}
        />
      );
    };
    const [sx, sy] = at(segments[0]!.p[0]!);
    return (
      <g key={e.id} data-testid="motion-path">
        <path d={d} strokeWidth={(selected ? 2 : 1) / zoom} />
        <circle className="sl-motion__start" cx={sx} cy={sy} r={4 / zoom} strokeWidth={1 / zoom} />
        {selected &&
          segments.map((s, i) => {
            if (!i || s.c === 'Z' || s.c === 'M') return null;
            const from = segments[i - 1]!.p[segments[i - 1]!.p.length - 1]!;
            return (
              <g key={i}>
                {s.c === 'C' && (
                  <>
                    <path className="sl-motion__arm" d={`M ${at(from).join(' ')} L ${at(s.p[0]!).join(' ')} M ${at(s.p[2]!).join(' ')} L ${at(s.p[1]!).join(' ')}`} strokeWidth={1 / zoom} />
                    {handle(i, 0, s.p[0]!, false)}
                    {handle(i, 1, s.p[1]!, false)}
                  </>
                )}
                {handle(i, s.p.length - 1, s.p[s.p.length - 1]!, i === last)}
              </g>
            );
          })}
      </g>
    );
  };

  return (
    <svg className="sl-motion" width={w} height={h} style={{ position: 'absolute', left: 0, top: 0, overflow: 'visible', pointerEvents: 'none' }} onPointerDown={(e) => e.stopPropagation()}>
      {shown.map(draw)}
    </svg>
  );
}
