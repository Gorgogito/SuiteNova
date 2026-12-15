import { describe, expect, it } from 'vitest';
import { newDeck } from './defaults';
import { addStrokes, eraseInk, inkElement, inkShape, inkStrokes, inkToShapes, readInkml } from './ink';
import { readPptx } from './pptx/read';
import { writePptx } from './pptx/write';
import type { InkEl, InkStroke } from './types';

const pen = (pts: number[], extra: Partial<InkStroke> = {}): InkStroke => ({ pts, color: '#e71224', w: 3, ...extra });
const path = (pts: [number, number][], steps = 12): number[] => {
  const out: number[] = [];
  for (let i = 0; i + 1 < pts.length; i++) for (let k = 0; k < steps; k++) out.push(pts[i]![0] + ((pts[i + 1]![0] - pts[i]![0]) * k) / steps, pts[i]![1] + ((pts[i + 1]![1] - pts[i]![1]) * k) / steps);
  return [...out, ...pts[pts.length - 1]!];
};

describe('tinta', () => {
  it('reads the difference encodings PowerPoint writes', () => {
    const xml = `<inkml:ink xmlns:inkml="http://www.w3.org/2003/InkML"><inkml:definitions><inkml:context xml:id="ctx0"><inkml:inkSource xml:id="s"><inkml:traceFormat><inkml:channel name="X" type="integer" units="cm"/><inkml:channel name="Y" type="integer" units="cm"/></inkml:traceFormat><inkml:channelProperties><inkml:channelProperty channel="X" name="resolution" value="1000" units="1/cm"/><inkml:channelProperty channel="Y" name="resolution" value="1000" units="1/cm"/></inkml:channelProperties></inkml:inkSource></inkml:context><inkml:brush xml:id="br0"><inkml:brushProperty name="width" value="0.1" units="cm"/><inkml:brushProperty name="color" value="#E71224"/></inkml:brush></inkml:definitions><inkml:trace contextRef="#ctx0" brushRef="#br0">2000 2000,'500'600,"0"-1200,0 1200,0-1200</inkml:trace></inkml:ink>`;
    const [s] = readInkml(xml);
    const cm = 72 / 2.54;
    expect(s!.pts.map((v) => Math.round((v / cm) * 1000))).toEqual([2000, 2000, 2500, 2600, 3000, 2000, 3500, 2600, 4000, 2000]);
    expect(s!.color).toBe('#e71224');
    expect(s!.w).toBeCloseTo(0.1 * cm, 2);
  });

  it('keeps the drawing through .pptx', async () => {
    const deck = newDeck();
    const el = inkElement([pen([100, 100, 150, 130, 200, 90]), pen([100, 200, 300, 200], { color: '#fffc00', w: 8, h: 16, hl: true })]);
    deck.slides[0]!.shapes.push(el);
    const bytes = (await writePptx(deck)).data;
    const back = (await readPptx(bytes)).deck.slides[0]!.shapes.find((e): e is InkEl => e.kind === 'ink')!;
    expect(back.strokes).toHaveLength(2);
    expect(back.strokes[1]!.hl).toBe(true);
    expect(back.xfrm!.x).toBeCloseTo(el.xfrm!.x, 1);
    expect(back.xfrm!.w).toBeCloseTo(el.xfrm!.w, 1);
    const a = inkStrokes(back)[0]!.pts;
    inkStrokes(el)[0]!.pts.forEach((v, i) => expect(a[i]!).toBeCloseTo(v, 0));
    // and again, now with the InkML that was read
    const again = (await readPptx((await writePptx((await readPptx(bytes)).deck)).data)).deck.slides[0]!.shapes.find((e) => e.kind === 'ink');
    expect(again).toBeTruthy();
  });

  it('erases whole strokes and adds more', () => {
    const el = inkElement([pen([0, 0, 100, 0]), pen([0, 50, 100, 50])]);
    expect(eraseInk(el, 50, 25)).toBe(el);
    const one = eraseInk(el, 50, 1)!;
    expect(one.strokes).toHaveLength(1);
    expect(eraseInk(one, 50, 50)).toBeNull();
    const more = addStrokes(el, [pen([200, 200, 220, 220])]);
    expect(more.strokes).toHaveLength(3);
    expect(inkStrokes(more)[0]!.pts[2]).toBeCloseTo(100);
  });

  it('turns rough drawings into shapes', () => {
    const rect = inkShape(pen(path([[10, 10], [110, 12], [108, 70], [12, 69], [11, 12]])));
    expect((rect?.geom as { prst?: string })?.prst).toBe('rect');
    const tri = inkShape(pen(path([[60, 10], [110, 90], [10, 90], [59, 11]])));
    expect((tri?.geom as { prst?: string })?.prst).toBe('triangle');
    const diamond = inkShape(pen(path([[60, 10], [110, 50], [60, 90], [10, 50], [60, 11]])));
    expect((diamond?.geom as { prst?: string })?.prst).toBe('diamond');
    const round: number[] = [];
    for (let a = 0; a <= 360; a += 10) round.push(100 + 60 * Math.cos((a * Math.PI) / 180), 100 + 40 * Math.sin((a * Math.PI) / 180));
    expect((inkShape(pen(round))?.geom as { prst?: string })?.prst).toBe('ellipse');
    const line = inkShape(pen(path([[100, 100], [20, 41]])));
    expect(line?.kind).toBe('cxn');
    expect(line?.xfrm).toMatchObject({ flipH: true, flipV: true });
    const zigzag = pen(path([[10, 10], [40, 60], [70, 10], [100, 60]]));
    expect(inkShape(zigzag)).toBeNull();
    expect(inkToShapes(inkElement([zigzag, pen(path([[0, 200], [200, 200]]))])).map((e) => e.kind)).toEqual(['cxn', 'ink']);
  });
});
