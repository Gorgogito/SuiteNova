import { newDeck, type Deck, type Slide } from '@suitenova/slides-core';
import { describe, expect, it } from 'vitest';
import { writeMp4, type Mp4Sample } from './mp4';
import { planVideo } from './timeline';

const deck = (slides: Partial<Slide>[]): Deck => {
  const d = newDeck();
  return { ...d, slides: slides.map((s, i) => ({ ...d.slides[0]!, id: `s${i}`, shapes: [], ...s })) };
};
const click = (id: string) => ({ id, target: 'x', cls: 'entr', preset: 1, trigger: 'onClick', dur: 500, xml: '<p:set/>' }) as never;

describe('when each thing happens in a video', () => {
  it('gives each slide its recorded time, or the one chosen', () => {
    const d = deck([{}, { transition: { type: 'fade', dur: 1000, advTm: 2000 } }, { hidden: true }, {}]);
    const p = planVideo(d, { seconds: 3, useTimings: true }, () => 0);
    expect(p.slides.map((s) => [s.index, s.transition, s.duration])).toEqual([[0, 0, 3000], [1, 1000, 3000], [3, 0, 3000]]);
    expect(planVideo(d, { seconds: 3, useTimings: false }, () => 0).slides[1]!.duration).toBe(4000);
  });

  it('makes the clicks by itself, or when they were recorded', () => {
    const d = deck([{ timing: { effects: [click('a'), click('b')] } }]);
    expect(planVideo(d, { seconds: 1, useTimings: true }, () => 0).slides[0]!.groups).toEqual([0, 1000, 2500]);
    const rec = deck([{ timing: { effects: [click('a'), click('b')] }, clickTimes: [400, 3000], transition: { type: 'none', advTm: 5000 } }]);
    const p = planVideo(rec, { seconds: 1, useTimings: true }, () => 0);
    expect(p.slides[0]!.groups).toEqual([0, 400, 3000]);
    expect(p.duration).toBe(5000);
  });

  it('waits for the narration and cuts a looping transition sound at the next one', () => {
    const media = { kind: 'media', media: 'audio', id: 'm', src: 'n', autoplay: true, xfrm: { x: 0, y: 0, w: 1, h: 1 } } as never;
    const d = deck([{ transition: { type: 'none', sound: { src: 'loop', loop: true } } }, { shapes: [media] }, { transition: { type: 'none', sound: { stop: true } } }]);
    const p = planVideo(d, { seconds: 2, useTimings: true }, (id) => (id === 'n' ? 7000 : 500));
    expect(p.slides[1]!.duration).toBe(8000);
    // the loop plays until the third slide says to stop
    expect(p.sounds.map((s) => [s.asset, s.start, s.stop])).toEqual([['loop', 0, 10000], ['n', 2000, 10000]]);
  });
});

describe('the MP4 file', () => {
  const sample = (i: number, size: number, time = i * 3000): Mp4Sample => ({ data: new Uint8Array(size).fill(i + 1), time, duration: 3000, key: i === 0 });
  const find = (file: Uint8Array, type: string) => {
    for (let i = 0; i + 4 <= file.length; i++) if (String.fromCharCode(...file.subarray(i, i + 4)) === type) return i;
    return -1;
  };

  it('points at the samples where they are', () => {
    const file = writeMp4({ width: 16, height: 16, timescale: 90000, config: new Uint8Array([1, 2, 3]), samples: [sample(0, 4), sample(1, 2)] });
    const stco = find(file, 'stco');
    const offset = new DataView(file.buffer).getUint32(stco + 12);
    expect([...file.subarray(offset, offset + 6)]).toEqual([1, 1, 1, 1, 2, 2]);
    expect(find(file, 'moov')).toBeGreaterThan(find(file, 'mdat'));
    expect(find(file, 'ctts')).toBe(-1);
  });

  it('says when frames are shown in another order than decoded', () => {
    const file = writeMp4({ width: 16, height: 16, timescale: 90000, config: new Uint8Array([1]), samples: [sample(0, 1), sample(1, 1, 6000), sample(2, 1, 3000)] });
    expect(find(file, 'ctts')).toBeGreaterThan(0);
  });
});
