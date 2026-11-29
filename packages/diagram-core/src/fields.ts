import type { DataField, Diagram } from './model';

/*
 * Fields in a text: `{{name}}` shows a datum of the shape, or one of these about the page and the drawing.
 */

export interface FieldContext {
  /** Number of the page among those that are not backgrounds, and how many there are. */
  page: number;
  pages: number;
  pageName: string;
  /** Name of the drawing. */
  file: string;
  now: Date;
}

export type FieldName = 'página' | 'páginas' | 'nombre de página' | 'fecha' | 'hora' | 'documento';

export const FIELDS: FieldName[] = ['página', 'páginas', 'nombre de página', 'fecha', 'hora', 'documento'];

const ALIASES: Record<string, FieldName> = { page: 'página', pages: 'páginas', 'page name': 'nombre de página', date: 'fecha', time: 'hora', document: 'documento', file: 'documento', pagina: 'página', paginas: 'páginas', 'nombre de pagina': 'nombre de página' };

/** The field a name between braces stands for, if any. */
export function fieldNamed(name: string): FieldName | null {
  const n = name.trim().toLowerCase();
  return (FIELDS as string[]).includes(n) ? (n as FieldName) : (ALIASES[n] ?? null);
}

/** What a name between braces shows: a datum of the shape first, else a field of the page; nothing if neither. */
export function fieldText(name: string, data?: DataField[], fields?: FieldContext): string | undefined {
  const d = data?.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
  if (d) return d.value;
  const f = fields ? fieldNamed(name) : null;
  return f ? fieldValue(f, fields!) : undefined;
}

const two = (n: number) => String(n).padStart(2, '0');

export function fieldValue(field: FieldName, c: FieldContext): string {
  switch (field) {
    case 'página': return String(c.page);
    case 'páginas': return String(c.pages);
    case 'nombre de página': return c.pageName;
    case 'fecha': return `${two(c.now.getDate())}/${two(c.now.getMonth() + 1)}/${c.now.getFullYear()}`;
    case 'hora': return `${two(c.now.getHours())}:${two(c.now.getMinutes())}`;
    case 'documento': return c.file;
  }
}

/**
 * What the fields of one page show. The shapes of a background ask with the page they are drawn behind, so that its
 * number and name come out on each page.
 */
export function fieldsOf(d: Pick<Diagram, 'name' | 'pages'>, pageId: string, now: Date = new Date(), file?: string): FieldContext {
  const front = d.pages.filter((p) => !p.isBackground);
  const page = d.pages.find((p) => p.id === pageId) ?? d.pages[0]!;
  const i = front.indexOf(page);
  return { page: i < 0 ? 1 : i + 1, pages: Math.max(1, front.length), pageName: page.name, file: file ?? d.name, now };
}
