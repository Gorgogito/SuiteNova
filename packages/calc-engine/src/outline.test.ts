import { describe, expect, it } from 'vitest';
import { group, groups, levelOf, maxLevel, showLevels, toggleGroup, ungroup } from './outline';
import { Workbook } from './workbook';

const sheet = () => new Workbook().sheets[0]!;

describe('outline', () => {
  it('groups and nests rows', () => {
    const s = sheet();
    group(s, 'row', 1, 5);
    group(s, 'row', 2, 3);
    expect(maxLevel(s, 'row')).toBe(2);
    expect(levelOf(s, 'row', 2)).toBe(2);
    expect(groups(s, 'row').map((g) => [g.level, g.from, g.to, g.summary])).toEqual([[1, 1, 5, 6], [2, 2, 3, 4]]);
  });
  it('collapses and expands a group with its button', () => {
    const s = sheet();
    group(s, 'row', 1, 3);
    toggleGroup(s, 'row', groups(s, 'row')[0]!);
    expect([...s.hiddenRows]).toEqual([1, 2, 3]);
    toggleGroup(s, 'row', groups(s, 'row')[0]!);
    expect(s.hiddenRows.size).toBe(0);
  });
  it('level buttons show up to a level', () => {
    const s = sheet();
    group(s, 'row', 1, 5);
    group(s, 'row', 2, 3);
    showLevels(s, 'row', 1);
    expect([...s.hiddenRows].sort()).toEqual([1, 2, 3, 4, 5]);
    showLevels(s, 'row', 2);
    expect([...s.hiddenRows].sort()).toEqual([2, 3]);
    showLevels(s, 'row', 3);
    expect(s.hiddenRows.size).toBe(0);
  });
  it('summary above puts the button before the group; ungroup shows the lines again', () => {
    const s = sheet();
    group(s, 'col', 2, 4);
    s.outline!.summaryRight = false;
    expect(groups(s, 'col')[0]!.summary).toBe(1);
    s.hiddenCols.add(3);
    ungroup(s, 'col', 2, 4);
    expect(s.hiddenCols.size).toBe(0);
    expect(maxLevel(s, 'col')).toBe(0);
  });
  it('an outline survives undo of a layout change', () => {
    const wb = new Workbook();
    const s = wb.sheets[0]!;
    const patch = wb.editLayout(s.id, (x) => void group(x, 'row', 0, 2));
    expect(maxLevel(s, 'row')).toBe(1);
    wb.applyPatch(patch, true);
    expect(maxLevel(s, 'row')).toBe(0);
  });
});

describe('SUBTOTAL leaves out other subtotals', () => {
  it('a grand subtotal over a range with subtotals counts the details once (as Excel)', () => {
    const wb = new Workbook();
    const id = wb.sheets[0]!.id;
    ['10', '20', '=SUBTOTAL(9,A1:A2)', '5', '=SUBTOTAL(9,A1:A4)'].forEach((v, i) => wb.setInput(id, i, 0, v));
    expect(wb.getValue(id, 2, 0)).toBe(30);
    expect(wb.getValue(id, 4, 0)).toBe(35);
  });
});
