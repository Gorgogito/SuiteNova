/** Units are CSS pixels (96 per inch). The y axis points down. */

export type Dash = 'solid' | 'dash' | 'dot' | 'dashdot';
export type Arrow = 'none' | 'arrow' | 'open' | 'diamond' | 'diamondOpen' | 'oval' | 'bar';
export type Routing = 'straight' | 'elbow' | 'curve';

export interface Style {
  /** Colour or "none". */
  fill: string;
  stroke: string;
  strokeWidth: number;
  dash: Dash;
  /** 0–1. */
  opacity: number;
  shadow: boolean;
  /** The fill shades from `fill` to another colour. */
  gradient?: Gradient;
}

export interface Gradient {
  color: string;
  /** Degrees, clockwise: 0 goes left to right, 90 top to bottom. */
  angle: number;
  /** From the middle outwards. */
  radial?: boolean;
}

export type QuickColor = 'dk1' | 'accent1' | 'accent2' | 'accent3' | 'accent4' | 'accent5' | 'accent6';
export type QuickKind = 'outline' | 'subtle' | 'gradient' | 'filled' | 'intense';
/** A quick style: a colour of the theme and a way of using it. */
export interface QuickStyle {
  color: QuickColor;
  kind: QuickKind;
}

/** The colours and the font that the quick styles of a page are made of. */
export interface PageTheme {
  name: string;
  colors: Record<QuickColor | 'lt1' | 'dk2' | 'lt2', string>;
  font: string;
}

/** Units a page shows its measures in. */
export type Unit = 'px' | 'mm' | 'cm' | 'in' | 'm' | 'ft';

/** How a page goes onto paper. */
export interface PrintSetup {
  /** `page`: paper of the size of the page. */
  paper: string;
  landscape: boolean;
  /** At a scale (taking the sheets it needs) or fitted into a number of sheets. */
  mode: 'scale' | 'fit';
  /** Percent. */
  scale: number;
  across: number;
  down: number;
  /** Pixels left around each sheet. */
  margin: number;
}

export interface Font {
  family: string;
  size: number;
  color: string;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
}

/** A format of part of the text of a shape: characters `from` to `to`, and what differs from the font of the shape. */
export interface TextSpan {
  from: number;
  to: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string;
  size?: number;
  family?: string;
}

/** One outline of a free-form shape: points in 0–1 coordinates of the shape box (y down). Used by imported shapes. */
export interface Outline {
  pts: [number, number][];
  closed: boolean;
  fill: boolean;
  stroke: boolean;
}

/** A hyperlink of a shape: an address, or another page of the diagram. */
export interface ShapeLink {
  url?: string;
  /** Id of a page of the same diagram. */
  page?: string;
  tip?: string;
}

/** One piece of data carried by a shape ("shape data"). */
export interface DataField {
  name: string;
  value: string;
  type?: 'text' | 'number' | 'date' | 'bool';
}

/** A picture placed on a shape (the stencil "image"); `src` is a data: URL. */
export interface ShapeImage {
  /** What is drawn: the original with its edits and crop already made (what Visio and every other reader gets). */
  src: string;
  fit: 'stretch' | 'contain' | 'cover';
  /** The picture as it was added, when `src` has been edited (a `data:` URL); «Restablecer imagen» goes back to it. */
  orig?: string;
  /** The edits that made `src` out of `orig`, as the text of `image-core` (opaque here). */
  edits?: string;
  /** Alternative text for assistive technology (it is also the description of the shape in exports). */
  alt?: string;
  /** The text read from the picture (OCR) with where each word is: `StoredOcr` of the shared OCR, opaque here. Derived data: it is read again when `src` changes. */
  ocr?: unknown;
}

/** A lane of a swimlane: its title and its size across the lanes' axis (height of a horizontal lane, width of a vertical one). */
export interface Lane {
  id: string;
  title: string;
  size: number;
}

/**
 * A shape that holds other shapes. Members point to it with `parent`; the container follows them when it moves and, with
 * `autoSize`, grows (or fits) around them. A pool is a container divided into lanes.
 */
