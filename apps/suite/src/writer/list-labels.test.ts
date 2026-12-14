import { describe, expect, it } from 'vitest';
import { numberWidth } from './list-labels';

describe('text after a list number', () => {
  it('stays at the indent when the number fits before it', () => {
    expect(numberWidth(20, 0, 24, [])).toBeNull();
    expect(numberWidth(24, 0, 24, [])).toBeNull();
  });

  it('goes to the next tab stop when the number runs past the indent', () => {
    // default stops every 48 px; the number starts at 24
    expect(numberWidth(60, 24, 48, [])).toBe(72);
    // a tab stop of the paragraph comes first
    expect(numberWidth(60, 24, 48, [150, 100])).toBe(76);
  });
});
