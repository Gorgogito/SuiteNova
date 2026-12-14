import { copyEffect, customPathEffect, newEffect, presetInfo, presetPatch, updateSlide, withDuration, withTiming, type AnimEffect, type PathSegment, type PresetInfo, type Slide, type Transition } from '@suitenova/slides-core';
import type { SlidesCtl } from './ctl';

/** Operations of the Animations and Transitions tabs on the current slide. Each is one undo step. */

export const effectsOf = (s: Slide): AnimEffect[] => s.timing?.effects ?? [];

function setEffects(c: SlidesCtl, label: string, fn: (list: AnimEffect[]) => AnimEffect[]): void {
  const id = c.slide.id;
  c.apply(label, (d) => updateSlide(d, id, (s) => withTiming(s, fn(effectsOf(s)))));
}

/** Adds the animation to each selected object (one click each, in selection order). */
export function addEffect(c: SlidesCtl, preset: PresetInfo): void {
  const targets = c.selection.filter((id) => c.element(id));
  if (!targets.length) return void c.say('Seleccione un objeto para animarlo.');
  append(c, targets.map((id) => newEffect(id, preset)), 'Agregar animación');
}

function append(c: SlidesCtl, made: AnimEffect[], label: string): void {
  setEffects(c, label, (l) => [...l, ...made]);
  c.selEffect = made[made.length - 1]?.id ?? c.selEffect;
  c.touch();
}

/** Applies the animation chosen in the gallery: replaces the selected one (keeping when it starts), else adds. */
export function applyEffect(c: SlidesCtl, preset: PresetInfo): void {
  const sel = effectsOf(c.slide).find((e) => e.id === c.selEffect && c.selection.includes(e.target));
  if (!sel) return addEffect(c, preset);
  const patch = presetPatch(preset);
  editEffect(c, (e) => ({ ...e, ...patch }));
}

/** The effect and, when it goes by paragraph, its sisters for the other paragraphs. */
export function sameBuild(c: SlidesCtl, sel: AnimEffect): AnimEffect[] {
  if (!sel.para) return [sel];
  return effectsOf(c.slide).filter((e) => e.para && e.target === sel.target && e.cls === sel.cls && e.preset === sel.preset && e.triggerShape === sel.triggerShape);
}

/** Changes the selected effect (and its paragraphs) with `fn`. */
export function editEffect(c: SlidesCtl, fn: (e: AnimEffect) => AnimEffect, label = 'Cambiar animación'): void {
  const sel = selectedEffect(c);
  if (!sel) return;
  const ids = new Set(sameBuild(c, sel).map((e) => e.id));
  setEffects(c, label, (l) => l.map((e) => (ids.has(e.id) ? fn(e) : e)));
}

export function patchEffect(c: SlidesCtl, id: string, patch: Partial<AnimEffect>, label = 'Cambiar animación'): void {
  setEffects(c, label, (l) => l.map((e) => (e.id === id ? { ...e, ...patch } : e)));
}

export function setOption(c: SlidesCtl, subtype: number): void {
  editEffect(c, (e) => {
    const info = presetInfo(e.cls, e.preset)!;
    return withDuration({ ...e, ...presetPatch(info, subtype) }, e.dur ?? 500);
  });
}

/** The text of an object all at once, or one animation per paragraph. */
export function setByParagraph(c: SlidesCtl, on: boolean): void {
  const sel = selectedEffect(c);
  const el = sel && c.element(sel.target);
  if (!sel || el?.kind !== 'shape' || !el.text) return void c.say('Seleccione la animación de un objeto con texto.');
  const paragraphs: number[] = [];
  (el.text.doc as { content?: unknown[] }).content?.forEach((p, i) => JSON.stringify(p).includes('"text"') && paragraphs.push(i));
  if (on === !!sel.para || (on && !paragraphs.length)) return;
  const group = new Set(sameBuild(c, sel).map((e) => e.id));
  const made: AnimEffect[] = on ? paragraphs.map((p, i) => ({ ...copyEffect(sel, sel.target), para: [p, p], trigger: i === 0 ? sel.trigger : 'onClick' })) : [{ ...copyEffect(sel, sel.target), para: undefined }];
  setEffects(c, 'Secuencia del texto', (l) => {
    const at = l.findIndex((e) => group.has(e.id));
    const rest = l.filter((e) => !group.has(e.id));
    rest.splice(at, 0, ...made);
    return rest;
  });
  c.selEffect = made[0]!.id;
  c.touch();
}

export function removeEffect(c: SlidesCtl, id: string): void {
  const l = effectsOf(c.slide);
  const i = l.findIndex((e) => e.id === id);
  setEffects(c, 'Quitar animación', (list) => list.filter((e) => e.id !== id));
  c.selEffect = l[i + 1]?.id ?? l[i - 1]?.id ?? null;
  c.touch();
}

export function moveEffect(c: SlidesCtl, id: string, delta: -1 | 1): void {
  moveEffectTo(c, id, effectsOf(c.slide).findIndex((e) => e.id === id) + delta);
}

export function moveEffectTo(c: SlidesCtl, id: string, to: number): void {
  setEffects(c, 'Reordenar animaciones', (l) => {
    const i = l.findIndex((e) => e.id === id);
    if (i < 0 || to < 0 || to >= l.length || i === to) return l;
    const out = [...l];
    out.splice(to, 0, ...out.splice(i, 1));
    return out;
  });
}

