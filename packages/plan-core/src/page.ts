/**
 * Page setup: the paper, its margins, how much the drawing is reduced, the texts at the top and bottom of every sheet and
 * the legend of the Gantt chart. It is kept in the project file.
 */

/** Width and height in millimetres, standing up. */
export const PAPERS = {
  a4: [210, 297],
  a3: [297, 420],
  letter: [215.9, 279.4],
  legal: [215.9, 355.6],
  tabloid: [279.4, 431.8],
} as const;
export type PaperId = keyof typeof PAPERS;
export const PAPER_NAMES: Record<PaperId, string> = { a4: 'A4', a3: 'A3', letter: 'Carta', legal: 'Oficio (legal)', tabloid: 'Tabloide' };

export interface PageText {
  left: string;
  center: string;
  right: string;
}
export const PAGE_PLACES = ['left', 'center', 'right'] as const;

export interface PageMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PageSetup {
  paper: PaperId;
  landscape: boolean;
  /** Millimetres. */
  margins: PageMargins;
  /** Size of the drawing, in percent of the size on screen. */
  scale: number;
  /** When given, the scale is the largest (up to 100 %) that fits the chart in this many sheets across and down. */
  fit?: { wide: number; tall: number };
  header: PageText;
  footer: PageText;
  /** A key to the bars at the bottom of every sheet. */
  legend: boolean;
  /** The name of the tasks is repeated on the sheets that carry the rest of the chart. */
  repeatName: boolean;
  /** The table is printed beside the chart (otherwise only the names go with it). */
  table: boolean;
}

export const MIN_PAGE_SCALE = 10;
export const MAX_PAGE_SCALE = 200;

export const defaultPage = (): PageSetup => ({
  paper: 'a4',
  landscape: true,
  margins: { top: 10, right: 10, bottom: 10, left: 10 },
  scale: 75,
  header: { left: '&[Proyecto]', center: '', right: '' },
  footer: { left: '', center: '', right: '&[Paginación]' },
  legend: true,
  repeatName: true,
  table: true,
});

/** The size of the sheet and of what is inside its margins, in millimetres. */
export function paperSize(setup: Pick<PageSetup, 'paper' | 'landscape' | 'margins'>): { width: number; height: number; innerWidth: number; innerHeight: number } {
  const [short, long] = PAPERS[setup.paper];
  const width = setup.landscape ? long : short;
  const height = setup.landscape ? short : long;
  return { width, height, innerWidth: width - setup.margins.left - setup.margins.right, innerHeight: height - setup.margins.top - setup.margins.bottom };
}

/** What can be written in a header or a footer as `&[Name]`, in Spanish or English. */
export const PAGE_FIELDS = ['project', 'page', 'pages', 'pageOf', 'date', 'time', 'start', 'finish', 'statusDate'] as const;
export type PageField = (typeof PAGE_FIELDS)[number];
const FIELD_NAMES: Record<PageField, [string, string]> = {
  project: ['Proyecto', 'Project'],
  page: ['Página', 'Page'],
  pages: ['Páginas', 'Pages'],
  pageOf: ['Paginación', 'PageOfPages'],
  date: ['Fecha', 'Date'],
  time: ['Hora', 'Time'],
  start: ['Comienzo', 'Start'],
  finish: ['Fin', 'Finish'],
  statusDate: ['FechaDeEstado', 'StatusDate'],
};
const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ\s]/g, '').toLowerCase();
const BY_NAME = new Map<string, PageField>(PAGE_FIELDS.flatMap((f) => FIELD_NAMES[f].map((n) => [plain(n), f] as [string, PageField])));

/** The way of writing a field in the language of the program. */
export const pageFieldCode = (field: PageField, english = false): string => `&[${FIELD_NAMES[field][english ? 1 : 0]}]`;

/** The text of a header or footer with its fields replaced; a name that is not a field is left as written. */
export function fillPageText(text: string, values: Partial<Record<PageField, string>>): string {
  return text.replace(/&\[([^\]]*)\]/g, (all, name: string) => {
    const f = BY_NAME.get(plain(name));
    return f ? (values[f] ?? '') : all;
  });
}

const within = (v: unknown, min: number, max: number, other: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : other);
const line = (v: unknown, other: string): string => (typeof v === 'string' ? v.replace(/[\r\n]+/g, ' ').slice(0, 200) : other);

/** A page setup read from a file, with anything wrong replaced by the usual value. */
export function sanitizePage(raw: unknown): PageSetup | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, any>;
  const d = defaultPage();
  const paper: PaperId = typeof r.paper === 'string' && r.paper in PAPERS ? (r.paper as PaperId) : d.paper;
  const landscape = r.landscape !== false;
  const [short, long] = PAPERS[paper];
  // the margins can never eat more than the sheet: at least a third of each side stays for the drawing
  const maxX = (landscape ? long : short) / 3;
  const maxY = (landscape ? short : long) / 3;
  const margins = {
    top: within(r.margins?.top, 0, maxY, d.margins.top),
    right: within(r.margins?.right, 0, maxX, d.margins.right),
    bottom: within(r.margins?.bottom, 0, maxY, d.margins.bottom),
    left: within(r.margins?.left, 0, maxX, d.margins.left),
  };
  const texts = (v: any, other: PageText): PageText => ({ left: line(v?.left, other.left), center: line(v?.center, other.center), right: line(v?.right, other.right) });
  return {
    paper,
    landscape,
    margins,
    scale: Math.round(within(r.scale, MIN_PAGE_SCALE, MAX_PAGE_SCALE, d.scale)),
    ...(r.fit && typeof r.fit === 'object' ? { fit: { wide: Math.round(within(r.fit.wide, 1, 50, 1)), tall: Math.round(within(r.fit.tall, 1, 200, 1)) } } : {}),
    header: texts(r.header, d.header),
    footer: texts(r.footer, d.footer),
    legend: r.legend !== false,
    repeatName: r.repeatName !== false,
    table: r.table !== false,
  };
}
