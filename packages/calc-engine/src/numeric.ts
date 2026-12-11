/** Excel returns an exact 0 when a sum or difference cancels down to rounding noise (0.1+0.2-0.3). */
export function snapZero(r: number, a: number, b: number): number {
  if (r === 0) return 0;
  const m = Math.max(Math.abs(a), Math.abs(b));
  return Math.abs(r) < m * 8.9e-16 ? 0 : r;
}

/** x^y with Excel's handling of odd roots of negative numbers ((-8)^(1/3) = -2). */
export function powExcel(x: number, y: number): number {
  if (x < 0 && !Number.isInteger(y) && y !== 0) {
    const inv = 1 / y;
    const k = Math.round(inv);
    if (Math.abs(inv - k) < 1e-9 && Math.abs(k) % 2 === 1) return -Math.pow(-x, y);
  }
  return Math.pow(x, y);
}
