import { describe, expect, it } from 'vitest';
import { cycleReference } from './refcycle';

describe('F4 reference cycle', () => {
  it('goes through the four forms', () => {
    let t = '=A1';
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      const r = cycleReference(t, t.length, t.length)!;
      t = r.text;
      seen.push(t);
    }
    expect(seen).toEqual(['=$A$1', '=A$1', '=$A1', '=A1']);
  });
  it('acts on the reference at the caret only', () => {
    const r = cycleReference('=A1+B2', 3, 3)!; // caret right after A1
    expect(r.text).toBe('=$A$1+B2');
    expect(r.start).toBe(5);
    const r2 = cycleReference('=SUM(A1:B2)', 9, 9)!; // inside B2
    expect(r2.text).toBe('=SUM(A1:$B$2)');
  });
  it('acts on all references of a selection', () => {
    const r = cycleReference('=A1+B2', 1, 6)!;
    expect(r.text).toBe('=$A$1+$B$2');
  });
  it('ignores names, functions, strings and plain text', () => {
    expect(cycleReference('=LOG10(2)', 5, 5)).toBeNull();
    expect(cycleReference('="A1"', 3, 3)).toBeNull();
    expect(cycleReference('A1', 2, 2)).toBeNull();
    expect(cycleReference('=Hoja1!A1', 9, 9)!.text).toBe('=Hoja1!$A$1');
  });
});