export interface ContainerProps {
  kind: 'box' | 'pool';
  /** never: the size is yours; grow: as needed, never smaller than it is; fit: always exactly around the members. */
  autoSize: 'never' | 'grow' | 'fit';
  /** Space kept between the members and the edge. */
  margin: number;
  /** Height (or width, for vertical lanes) of the title band. */
  header: number;
  /** Pools: "h" lays the lanes one below the other (each lane runs left to right), "v" side by side. */
  dir?: 'h' | 'v';
  lanes?: Lane[];
}

export interface Layer {
  id: string;
  name: string;
  visible: boolean;
  /** Shapes of a locked layer cannot be selected or changed. */
  locked: boolean;
  /** Printed and exported when true. */
  printable: boolean;
}

/** A group: shapes with the same `group` id move, resize and rotate together. Groups can be nested through `parent`. */
export interface Group {
  id: string;
  parent?: string;
}

export interface Shape {
  id: string;
  /** Stencil id, see `stencils.ts`. */
  stencil: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees, clockwise, around the centre. */
  rot: number;
  text: string;
  style: Style;
  font: Font;
  /** Formats of parts of the text. */
  spans?: TextSpan[];
  /** The paragraphs (lines of the text, from 0) that carry a bullet. */
  bullets?: number[];
  locked: boolean;
  /** Free-form outlines; when present they are drawn instead of the stencil. */
  geometry?: Outline[];
  /** Mirrored left-right / top-bottom (the text is never mirrored). */
  flipH?: boolean;
  flipV?: boolean;
  image?: ShapeImage;
  link?: ShapeLink;
  data?: DataField[];
  /** Show the shape data under the shape. */
  showData?: boolean;
  layer?: string;
  group?: string;
  /** The quick style its colours come from. */
  quick?: QuickStyle;
  /** Part of a drawn background, border or title (what choosing another replaces), or of a legend or a report put on the page: not a shape of the diagram to count or check. */
  deco?: 'background' | 'border' | 'title' | 'legend' | 'report';
  /** The row of the page's data link this shape shows (its identifier). */
  row?: string;
  /** Present on containers and pools. */
  container?: ContainerProps;
  /** The container (or pool) this shape is inside, and its lane when that is a pool. */
  parent?: string;
  lane?: string;
}

/** An end of a connector: glued to a connection point of a shape, or free on the page. */
export type End = { shape: string; port: number | 'auto' } | { x: number; y: number };

export interface Connector {
  id: string;
  from: End;
  to: End;
  routing: Routing;
  stroke: string;
  strokeWidth: number;
  dash: Dash;
  startArrow: Arrow;
  endArrow: Arrow;
  text: string;
  font: Font;
  layer?: string;
  /** An elbow connector that goes around the shapes in its way. */
  avoid?: boolean;
  /** The turns of an elbow connector whose stretches were moved by hand; they replace the route Nova would choose. */
  bends?: { x: number; y: number }[];
  /** How far the label was dragged from the middle of the line. */
  labelOffset?: { x: number; y: number };
  /** Drawn from the data of the page: updating from the data may remove it. */
  linked?: boolean;
}

/** What a page drawn from a table is: an organization chart, a flowchart, loose shapes, or data put on shapes that were there. */
export type DataKind = 'org' | 'flow' | 'shapes' | 'attach';

/** The file a page takes its data from and which of its columns play a part. */
export interface DataLink {
  /** Name of the file, without folders. */
  file: string;
  sheet?: string;
  kind: DataKind;
  /** The column that names each row. */
  key: string;
  /** The column shown in the shape, and a second line under it. */
  text?: string;
  title?: string;
  /** org: who each row depends on. */
  parent?: string;
  /** flow: the rows that follow, the label of those lines, and who does each step. */
  next?: string;
  label?: string;
  lane?: string;
  /** The column that says which shape each row is. */
  type?: string;
  /** shapes: the stencil of the rows that do not say. */
  stencil?: string;
  /** attach: the data field of a shape compared with the key; its text when none. */
  match?: string;
  /** The columns the file had the last time. */
  columns?: string[];
  /** When it was last read (ISO). */
  updated: string;
}

