import { describe, expect, it } from 'vitest';
import { SPLIT_DEFAULTS, splitGrid, splitLine, type SplitOptions } from './textsplit';

const o = (p: Partial<SplitOptions>): SplitOptions => ({ ...SPLIT_DEFAULTS, tab: false, ...p });

// The expected pieces were measured with Excel 16 (Range.TextToColumns).
describe('splitting text', () => {
  it('commas, empty fields and consecutive delimiters', () => {
    expect(splitLine('a,b,,c', o({ comma: true }))).toEqual(['a', 'b', '', 'c']);
    expect(splitLine('a,b,,c', o({ comma: true, consecutive: true }))).toEqual(['a', 'b', 'c']);
    expect(splitLine('a,b,', o({ comma: true }))).toEqual(['a', 'b', '']);
  });
  it('text qualifiers keep delimiters and doubled quotes', () => {
    expect(splitLine('a,"b,c",d', o({ comma: true }))).toEqual(['a', 'b,c', 'd']);
    expect(splitLine('a,"b""c",d', o({ comma: true }))).toEqual(['a', 'b"c', 'd']);
    expect(splitLine("a,'b,c',d", o({ comma: true, qualifier: "'" }))).toEqual(['a', 'b,c', 'd']);
  });
  it('several delimiters at once and any other character', () => {
    expect(splitLine('a, b ,c', o({ comma: true, space: true }))).toEqual(['a', '', 'b', '', 'c']);
    expect(splitLine('a|b|c', o({ other: '|' }))).toEqual(['a', 'b', 'c']);
    expect(splitLine('a, b', o({ comma: true }))).toEqual(['a', ' b']);
  });
  it('fixed width', () => {
    expect(splitLine('Ana  34Lima', o({ kind: 'fixed', breaks: [5, 7] }))).toEqual(['Ana  ', '34', 'Lima']);
  });
  it('types the pieces', () => {
    const g = splitGrid(['1,2.5,abc,01,TRUE'], o({ comma: true }), false)[0]!;
    expect(g.map((x) => x.value)).toEqual([1, 2.5, 'abc', 1, true]);
    expect(splitGrid(['01,x'], o({ comma: true, types: ['text'] }), false)[0]![0]!.value).toBe('01');
    expect(splitGrid(['a,b,c'], o({ comma: true, types: ['general', 'skip'] }), false)[0]!.length).toBe(2);
  });
});
