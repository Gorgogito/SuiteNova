import { BUILTIN_FORMATS, type Border, type Style, type Workbook } from '@suitenova/calc-engine';
import { INDEXED_COLORS } from './colors';

export interface BinFont {
  name: string;
  size: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  strike: boolean;
  color?: string;
}

export interface BinXf {
  font: number;
  fmt: number;
  fill?: string;
  top?: Border;
  right?: Border;
  bottom?: Border;
  left?: Border;
  hAlign?: string;
  vAlign?: string;
  wrap: boolean;
  indent: number;
  rotation: number;
  locked: boolean;
  hidden: boolean;
}

const BUILTIN = new Map<string, number>();
for (const [id, code] of Object.entries(BUILTIN_FORMATS)) if (Number(id) > 0 && Number(id) <= 49 && !BUILTIN.has(code)) BUILTIN.set(code, Number(id));

/** The fonts, number formats, colours and cell formats of a book, numbered the way the binary formats want them. */
export class BinStyleBook {
  readonly fonts: BinFont[] = [];
  readonly customFormats: string[] = [];
  readonly xfs: BinXf[] = [];
  readonly colors: string[] = [];
  private fontIx = new Map<string, number>();
  private fmtIx = new Map<string, number>();
  private xfIx = new Map<number, number>();
  private colorIx = new Map<string, number>();

  constructor(private wb: Workbook) {
    this.fontOf({});
    this.xfOf(0);
  }

  private fontOf(s: Style): number {
    const f: BinFont = { name: s.fontName ?? this.wb.defaultFont.name, size: s.fontSize ?? this.wb.defaultFont.size, bold: !!s.bold, italic: !!s.italic, underline: !!s.underline, strike: !!s.strike, color: s.color };
    const key = JSON.stringify(f);
    let i = this.fontIx.get(key);
    if (i === undefined) {
      i = this.fonts.length;
      this.fonts.push(f);
      this.fontIx.set(key, i);
      if (f.color) this.useColor(f.color);
    }
    return i;
  }

  /** Number of a number format: the built-in id when there is one, or a custom one from 164. */
  fmtOf(code: string | undefined): number {
    if (!code || code === 'General') return 0;
    const b = BUILTIN.get(code);
    if (b !== undefined) return b;
    let i = this.fmtIx.get(code);
    if (i === undefined) {
      i = 164 + this.customFormats.length;
      this.customFormats.push(code);
      this.fmtIx.set(code, i);
    }
    return i;
  }

  private useColor(c: string): void {
    const k = c.toLowerCase();
    if (!this.colorIx.has(k)) {
      this.colorIx.set(k, this.colors.length);
      this.colors.push(k);
    }
  }

  /** The cell format (XF) of a style of the engine; the index counts from the default one at 0. */
  xfOf(styleId: number): number {
    const hit = this.xfIx.get(styleId);
    if (hit !== undefined) return hit;
    const s = this.wb.styles.get(styleId);
    for (const c of [s.bg, s.top?.color, s.right?.color, s.bottom?.color, s.left?.color]) if (c) this.useColor(c);
    const xf: BinXf = {
      font: this.fontOf(s),
      fmt: this.fmtOf(s.numFmt),
      fill: s.bg,
      top: s.top,
      right: s.right,
      bottom: s.bottom,
      left: s.left,
      hAlign: s.hAlign,
      vAlign: s.vAlign,
      wrap: !!s.wrap,
      indent: s.indent ?? 0,
      rotation: s.rotation ?? 0,
      locked: s.locked !== false,
      hidden: !!s.hidden,
    };
    const i = this.xfs.length;
    this.xfs.push(xf);
    this.xfIx.set(styleId, i);
    return i;
  }

  /** The slot of the legacy palette (8–63) of a colour: its own when the book uses 56 or fewer, the nearest otherwise. */
  paletteIndex(c: string | undefined): number | undefined {
    if (!c) return undefined;
    const k = c.toLowerCase();
    const i = this.colorIx.get(k);
    if (i !== undefined && i < 56) return 8 + i;
    return 8 + this.nearest(k);
  }

  /** The 56 colours of the palette: the ones of the book first, the standard ones after. */
  palette(): string[] {
    const out = this.colors.slice(0, 56).map((c) => c.replace('#', ''));
    for (let i = out.length; i < 56; i++) out.push(INDEXED_COLORS[8 + i]!.toLowerCase());
    return out;
  }

  private nearest(hex: string): number {
    const pal = this.palette();
    const n = parseInt(hex.replace('#', ''), 16);
    let best = 0;
    let bd = Infinity;
    pal.forEach((p, i) => {
      const m = parseInt(p, 16);
      const d = ((n >> 16) - (m >> 16)) ** 2 + (((n >> 8) & 255) - ((m >> 8) & 255)) ** 2 + ((n & 255) - (m & 255)) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    return best;
  }
}

export const BORDER_CODE: Record<string, number> = { thin: 1, medium: 2, dashed: 3, dotted: 4, thick: 5, double: 6, hair: 7 };
export const H_CODE: Record<string, number> = { general: 0, left: 1, center: 2, right: 3, fill: 4, justify: 5 };
export const V_CODE: Record<string, number> = { top: 0, middle: 1, bottom: 2 };
