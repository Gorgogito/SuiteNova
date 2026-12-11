import { describe, expect, it } from 'vitest';
import { parseA1 } from './addr';
import { type Scalar } from './values';
import { Workbook } from './workbook';

function ev(formula: string): Scalar {
  const w = new Workbook();
  const id = w.sheets[0]!.id;
  const p = parseA1('Z99')!;
  w.setInput(id, p.row, p.col, `=${formula}`);
  return w.getValue(id, p.row, p.col);
}

// Expected values come from Microsoft Excel 16.0 (compared on 2026-12-11).
describe('Excel parity: arithmetic', () => {
  it('cancels rounding noise in sums and differences', () => {
    expect(ev('(0.1+0.2)-0.3')).toBe(0);
    expect(ev('0.1+0.2=0.3')).toBe(true);
    expect(ev('1-0.9-0.1')).toBe(0);
    expect(ev('1E15+1-1E15')).toBe(1);
    expect(ev('0.3-0.1')).toBeCloseTo(0.2, 15);
  });
  it('odd roots of negative numbers', () => {
    expect(ev('POWER(-8,1/3)')).toBe(-2);
    expect(ev('(-27)^(1/3)')).toBeCloseTo(-3, 12);
  });
  it('keeps 15 digits of a typed number', () => {
    expect(ev('INT(8.9999999999999999)')).toBe(8);
    expect(ev('123456789012345678')).toBe(123456789012345000);
  });
});

describe('Excel parity: text', () => {
  it('compares accented letters by language rules', () => {
    expect(ev('"é">"f"')).toBe(false);
    expect(ev('"ñ"<"o"')).toBe(true);
    expect(ev('"ñ">"n"')).toBe(true);
    expect(ev('"a"="A"')).toBe(true);
    expect(ev('"a"="á"')).toBe(false);
    expect(ev('MATCH("é",{"e","f"},1)')).toBe(1);
    expect(ev('INDEX(SORT({"f";"é";"e";"a"}),3)')).toBe('é');
  });
  it('upper and lower case one character at a time', () => {
    expect(ev('UPPER("straße")')).toBe('STRAßE');
    expect(ev('LOWER("İ")')).toBe('i');
    expect(ev('UPPER("año")')).toBe('AÑO');
  });
  it('CHAR and CODE use Windows-1252', () => {
    expect(ev('CHAR(128)')).toBe('€');
    expect(ev('CODE("€")')).toBe(128);
    expect(ev('CHAR(233)')).toBe('é');
  });
});

describe('Excel parity: functions', () => {
  it('CEILING.MATH and FLOOR.MATH mode', () => {
    expect(ev('CEILING.MATH(-2.5,2)')).toBe(-2);
    expect(ev('CEILING.MATH(-2.5,2,1)')).toBe(-4);
    expect(ev('FLOOR.MATH(-2.5,2)')).toBe(-4);
    expect(ev('FLOOR.MATH(-2.5,2,1)')).toBe(-2);
    expect(ev('CEILING.MATH(4.3)')).toBe(5);
    expect(ev('FLOOR.MATH(4.7)')).toBe(4);
  });
  it('WEEKNUM system 21 is the ISO week', () => {
    expect(ev('WEEKNUM(45000,21)')).toBe(11);
    expect(ev('WEEKNUM(45000)')).toBe(11);
  });
  it('TYPE of an array is 64', () => {
    expect(ev('TYPE({1,2})')).toBe(64);
    expect(ev('TYPE("a")')).toBe(2);
    expect(ev('TYPE(1/0)')).toBe(16);
  });
  it('SMALL truncates k', () => {
    expect(ev('SMALL({1,2,3},1.9)')).toBe(1);
  });
});

describe('Excel parity: where the rounding noise is cancelled', () => {
  it('only when the last step of the formula is a sum or difference', () => {
    expect(ev('SUM(0.1,0.2,-0.3)')).toBe(0);
    expect(ev('SUM({0.1,0.2,-0.3})')).toBe(0);
    expect(ev('0.1+0.2-0.3+0')).toBeCloseTo(5.55e-17, 18);
    expect(ev('(0.1+0.2-0.3)*1E10')).toBeCloseTo(5.55e-7, 9);
    expect(ev('ROUND(0.1+0.2-0.3,20)')).toBeCloseTo(5.55e-17, 18);
  });
  it('INT works at 15 digits', () => {
    expect(ev('INT(0.57*100)')).toBe(57);
    expect(ev('INT((0.1+0.7)*10)')).toBe(8);
    expect(ev('INT(-2.5)')).toBe(-3);
  });
  it('LARGE counts from the other end; logical functions ignore typed text', () => {
    expect(ev('LARGE({1,2,3},1.9)')).toBe(2);
    expect(ev('AND(TRUE,"x")')).toBe(true);
    expect(ev('AND("x")')).toMatchObject({ code: '#VALUE!' });
    expect(ev('TYPE({1;2})')).toBe(64);
  });
});