/** One way of showing a data field on the drawing. */
export interface DataGraphic {
  id: string;
  field: string;
  /** A text, a bar or an icon beside each shape, or the shape painted by its value. */
  kind: 'text' | 'bar' | 'icons' | 'color';
  /** bar: the values of the empty and the full bar. */
  min?: number;
  max?: number;
  /** icons and colours of numbers: where the middle band starts and ends. */
  low?: number;
  high?: number;
  icons?: 'lights' | 'arrows' | 'checks';
  /** Less is better. */
  reverse?: boolean;
  /** Only the value, without the name of the field. */
  hideName?: boolean;
}

/** One message of a comment: the comment itself or a reply. */
export interface CommentMessage {
  id: string;
  author: string;
  initials?: string;
  /** ISO date. */
  date: string;
  text: string;
  /** ISO date of the last edit. */
  edited?: string;
}

/** A comment on a shape (`shape`) or on the page (no shape), with its replies; the first message is the comment. */
export interface CommentThread {
  id: string;
  shape?: string;
  messages: CommentMessage[];
  resolved?: boolean;
  resolvedBy?: string;
}

/** A guide of the page: a vertical line at x = `pos` (axis "x") or a horizontal one at y = `pos`. Never printed. */
export interface Guide {
  id: string;
  axis: 'x' | 'y';
  pos: number;
}

export interface Page {
  id: string;
  name: string;
  width: number;
  height: number;
  grid: number;
  background: string;
  /** Back to front. */
  shapes: Shape[];
  connectors: Connector[];
  layers?: Layer[];
  /** Layer that new shapes go to. */
  activeLayer?: string;
  groups?: Group[];
  /** Distance between connectors that end at the same connection point; 0 makes them meet at the point. */
  spread?: number;
  /** Comments on the shapes and on the page. */
  threads?: CommentThread[];
  guides?: Guide[];
  /** Where connectors cross, the level one hops over the other; only `false` turns it off. */
  jumps?: boolean;
  theme?: PageTheme;
  /** A page drawn behind others: not printed nor numbered by itself. */
  isBackground?: boolean;
  /** The background page drawn behind this one. */
  backPage?: string;
  /** Units of the rulers and measures (pixels when none). */
  units?: Unit;
  /** Real units for each unit of paper (a plan at 1:100 has 100). */
  scale?: number;
  print?: PrintSetup;
  dataLink?: DataLink;
  graphics?: DataGraphic[];
  /** Issues of the check left aside: the id of one, or `rule:*`. */
  ignored?: string[];
}

export interface Diagram {
  version: 1;
  name: string;
  pages: Page[];
  /** Macro modules (Nova Basic) kept in the diagram file; the app holds them apart while it works, so editing them is not an undo step. */
  macros?: { name: string; code: string }[];
}

let counter = 0;
export const newId = (prefix: string): string => `${prefix}${Date.now().toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export const isGlued = (e: End): e is { shape: string; port: number | 'auto' } => 'shape' in e;

export const defaultStyle = (): Style => ({ fill: '#ffffff', stroke: '#2f4f6f', strokeWidth: 1.5, dash: 'solid', opacity: 1, shadow: false });
export const defaultFont = (): Font => ({ family: 'Segoe UI', size: 13, color: '#1b1b1b', bold: false, italic: false, underline: false, align: 'center', valign: 'middle' });

export const PAGE_SIZES: Record<string, [number, number]> = {
  A4: [794, 1123],
  A3: [1123, 1587],
  A5: [559, 794],
  Letter: [816, 1056],
  Legal: [816, 1344],
  '16:9': [1280, 720],
  '4:3': [1024, 768],
};

export function newPage(name = 'Página 1'): Page {
  // landscape A4 by default
  return { id: newId('pg'), name, width: 1123, height: 794, grid: 8, background: '#ffffff', shapes: [], connectors: [] };
}

export function newDiagram(name = 'Diagrama nuevo'): Diagram {
  return { version: 1, name, pages: [newPage()] };
}

export function pageById(d: Diagram, id: string): Page | undefined {
  return d.pages.find((p) => p.id === id);
}
