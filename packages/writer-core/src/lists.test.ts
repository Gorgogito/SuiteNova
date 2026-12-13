import { describe, expect, it } from 'vitest';
import { formatNumber, levelLabel, listItems, newListId, plainLevel, type ListDef } from './lists';
import { nodeTypes, writerSchema as schema } from './schema';

const p = (text: string) => nodeTypes.paragraph!.create(null, schema.text(text));
const li = (...children: ReturnType<typeof p>[]) => nodeTypes.list_item!.create(null, children);
const doc = (...blocks: ReturnType<typeof p>[]) => nodeTypes.doc!.create(null, nodeTypes.section!.createAndFill(null, blocks)!);
const labels = (d: ReturnType<typeof doc>) => listItems(d).map((i) => i.label);

const chain: ListDef = {
  id: newListId(),
  levels: Array.from({ length: 9 }, (_, i) => ({ ...plainLevel(false, 'decimal', i), text: `${Array.from({ length: i + 1 }, (_, k) => `%${k + 1}`).join('.')}.` })),
};

describe('list numbering', () => {
  it('writes each number format as Word does', () => {
    expect(formatNumber(28, 'lowerLetter')).toBe('bb');
    expect(formatNumber(14, 'upperRoman')).toBe('XIV');
    expect(formatNumber(4, 'decimalZero')).toBe('04');
    expect(formatNumber(2, 'ordinal')).toBe('2º');
    expect(formatNumber(2, 'none')).toBe('');
  });

  it('joins the levels of a label, and writes them as figures in a legal level', () => {
    const levels = Array.from({ length: 9 }, (_, i) => plainLevel(false, 'upperRoman', i));
    levels[1] = { ...levels[1]!, fmt: 'decimalZero', text: '%1.%2' };
    expect(levelLabel(levels, 1, [2, 3])).toBe('II.03');
    levels[1] = { ...levels[1]!, legal: true };
    expect(levelLabel(levels, 1, [2, 3])).toBe('2.03');
  });

  it('continues a definition across lists, starting the lower levels again', () => {
    const inner = (text: string) => nodeTypes.ordered_list!.create(null, li(p(text)));
    const list = (...items: ReturnType<typeof li>[]) => nodeTypes.ordered_list!.create({ def: chain }, items);
    const d = doc(list(li(p('a'), inner('b')), li(p('c'), inner('d'))), p('between'), list(li(p('e'))));
    expect(labels(d)).toEqual(['1.', '1.1.', '2.', '2.1.', '3.']);
  });

  it('starts again where a list says so', () => {
    const d = doc(
      nodeTypes.ordered_list!.create({ def: chain }, li(p('a'))),
      nodeTypes.ordered_list!.create({ def: chain, restart: 7 }, [li(p('b')), li(p('c'))]),
    );
    expect(labels(d)).toEqual(['1.', '7.', '8.']);
  });

  it('numbers the lists without a definition from their own start', () => {
    const d = doc(nodeTypes.ordered_list!.create({ start: 3, format: 'lowerLetter' }, [li(p('a')), li(p('b'))]), nodeTypes.bullet_list!.create(null, li(p('c'))));
    expect(labels(d)).toEqual(['c.', 'd.', '•']);
  });
});
