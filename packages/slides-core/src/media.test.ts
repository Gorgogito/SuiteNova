import { describe, expect, it } from 'vitest';
import { newDeck } from './defaults';
import { newMedia } from './factory';
import { readPptx } from './pptx/read';
import { writePptx } from './pptx/write';
import type { MediaEl, Slide } from './types';

const asset = { id: 'a1', name: 'voz.wav', mime: 'audio/wav', data: new Uint8Array([1, 2, 3, 4]) };

async function save(el: Partial<MediaEl>, slide: Partial<Slide> = {}) {
  const d = newDeck();
  const media = { ...newMedia('audio', 'a1', 'audio/wav', 10, 10, 36, 36), ...el };
  const slides = [{ ...d.slides[0]!, shapes: [...d.slides[0]!.shapes, media], ...slide }];
  const { data } = await writePptx({ ...d, assets: { a1: asset }, slides });
  return (await readPptx(data)).deck;
}
const mediaOf = (s: Slide) => s.shapes.find((e): e is MediaEl => e.kind === 'media')!;

describe('how sound and video play', () => {
  it('is kept in the file', async () => {
    const back = mediaOf((await save({ autoplay: true, loop: true, hideWhenStopped: true, volume: 0.3, trimStart: 500, trimEnd: 250 })).slides[0]!);
    expect(back).toMatchObject({ autoplay: true, loop: true, hideWhenStopped: true, volume: 0.3, trimStart: 500, trimEnd: 250 });
    expect(mediaOf((await save({ mute: true })).slides[0]!)).toMatchObject({ mute: true });
  });

  it('keeps the moment of each recorded click', async () => {
    expect((await save({}, { clickTimes: [1414, 3000] })).slides[0]!.clickTimes).toEqual([1414, 3000]);
  });

  it('survives an edit of the animations of the slide', async () => {
    const first = await save({ autoplay: true, volume: 0.3 });
    const s = first.slides[0]!;
    const edited = { ...first, slides: [{ ...s, timing: { effects: s.timing!.effects, rawXml: undefined } }] };
    const back = (await readPptx((await writePptx(edited)).data)).deck.slides[0]!;
    expect(mediaOf(back)).toMatchObject({ autoplay: true, volume: 0.3 });
    expect(back.timing!.effects.filter((e) => e.cls === 'mediacall')).toHaveLength(1);
  });
});
