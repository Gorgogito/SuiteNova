import { describe, expect, it } from 'vitest';
import { CATALOG, PRESETS, attrOfEffect, behavioursFor, evaluate, motionPath, newEffect, parsePath, pathString, presetInfo, repeatOf, stateAt, totalDuration, withAttr, withDuration, withMotionPath, withTiming } from './anim';
import { newDeck } from './defaults';
import { newShape } from './factory';
import { cloneSlideContent } from './ops';
import { readPptx } from './pptx/read';
import { writePptx } from './pptx/write';
import type { Deck } from './types';

const box = { x: 0.5, y: 0.5, w: 0.2, h: 0.1 };
const preset = (cls: string, id: number) => presetInfo(cls, id)!;

describe('the catalogue of effects', () => {
  it('has behaviours for every preset and every option', () => {
    expect(PRESETS.filter((p) => p.cls === 'entr').length).toBeGreaterThan(45);
    expect(PRESETS.filter((p) => p.cls === 'path').length).toBeGreaterThan(60);
    for (const p of PRESETS)
      for (const sub of p.subtypes?.map((s) => s.id) ?? [p.subtype]) {
        const e = newEffect('x', p, { subtype: sub });
        expect(behavioursFor(e).length, `${p.cls} ${p.id} ${sub}`).toBeGreaterThan(0);
      }
    expect(Object.keys(CATALOG).length).toBeGreaterThan(250);
  });
});

describe('playing behaviours', () => {
  it('evaluates the formulas of PresentationML', () => {
    expect(evaluate('#ppt_x+.5', { ppt_x: 0.25 })).toBeCloseTo(0.75);
    expect(evaluate('0-#ppt_w/2', { ppt_w: 0.4 })).toBeCloseTo(-0.2);
    expect(evaluate('pow($,2)', { $: 3 })).toBe(9);
  });

  it('flies in from outside the slide and ends where the object is', () => {
    const e = newEffect('x', preset('entr', 2), { subtype: 8 });
    expect(stateAt(behavioursFor(e), 0, box).x).toBeCloseTo(-0.1);
    expect(stateAt(behavioursFor(e), e.dur!, box).x).toBeCloseTo(0.5);
    expect(stateAt(behavioursFor(e), e.dur!, box).visible).toBe(true);
  });

  it('follows a motion path, and keeps an edited one', () => {
    const e = withMotionPath(newEffect('x', preset('path', 63)), parsePath('M 0 0 L 0.2 0 L 0.2 0.2 E'));
    expect(pathString(motionPath(e)!)).toBe('M 0 0 L 0.2 0 L 0.2 0.2 E');
    const half = stateAt(behavioursFor(e), e.dur! / 2, box);
    expect(half.x).toBeCloseTo(0.7);
    expect(half.y).toBeCloseTo(0.5);
  });

  it('changes length, repeats and timing attributes', () => {
    const base = newEffect('x', preset('entr', 26));
    const long = withDuration(base, base.dur! * 2);
    expect(long.dur).toBeGreaterThan(base.dur! * 1.9);
    let e = withAttr(withAttr(base, 'repeatCount', '3000'), 'decel', '50000');
    e = withAttr(e, 'accel', '50000');
    expect(attrOfEffect(e, 'decel')).toBe('50000');
    expect(attrOfEffect(e, 'accel')).toBe('50000');
    expect(repeatOf(e)).toBe(3);
    expect(totalDuration(e)).toBe(e.dur! * 3);
    expect(attrOfEffect(withAttr(e, 'repeatCount', undefined), 'repeatCount')).toBeUndefined();
  });
});

const animated = (): Deck => {
  const d = newDeck();
  const a = newShape('rect', 40, 40, 200, 100);
  const b = newShape('ellipse', 300, 40, 100, 100);
  const effects = [
    newEffect(a.id, preset('entr', 22), { trigger: 'afterPrev' }),
    withAttr(newEffect(b.id, preset('emph', 8)), 'autoRev', '1'),
    newEffect(a.id, preset('exit', 10), { triggerShape: b.id }),
  ];
  d.slides[0] = withTiming({ ...d.slides[0]!, shapes: [a, b] }, effects);
  return d;
};

describe('p:timing', () => {
  it('is written and read back with starts, options and triggers', async () => {
    const { data } = await writePptx(animated());
    const { deck } = await readPptx(data);
    const [a, b] = deck.slides[0]!.shapes;
    const got = deck.slides[0]!.timing!.effects;
    expect(got.map((e) => [e.cls, e.preset, e.trigger, e.target, e.triggerShape])).toEqual([
      ['entr', 22, 'afterPrev', a!.id, undefined],
      ['emph', 8, 'onClick', b!.id, undefined],
      ['exit', 10, 'onClick', a!.id, b!.id],
    ]);
    expect(attrOfEffect(got[1]!, 'autoRev')).toBe('1');
  });

  it('keeps the animations of a duplicated slide, on the copies', () => {
    const s = animated().slides[0]!;
    const copy = cloneSlideContent(s);
    const ids = new Set(copy.shapes.map((x) => x.id));
    expect(copy.timing!.effects).toHaveLength(3);
    expect(copy.timing!.effects.every((e) => ids.has(e.target) && (!e.triggerShape || ids.has(e.triggerShape)))).toBe(true);
  });
});
