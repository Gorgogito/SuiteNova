import { newDeck, type Deck } from '@suitenova/slides-core';
import { describe, expect, it } from 'vitest';
import { erase, strokeShape, type Stroke } from './ink';
import { applyRecording, clearRecording, Recording, type Microphone } from './record';

/** A microphone that hears as many samples (1000 a second) as time has gone by. */
function fake() {
  let now = 0;
  let heard = 0;
  const mic: Microphone = {
    sampleRate: 1000,
    take: () => {
      const part = new Float32Array(now - heard);
      heard = now;
      return part.length ? [part] : [];
    },
    stop: () => undefined,
  };
  return { mic, clock: () => now, wait: (ms: number) => (now += ms) };
}
const length = (parts: Float32Array[]) => parts.reduce((n, p) => n + p.length, 0);

describe('recording a presentation', () => {
  it('notes time, clicks and sound per slide, leaving out transitions and pauses', () => {
    const f = fake();
    const r = new Recording(f.mic, f.clock);
    r.begin(0, 0);
    f.wait(1000);
    r.click();
    r.pause();
    f.wait(5000);
    r.pause();
    f.wait(500);
    r.begin(1, 700);
    f.wait(2700);
    r.finish();
    expect(r.takes.get(0)).toMatchObject({ ms: 1500, clicks: [1000] });
    expect(length(r.takes.get(0)!.sound)).toBe(1500);
    expect(r.takes.get(1)!.ms).toBe(2000);
    expect(length(r.takes.get(1)!.sound)).toBe(2000);
  });

  it('puts narration and times on the slides, and takes them away again', () => {
    const d = newDeck();
    const takes = new Map([[0, { ms: 1500, clicks: [400], sound: [new Float32Array(1500)] }]]);
    const once = applyRecording(d, takes, 1000);
    const twice = applyRecording(once, takes, 1000);
    const slide = (x: Deck) => x.slides[0]!;
    expect(slide(twice).shapes.filter((e) => e.kind === 'media')).toHaveLength(1);
    expect(slide(twice)).toMatchObject({ rehearsed: 1500, clickTimes: [400], transition: { advTm: 1500 } });
    const clean = clearRecording(clearRecording(twice, [slide(twice).id], 'narration'), [slide(twice).id], 'timings');
    expect(slide(clean).shapes.some((e) => e.kind === 'media')).toBe(false);
    expect(slide(clean).transition!.advTm).toBeUndefined();
    expect(slide(clean).clickTimes).toBeUndefined();
  });
});

describe('ink of a show', () => {
  const stroke: Stroke = { pts: [10, 10, 110, 10, 110, 60], color: '#e81123', w: 3 };

  it('the eraser takes whole strokes it touches', () => {
    expect(erase([stroke], 60, 14)).toEqual([]);
    expect(erase([stroke], 60, 40)).toEqual([stroke]);
  });

  it('is kept as a freeform line in its place', () => {
    const s = strokeShape(stroke);
    expect(s.xfrm).toEqual({ x: 10, y: 10, w: 100, h: 50 });
    expect(s.geom).toEqual({ cust: [{ w: 100, h: 50, cmds: [['M', 0, 0], ['L', 100, 0], ['L', 100, 50]] }] });
  });
});
