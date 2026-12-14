import { describe, expect, it } from 'vitest';
import { newDeck } from './defaults';
import { readPptx } from './pptx/read';
import { writePptx } from './pptx/write';
import { kindOf, makeTransition, optionOf, TRANSITION_KINDS, transitionXml } from './transitions';

const kind = (id: string) => TRANSITION_KINDS.find((k) => k.id === id)!;
const all = TRANSITION_KINDS.flatMap((k) => (k.options ?? [undefined]).map((o) => ({ k, o })));

async function roundTrip(transitions: ReturnType<typeof makeTransition>[], assets = {}) {
  const d = newDeck();
  const slides = transitions.map((transition, i) => ({ ...d.slides[0]!, id: `s${i}`, transition }));
  const { data } = await writePptx({ ...d, assets, slides });
  return (await readPptx(data)).deck;
}

describe('transitions', () => {
  it('has a label and a kind of its own for every option', () => {
    expect(new Set(TRANSITION_KINDS.map((k) => k.id)).size).toBe(TRANSITION_KINDS.length);
    for (const { k, o } of all) {
      const t = makeTransition(k, o);
      expect(kindOf(t)?.id, k.id).toBe(k.id);
      if (o) expect(optionOf(t)?.label, k.id).toBe(o.label);
    }
  });

  it('comes back from a file as it was chosen', async () => {
    const deck = await roundTrip(all.map(({ k, o }) => makeTransition(k, o)));
    expect(deck.slides.map((s) => `${kindOf(s.transition)?.id} ${optionOf(s.transition)?.label ?? ''}`)).toEqual(all.map(({ k, o }) => `${k.id} ${o?.label ?? ''}`));
  });

  it('writes the newer kinds with a fade for older programs', () => {
    const xml = transitionXml(makeTransition(kind('morph'), kind('morph').options![1]));
    expect(xml).toContain('<p159:morph option="byWord"/>');
    expect(xml).toContain('Requires="p159"');
    expect(xml).toContain('<p:fade/>');
    expect(transitionXml(makeTransition(kind('curtains')))).toContain('<p15:prstTrans prst="curtains"/>');
  });

  // PowerPoint does not open the file without it
  it.each(['gallery', 'conveyor', 'ferris', 'switch', 'flip'])('writes the direction of %s even when it is the default', (id) => {
    expect(transitionXml(makeTransition(kind(id)))).toContain('dir="l"');
  });

  it('keeps the sound, pointing at the file of the new package', async () => {
    const asset = { id: 'a1', name: 'clic.wav', mime: 'audio/wav', data: new Uint8Array([1, 2, 3, 4]) };
    const t = { ...makeTransition(kind('fade')), sound: { src: 'a1', name: 'clic.wav', loop: true } };
    const first = await roundTrip([t], { a1: asset });
    // saved again with its original XML still there: the relationship must be rewritten
    const second = (await readPptx((await writePptx(first)).data)).deck;
    const sound = second.slides[0]!.transition!.sound as { src: string; loop?: boolean };
    expect(sound.loop).toBe(true);
    expect([...second.assets[sound.src]!.data]).toEqual([1, 2, 3, 4]);
  });
});