export const selectedEffect = (c: SlidesCtl): AnimEffect | undefined => effectsOf(c.slide).find((e) => e.id === c.selEffect);

/** The animation painter: the effects of the selected object, to be given to the next one clicked. */
export function copyAnimation(c: SlidesCtl): void {
  if (c.animPainter) c.animPainter = null;
  else {
    const list = effectsOf(c.slide).filter((e) => c.selection.length === 1 && e.target === c.selection[0]);
    if (!list.length) return void c.say('Seleccione un objeto animado para copiar su animación.');
    c.animPainter = list;
  }
  c.touch();
}

export function pasteAnimation(c: SlidesCtl, target: string): void {
  const source = c.animPainter;
  c.animPainter = null;
  if (!source) return c.touch();
  // paragraph animations become one animation of the whole object
  const seen = new Set<string>();
  const made: AnimEffect[] = [];
  for (const e of source) {
    const key = `${e.cls}:${e.preset}`;
    if (e.para && seen.has(key)) continue;
    if (e.para) seen.add(key);
    made.push({ ...copyEffect(e, target), para: undefined });
  }
  // the animations of the object are replaced, as PowerPoint does
  setEffects(c, 'Copiar animación', (l) => [...l.filter((e) => e.target !== target), ...made]);
  c.touch();
}

/** Adds a motion path the user drew: points in slide points, the first one is where the object starts. */
export function addDrawnPath(c: SlidesCtl, target: string, nodes: { x: number; y: number; hin?: { x: number; y: number }; hout?: { x: number; y: number } }[]): void {
  const { w, h } = c.deck.size;
  const start = nodes[0]!;
  const rel = (p: { x: number; y: number }): [number, number] => [(p.x - start.x) / w, (p.y - start.y) / h];
  const segments: PathSegment[] = [{ c: 'M', p: [[0, 0]] }];
  for (let i = 1; i < nodes.length; i++) {
    const a = nodes[i - 1]!;
    const b = nodes[i]!;
    segments.push(a.hout || b.hin ? { c: 'C', p: [rel(a.hout ?? a), rel(b.hin ?? b), rel(b)] } : { c: 'L', p: [rel(b)] });
  }
  append(c, [customPathEffect(target, segments)], 'Trayectoria personalizada');
}

// ---------------------------------------------------------------------------------------------- transitions

export function setTransition(c: SlidesCtl, fn: (t: Transition | undefined) => Transition | undefined, ids = c.selSlides, label = 'Cambiar transición'): void {
  c.apply(label, (d) => ids.reduce((acc, id) => updateSlide(acc, id, (s) => ({ ...s, transition: fn(s.transition) })), d));
}

/** Gives every slide the transition of the current one. */
export function transitionToAll(c: SlidesCtl): void {
  const cur = c.slide.transition;
  c.apply('Aplicar la transición a todas', (d) => ({ ...d, slides: d.slides.map((s) => ({ ...s, transition: cur ? { ...cur } : undefined })) }));
}

export const TRANSITIONS: { type: string; label: string; dirs?: { id: string; label: string }[]; orient?: boolean }[] = [
  { type: 'none', label: 'Ninguna' },
  { type: 'fade', label: 'Desvanecer', dirs: [{ id: 'smooth', label: 'Suave' }, { id: 'thruBlk', label: 'A través de negro' }] },
  { type: 'push', label: 'Empujar', dirs: [{ id: 'l', label: 'Desde la derecha' }, { id: 'r', label: 'Desde la izquierda' }, { id: 'd', label: 'Desde arriba' }, { id: 'u', label: 'Desde abajo' }] },
  { type: 'wipe', label: 'Barrido', dirs: [{ id: 'l', label: 'Desde la derecha' }, { id: 'r', label: 'Desde la izquierda' }, { id: 'd', label: 'Desde arriba' }, { id: 'u', label: 'Desde abajo' }] },
  { type: 'split', label: 'Dividir', dirs: [{ id: 'in', label: 'Hacia dentro' }, { id: 'out', label: 'Hacia fuera' }], orient: true },
  { type: 'cover', label: 'Cubrir', dirs: [{ id: 'l', label: 'Desde la derecha' }, { id: 'r', label: 'Desde la izquierda' }, { id: 'd', label: 'Desde arriba' }, { id: 'u', label: 'Desde abajo' }] },
  { type: 'pull', label: 'Descubrir', dirs: [{ id: 'l', label: 'Hacia la izquierda' }, { id: 'r', label: 'Hacia la derecha' }, { id: 'd', label: 'Hacia abajo' }, { id: 'u', label: 'Hacia arriba' }] },
  { type: 'dissolve', label: 'Disolver' },
  { type: 'circle', label: 'Círculo' },
  { type: 'diamond', label: 'Diamante' },
  { type: 'wedge', label: 'Cuña' },
  { type: 'blinds', label: 'Persianas', orient: true },
  { type: 'checker', label: 'Cuadros' },
  { type: 'comb', label: 'Peine' },
  { type: 'zoom', label: 'Zoom' },
  { type: 'flip', label: 'Voltear' },
  { type: 'doors', label: 'Puertas' },
  { type: 'random', label: 'Aleatoria' },
];