describe('Excel parity: bond and depreciation functions', () => {
  const d = (y: number, m: number, day: number) => `DATE(${y},${m},${day})`;
  it('AMORLINC and AMORDEGRC (examples checked in Excel)', () => {
    expect(ev(`AMORLINC(2400,${d(2008, 8, 19)},${d(2008, 12, 31)},300,1,0.15,1)`)).toBeCloseTo(360, 6);
    expect(ev(`AMORDEGRC(2400,${d(2008, 8, 19)},${d(2008, 12, 31)},300,1,0.15,1)`)).toBe(776); // measured in Excel
    expect(ev(`AMORDEGRC(5000,${d(2021, 1, 1)},${d(2021, 6, 30)},500,3,0.2,0)`)).toBe(721);
    expect(ev(`AMORDEGRC(5000,${d(2021, 1, 1)},${d(2021, 6, 30)},500,5,0.2,0)`)).toBe(0);
    expect(ev(`AMORDEGRC(1000,${d(2022, 5, 5)},${d(2022, 12, 31)},100,2,0.3,0)`)).toBe(194);
  });
  it('ODDFPRICE, ODDLPRICE and ODDLYIELD', () => {
    expect(ev(`ODDFPRICE(${d(2008, 11, 11)},${d(2021, 3, 1)},${d(2008, 10, 15)},${d(2009, 3, 1)},0.0785,0.0625,100,2,1)`)).toBeCloseTo(113.597717, 4);
    expect(ev(`ODDLPRICE(${d(2008, 2, 7)},${d(2008, 6, 15)},${d(2007, 10, 15)},0.0375,0.0405,100,2,0)`)).toBeCloseTo(99.87829, 4);
    // the yield of the price gives the yield back
    const lastPrice = ev(`ODDLPRICE(${d(2008, 2, 7)},${d(2008, 6, 15)},${d(2007, 10, 15)},0.0375,0.0405,100,2,0)`) as number;
    expect(ev(`ODDLYIELD(${d(2008, 2, 7)},${d(2008, 6, 15)},${d(2007, 10, 15)},0.0375,${lastPrice},100,2,0)`)).toBeCloseTo(0.0405, 9);
    const firstPrice = ev(`ODDFPRICE(${d(2008, 11, 11)},${d(2021, 3, 1)},${d(2008, 10, 15)},${d(2009, 3, 1)},0.0785,0.0625,100,2,1)`) as number;
    expect(ev(`ODDFYIELD(${d(2008, 11, 11)},${d(2021, 3, 1)},${d(2008, 10, 15)},${d(2009, 3, 1)},0.0785,${firstPrice},100,2,1)`)).toBeCloseTo(0.0625, 9);
  });
  it('BAHTTEXT', () => {
    expect(ev('BAHTTEXT(1234.56)')).toBe('หนึ่งพันสองร้อยสามสิบสี่บาทห้าสิบหกสตางค์');
    expect(ev('BAHTTEXT(11)')).toBe('สิบเอ็ดบาทถ้วน');
    expect(ev('BAHTTEXT(0)')).toBe('ศูนย์บาทถ้วน');
  });
});

describe('Spanish names of the new functions (as Excel writes them)', () => {
  it('translates both ways', async () => {
    const { localizeFormula, canonicalFormula } = await import('./locale');
    expect(localizeFormula('AMORDEGRC(1,2,3,4,5,6)', 'es')).toBe('AMORTIZ.PROGRE(1;2;3;4;5;6)');
    expect(canonicalFormula('PRECIO.PER.IRREGULAR.1(1;2;3;4;5;6;7;8)', 'es')).toBe('ODDFPRICE(1,2,3,4,5,6,7,8)');
    expect(canonicalFormula('TEXTOBAHT(1)', 'es')).toBe('BAHTTEXT(1)');
  });
});
