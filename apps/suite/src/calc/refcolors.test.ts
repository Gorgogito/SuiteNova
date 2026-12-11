import { describe, expect, it } from 'vitest';
import { callAtCaret } from './argshelp';
import { refTokens } from './refcolors';

describe('reference colours', () => {
  it('finds references and ranges in order', () => {
    const t = '=SUM(A1:B2)+C3*$D$4';
    expect(refTokens(t).map((x) => t.slice(x.start, x.end))).toEqual(['A1:B2', 'C3', '$D$4']);
  });
  it('skips text, functions with digits and names', () => {
    const t = '=LOG10(A1)&"B2 C3"&Hoja1!D5&LOG(2)';
    expect(refTokens(t).map((x) => t.slice(x.start, x.end))).toEqual(['A1', 'Hoja1!D5']);
  });
  it('not a formula, no references', () => expect(refTokens('A1')).toEqual([]));
});

describe('argument help', () => {
  it('knows the function and the argument', () => {
    expect(callAtCaret('=SUMA(A1;', 9, ';')).toEqual({ name: 'SUMA', arg: 1 });
    expect(callAtCaret('=SI(A1>0;SUMA(B1;B2);', 21, ';')).toEqual({ name: 'SI', arg: 2 });
    expect(callAtCaret('=SI(A1>0;SUMA(B1;B2);', 17, ';')).toEqual({ name: 'SUMA', arg: 1 });
  });
  it('ignores separators in text and groups without a function', () => {
    expect(callAtCaret('=CONCAT("a;b";', 14, ';')).toEqual({ name: 'CONCAT', arg: 1 });
    expect(callAtCaret('=(1+2', 5, ';')).toBeNull();
    expect(callAtCaret('=SUMA(1)', 8, ';')).toBeNull();
  });
});
