import type { PixelEdits } from '@suitenova/image-core';

/*
 * Nova Slides document model (v2). Mirrors what PresentationML can say, in points and degrees, so that a .pptx can be read and
 * written without losing what PowerPoint wrote. Text bodies are ProseMirror documents (see text.ts).
 */

// ------------------------------------------------------------------------------------------------ colour

export type SchemeSlot = 'dk1' | 'lt1' | 'dk2' | 'lt2' | 'accent1' | 'accent2' | 'accent3' | 'accent4' | 'accent5' | 'accent6' | 'hlink' | 'folHlink';
/** Names a colour may use in a shape: the master's colour map turns `bg1`, `tx1`… into scheme slots. */
export type ColorName = SchemeSlot | 'bg1' | 'bg2' | 'tx1' | 'tx2' | 'phClr';

export type ClrModKind = 'lumMod' | 'lumOff' | 'tint' | 'shade' | 'alpha' | 'alphaMod' | 'alphaOff' | 'satMod' | 'satOff' | 'hueMod' | 'hueOff' | 'sat' | 'lum' | 'hue' | 'comp' | 'inv' | 'gray' | 'red' | 'green' | 'blue' | 'redMod' | 'greenMod' | 'blueMod' | 'redOff' | 'greenOff' | 'blueOff' | 'gamma' | 'invGamma';
export interface ClrMod {
  t: ClrModKind;
  /** In 1/100000 (percentages) except hue (60000ths of a degree); absent for flag-like modifiers. */
  v?: number;
}
/** A colour: either an explicit RGB or a theme colour, with modifiers. */
export interface Clr {
  rgb?: string;
  scheme?: ColorName;
  /** `prstClr`/`sysClr` fall back to their RGB. */
  mods?: ClrMod[];
}

// ------------------------------------------------------------------------------------------------ fills, lines, effects

export interface GradStop {
  /** 0–100000 */
  pos: number;
  c: Clr;
}
export interface Rect4 {
  l: number;
  t: number;
  r: number;
  b: number;
}
export type Fill =
  | { t: 'none' }
  | { t: 'inherit' }
  | { t: 'solid'; c: Clr }
  | { t: 'grad'; stops: GradStop[]; lin?: { ang: number; scaled?: boolean }; path?: { kind: 'circle' | 'rect' | 'shape'; rect?: Rect4 }; rotWithShape?: boolean }
  | { t: 'patt'; prst: string; fg: Clr; bg: Clr }
  | { t: 'blip'; src: string; srcRect?: Rect4; stretch?: Rect4 | true; tile?: { tx: number; ty: number; sx: number; sy: number; flip?: string; algn?: string }; alpha?: number; rotWithShape?: boolean; duotone?: [Clr, Clr] }
  | { t: 'group' };

export type DashPreset = 'solid' | 'dot' | 'dash' | 'lgDash' | 'dashDot' | 'lgDashDot' | 'lgDashDotDot' | 'sysDash' | 'sysDot' | 'sysDashDot' | 'sysDashDotDot';
export interface LineEnd {
  type: 'none' | 'triangle' | 'stealth' | 'diamond' | 'oval' | 'arrow';
  w?: 'sm' | 'med' | 'lg';
  len?: 'sm' | 'med' | 'lg';
}
export interface Ln {
  /** points */
  w?: number;
  fill?: Fill;
  dash?: DashPreset;
  /** custom dash: [dash, space, …] in 1/1000 % of the width */
  custDash?: number[];
  cap?: 'flat' | 'rnd' | 'sq';
  join?: 'round' | 'bevel' | 'miter';
  miterLim?: number;
  head?: LineEnd;
  tail?: LineEnd;
  cmpd?: 'sng' | 'dbl' | 'thickThin' | 'thinThick' | 'tri';
  algn?: 'ctr' | 'in';
}

export interface Shadow {
  blur: number;
  dist: number;
  /** degrees */
  dir: number;
  c: Clr;
  sx?: number;
  sy?: number;
  kx?: number;
  ky?: number;
  algn?: string;
  rotWithShape?: boolean;
}
export interface Reflection {
  blur: number;
  stA: number;
  stPos: number;
  endA: number;
  endPos: number;
  dist: number;
  dir: number;
  fadeDir: number;
  sx: number;
  sy: number;
  kx?: number;
  ky?: number;
  algn?: string;
  rotWithShape?: boolean;
}
export interface Effects {
  outer?: Shadow;
  inner?: Shadow;
  glow?: { rad: number; c: Clr };
  softEdge?: { rad: number };
  reflection?: Reflection;
  /** 3-D of a theme effect style, as read */
  xml3d?: string;
  /** blur of the object itself (a:blur) */
  blur?: { rad: number; grow?: boolean };
}

/** `p:style`: indexes into the theme's format scheme. */
export interface StyleRef {
  ln?: { idx: number; c?: Clr };
  fill?: { idx: number; c?: Clr };
  effect?: { idx: number; c?: Clr };
  font?: { idx: 'major' | 'minor' | 'none'; c?: Clr };
}

// ------------------------------------------------------------------------------------------------ text

export interface Tab {
  /** points from the left of the text box */
  pos: number;
  algn: 'l' | 'ctr' | 'r' | 'dec';
}
export type BulletKind = 'inherit' | 'none' | 'char' | 'auto' | 'blip';
export interface Bullet {
  kind: BulletKind;
  char?: string;
  font?: string;
  /** autonumber scheme, e.g. `arabicPeriod`, `alphaLcParenR`, `romanUcPeriod` */
  auto?: string;
  startAt?: number;
  clr?: Clr | null;
  /** percent of the text size (100 = same) */
  szPct?: number;
  szPts?: number;
  src?: string;
}
export type Spacing = { pct: number } | { pts: number };

export interface ParaProps {
  algn?: 'l' | 'ctr' | 'r' | 'just' | 'dist' | 'justLow' | 'thaiDist';
  /** left margin and first-line indent, points */
  marL?: number;
  indent?: number;
  lnSpc?: Spacing;
  spcBef?: Spacing;
  spcAft?: Spacing;
  bullet?: Bullet;
  tabs?: Tab[];
  rtl?: boolean;
  defTabSz?: number;
  eaLnBrk?: boolean;
  latinLnBrk?: boolean;
  hangingPunct?: boolean;
  fontAlgn?: string;
}

export interface Hyperlink {
  /** external address */
  url?: string;
  /** internal target: `next`, `prev`, `first`, `last`, `end` or a slide id */
  slide?: string;
  tooltip?: string;
  action?: string;
}
export interface TextEffects {
  fill?: Fill;
  ln?: Ln;
  effects?: Effects;
}
/** Character properties (a:rPr). */
export interface RunProps {
  b?: boolean;
  i?: boolean;
  u?: string;
  strike?: 'sng' | 'dbl';
  /** points */
  sz?: number;
  latin?: string;
  ea?: string;
  cs?: string;
  sym?: string;
  color?: Clr;
  highlight?: Clr;
  /** percent: 30 = superscript, -25 = subscript */
  baseline?: number;
  cap?: 'none' | 'small' | 'all';
  /** letter spacing, points */
  spc?: number;
  kern?: number;
  lang?: string;
  /** «No revisar la ortografía ni la gramática» (`noProof`). */
  noProof?: boolean;
  /** text fill / outline / effects (WordArt) */
  fx?: TextEffects;
  hlink?: Hyperlink;
}

export interface LevelStyle {
  pPr?: ParaProps;
  rPr?: RunProps;
}
/** `a:lstStyle`: defaults per level (index 0 = level 1). */
export interface ListStyle {
  def?: LevelStyle;
  lvl?: (LevelStyle | undefined)[];
}

export type Autofit = { t: 'none' } | { t: 'shape' } | { t: 'norm'; fontScale?: number; lnSpcReduction?: number };
export interface TextWarp {
  prst: string;
  adj?: Record<string, number>;
}
export interface BodyProps {
  anchor?: 't' | 'ctr' | 'b' | 'just' | 'dist';
  anchorCtr?: boolean;
  wrap?: 'square' | 'none';
  /** insets in points */
  lIns?: number;
  tIns?: number;
  rIns?: number;
  bIns?: number;
  vert?: 'horz' | 'vert' | 'vert270' | 'wordArtVert' | 'eaVert' | 'mongolianVert' | 'wordArtVertRtl';
  rot?: number;
  numCol?: number;
  /** column spacing, points */
  spcCol?: number;
  rtlCol?: boolean;
  fit?: Autofit;
  upright?: boolean;
  compatLnSpc?: boolean;
  warp?: TextWarp;
}
export interface TextBody {
  body: BodyProps;
  lst?: ListStyle;
  /** ProseMirror document (slides schema) */
  doc: unknown;
}

// ------------------------------------------------------------------------------------------------ geometry

export type { PathCmd, CustPath, Geometry } from '@suitenova/shapes-core';
import type { ChartGrid, ChartSpec } from '@suitenova/chart-core';
import type { Geometry } from '@suitenova/shapes-core';

// ------------------------------------------------------------------------------------------------ elements

export interface Xfrm {
  x: number;
  y: number;
  w: number;
  h: number;
  rot?: number;
  flipH?: boolean;
  flipV?: boolean;
}

export type PhType = 'title' | 'ctrTitle' | 'subTitle' | 'body' | 'dt' | 'ftr' | 'sldNum' | 'obj' | 'chart' | 'tbl' | 'clipArt' | 'dgm' | 'media' | 'sldImg' | 'pic' | 'hdr';
export interface Placeholder {
  type: PhType;
  idx?: number;
  sz?: 'full' | 'half' | 'quarter';
  orient?: 'horz' | 'vert';
  hasCustomPrompt?: boolean;
}

interface Common {
  id: string;
  /** the shape's `id` attribute in the original file (animations, connectors and links refer to it) */
  srcId?: number;
  name?: string;
  descr?: string;
  title?: string;
  hidden?: boolean;
  /** a transform missing here means "inherit from the placeholder" */
  xfrm?: Xfrm;
  hlink?: Hyperlink;
  /** `a16:creationId` of the file: PowerPoint pairs objects by it (Morph, modern comments) */
  guid?: string;
  /** `a:scene3d` + `a:sp3d` as read (3-D is not drawn, but it is written back) */
  xml3d?: string;
  /** `p:nvPr` extras kept as they were (locks, custom data) */
  locked?: boolean;
}

/** An equation box: the formula is the content of the shape (PowerPoint's `a14:m`), not a picture. */
export interface MathBox {
  /** the formula in LaTeX (the model of the shared math engine reads it) */
  tex: string;
  /** on its own line (`m:oMathPara`) or inline */
  display?: boolean;
  /** size of the characters, points */
  size?: number;
  /** the original `m:oMath`/`m:oMathPara` as read from the file, written back while `tex` is not edited */
  omml?: string;
  ommlTex?: string;
  /** picture of the formula (asset id): what PowerPoint shows in older versions and other programs */
  fallback?: string;
}

export interface ShapeEl extends Common {
  /** SmartArt drawings give each shape a text box of its own; `rot` is relative to the shape's. */
  textXfrm?: Xfrm;
  kind: 'shape';
  geom?: Geometry;
  fill?: Fill;
  ln?: Ln;
  effects?: Effects;
  style?: StyleRef;
  text?: TextBody;
  ph?: Placeholder;
  isTextBox?: boolean;
  /** 3-D properties exist in the original and are not drawn */
  has3d?: boolean;
  /** an equation box: the text is the formula */
  math?: MathBox;
}
export interface PicEl extends Common {
  kind: 'pic';
  src: string;
  srcRect?: Rect4;
  geom?: Geometry;
  ln?: Ln;
  effects?: Effects;
  fill?: Fill;
  /** a:lum / a:alphaModFix / grayscale / biLevel */
  adjust?: { bright?: number; contrast?: number; alpha?: number; gray?: boolean; biLevel?: number; duotone?: [Clr, Clr] };
  ph?: Placeholder;
  /** frame with a picture that PowerPoint embedded for a video/audio/OLE object */
  poster?: boolean;
  /**
   * The original image when the picture has edits that change pixels (background removed, artistic effect, sharpness, saturation, temperature):
   * `src` is then the original with `edits` applied, and "Restablecer imagen" goes back to `orig`. Brightness, contrast, recolor and
   * transparency stay in `adjust` (Office does them itself).
   */
  orig?: string;
  edits?: PixelEdits;
  /**
   * An SVG picture (an icon): the asset id of the SVG, while `src` is the PNG of the same picture. PowerPoint keeps it the same way (the PNG is the
   * picture and the SVG hangs from its blip, `asvg:svgBlip`), so a reader without SVG still shows the PNG.
   */
  svg?: string;
}
export interface GroupEl extends Common {
  kind: 'group';
  /** child coordinate space */
  chOff: { x: number; y: number };
  chExt: { w: number; h: number };
  children: SlideElement[];
  /** drawn from a SmartArt drawing part */
  smartart?: boolean;
  /** parts of the original SmartArt, written back untouched while the group is not edited */
  rawDiagram?: RawParts;
  effects?: Effects;
  fill?: Fill;
}
export interface ConnEl extends Common {
  kind: 'cxn';
  geom: Geometry;
  ln?: Ln;
  effects?: Effects;
  style?: StyleRef;
  start?: { id: number; idx: number };
  end?: { id: number; idx: number };
}
export interface TableCell {
  /** null = covered by a merged cell */
  text: TextBody | null;
  gridSpan?: number;
  rowSpan?: number;
  hMerge?: boolean;
  vMerge?: boolean;
  fill?: Fill;
  lnL?: Ln;
  lnR?: Ln;
  lnT?: Ln;
  lnB?: Ln;
  marL?: number;
  marR?: number;
  marT?: number;
  marB?: number;
  anchor?: 't' | 'ctr' | 'b';
  vert?: string;
}
export interface TableEl extends Common {
  kind: 'table';
  cols: number[];
  rows: { h: number; cells: TableCell[] }[];
  /** table style id and flags */
  styleId?: string;
  firstRow?: boolean;
  firstCol?: boolean;
  lastRow?: boolean;
  lastCol?: boolean;
  bandRow?: boolean;
  bandCol?: boolean;
}
export interface ChartEl extends Common {
  kind: 'chart';
  /** the chart (shared engine `chart-core`) and the data grid its series point into */
  chart: ChartSpec;
  grid: ChartGrid;
  /** original chart part(s), written back while the chart is not edited */
  raw?: RawParts;
}
export interface MediaEl extends Common {
  kind: 'media';
  media: 'video' | 'audio';
  src: string;
  /** poster / icon picture */
  poster?: string;
  mime?: string;
  loop?: boolean;
  autoplay?: boolean;
  volume?: number;
  mute?: boolean;
  hideWhenStopped?: boolean;
  /** trim, ms */
  trimStart?: number;
  trimEnd?: number;
  fullscreen?: boolean;
  rewind?: boolean;
  /** link to an external video (YouTube…) instead of an embedded file */
  linkUrl?: string;
}
/** An embedded object (`p:oleObj`): the file of another program and the picture that stands for it on the slide. */
export interface OleEl extends Common {
  kind: 'ole';
  progId?: string;
  poster?: string;
  /** the embedded file: its bytes, extension and whether the package relationship (Office files) or the OLE one refers to it */
  file?: { data: Uint8Array; ext: string; rel: 'package' | 'oleObject' };
  /** «Mostrar como icono» */
  asIcon?: boolean;
  /** `p:oleObj name`: the kind of object, for people */
  objName?: string;
}
/** A pen or highlighter stroke: `pts` are x,y pairs in points. */
export interface InkStroke {
  pts: number[];
  /** `#rrggbb` */
  color: string;
  /** width of the tip, points */
  w: number;
  /** height of the tip when it is not round */
  h?: number;
  /** highlighter: it shows what is under it */
  hl?: boolean;
  /** opacity 0..1 */
  a?: number;
}
/** A drawing made with the pens (PowerPoint's ink). The strokes are in the points of `box`, which `xfrm` places and scales. */
export interface InkEl extends Common {
  kind: 'ink';
  box: { w: number; h: number };
  strokes: InkStroke[];
  /** the InkML of the file, written back while the strokes are not edited */
  inkml?: string;
}
export type SlideElement = ShapeEl | PicEl | GroupEl | ConnEl | TableEl | ChartEl | MediaEl | OleEl | InkEl;

/** Bytes of untouched package parts, keyed by their path in the package. */
export type RawParts = Record<string, Uint8Array>;

// ------------------------------------------------------------------------------------------------ theme, master, layout

export interface FontScheme {
  /** `scripts`: the fonts per writing system (`a:font script=…`), as read */
  major: { latin: string; ea?: string; cs?: string; scripts?: string };
  minor: { latin: string; ea?: string; cs?: string; scripts?: string };
}
export interface FormatScheme {
  fills: Fill[];
  lns: Ln[];
  effects: Effects[];
  bgFills: Fill[];
}
export interface Theme {
  id: string;
  name: string;
  colors: Record<SchemeSlot, string>;
  fonts: FontScheme;
  fmt: FormatScheme;
}

export type Background = { fill: Fill } | { ref: { idx: number; c?: Clr } };

export interface ColorMap {
  bg1: SchemeSlot;
  tx1: SchemeSlot;
  bg2: SchemeSlot;
  tx2: SchemeSlot;
  accent1: SchemeSlot;
  accent2: SchemeSlot;
  accent3: SchemeSlot;
  accent4: SchemeSlot;
  accent5: SchemeSlot;
  accent6: SchemeSlot;
  hlink: SchemeSlot;
  folHlink: SchemeSlot;
}

export interface TextStyles {
  title: ListStyle;
  body: ListStyle;
  other: ListStyle;
}

export interface Master {
  id: string;
  name: string;
  themeId: string;
  bg?: Background;
  shapes: SlideElement[];
  txStyles: TextStyles;
  clrMap: ColorMap;
  layoutIds: string[];
  /** header/footer settings */
  hf?: { sldNum?: boolean; hdr?: boolean; ftr?: boolean; dt?: boolean };
}

/** The notes master or the handout master: what a printed page holds. */
export interface PageMaster {
  bg?: Background;
  shapes: SlideElement[];
  /** `p:notesStyle`: how the text of the notes looks */
  textStyle?: ListStyle;
  theme?: Theme;
  hf?: { sldNum?: boolean; hdr?: boolean; ftr?: boolean; dt?: boolean };
}

export interface PageHeaderFooter {
  hdr: string | null;
  ftr: string | null;
  dt: null | { fixed: string } | { auto: string };
  sldNum: boolean;
}

export interface Layout {
  id: string;
  name: string;
  /** ST_SlideLayoutType: title, obj, secHead, twoObj, titleOnly, blank, … */
  type?: string;
  masterId: string;
  bg?: Background;
  shapes: SlideElement[];
  showMasterSp?: boolean;
  matchingName?: string;
  userDrawn?: boolean;
  /** colour map override */
  clrMapOvr?: Partial<ColorMap>;
  hf?: { sldNum?: boolean; hdr?: boolean; ftr?: boolean; dt?: boolean };
  transition?: Transition;
}

// ------------------------------------------------------------------------------------------------ transitions and animations

export interface Transition {
  /** e.g. fade, push, wipe, split, cut, random, circle, dissolve, checker, blinds, comb, cover, pull, randomBar, strips, wedge, wheel, zoom, vortex, ripple, glitter, honeycomb, flash, shred, switch, flip, gallery, conveyor, pan, ferris, flythrough, warp, prism, doors, window, reveal, curtains, wind, fall, airplane, origami */
  type: string;
  dir?: string;
  /** slow | med | fast */
  spd?: 'slow' | 'med' | 'fast';
  /** milliseconds */
  dur?: number;
  advClick?: boolean;
  /** advance after this many milliseconds */
  advTm?: number;
  thruBlk?: boolean;
  orient?: 'horz' | 'vert';
  spokes?: number;
  pattern?: string;
  /** `p14:prism`: the content moves, or the box is seen from outside */
  isContent?: boolean;
  isInverted?: boolean;
  hasBounce?: boolean;
  /** `p15:prstTrans`: mirrored */
  invX?: boolean;
  /** the name of a `p15:prstTrans` */
  prst?: string;
  /** what Morph pairs up */
  option?: 'byObject' | 'byWord' | 'byChar';
  sound?: { src: string; name?: string; loop?: boolean } | { stop: true };
  /** original XML, written back until the transition is edited */
  rawXml?: string;
}

export type AnimClass = 'entr' | 'exit' | 'emph' | 'path' | 'verb' | 'mediacall';
export type AnimTrigger = 'onClick' | 'withPrev' | 'afterPrev';
export interface AnimEffect {
  id: string;
  /** target element id (model id), optionally one paragraph (index range) of its text */
  target: string;
  para?: [number, number];
  cls: AnimClass;
  /** PowerPoint preset id (1 = appear, 10 = fade, 2 = fly in, 22 = wipe, …) */
  preset: number;
  subtype?: number;
  trigger: AnimTrigger;
  /** milliseconds */
  delay?: number;
  dur?: number;
  /** the shape whose click starts it (interactive sequence) */
  triggerShape?: string;
  /** behaviour XML of the effect as PowerPoint writes it, `§` standing for the target; without it the catalogue's is used */
  xml?: string;
  /** attributes of the effect's time node (fill, accel, repeatCount…) */
  attrs?: string;
  /** `p:iterate`: the text comes in by words or letters */
  iterate?: string;
}
export interface Timing {
  effects: AnimEffect[];
  /** original `p:timing` XML written back while animations are not edited */
  rawXml?: string;
}

// ------------------------------------------------------------------------------------------------ slides and deck

export interface Comment {
  id: string;
  author: string;
  initials?: string;
  text: string;
  /** ms since epoch */
  at: number;
  /** position on the slide, points */
  x: number;
  y: number;
  resolved?: boolean;
  replyTo?: string;
}

export interface Slide {
  id: string;
  layoutId: string;
  bg?: Background;
  shapes: SlideElement[];
  /** notes: a text body (the notes placeholder) */
  notes?: TextBody;
  hidden?: boolean;
  showMasterSp?: boolean;
  transition?: Transition;
  timing?: Timing;
  comments?: Comment[];
  /** colour map override */
  clrMapOvr?: Partial<ColorMap>;
  /** `p14:creationId` of the slide in the file */
  creationId?: string;
  /** placeholders of the notes page that are not edited (header, date, footer, number), as read */
  notesExtra?: string[];
  /** timings recorded by rehearsal (ms on screen) */
  rehearsed?: number;
  /** when each click of its animations was made while recording, ms after the slide appeared */
  clickTimes?: number[];
  hf?: { sldNum?: boolean; ftr?: boolean; dt?: boolean };
}

export interface Section {
  id: string;
  name: string;
  slideIds: string[];
}

export interface Asset {
  id: string;
  mime: string;
  data: Uint8Array;
  name?: string;
  /** The text read from the picture (OCR) with where each word is: `StoredOcr` of the shared OCR, opaque here. Derived data. */
  ocr?: unknown;
}

export interface SlideSize {
  w: number;
  h: number;
  /** screen4x3, screen16x9, custom… */
  type?: string;
}

export interface ShowProps {
  loop?: boolean;
  /** kiosk / browsed / presenter */
  mode?: 'presenter' | 'browsed' | 'kiosk';
  showNarration?: boolean;
  showAnimation?: boolean;
  useTimings?: boolean;
  range?: { from: number; to: number } | { show: string };
  penColor?: Clr;
  customShows?: { name: string; slideIds: string[] }[];
}

export interface Guide {
  id: string;
  orient: 'h' | 'v';
  /** points from the top / left */
  pos: number;
}

export interface Deck {
  size: SlideSize;
  themes: Theme[];
  masters: Master[];
  layouts: Layout[];
  slides: Slide[];
  sections: Section[];
  assets: Record<string, Asset>;
  commentAuthors: { name: string; initials: string }[];
  props: { title?: string; author?: string; subject?: string; keywords?: string; category?: string; description?: string; created?: number; modified?: number; lastModifiedBy?: string };
  show: ShowProps;
  guides?: Guide[];
  /** text defaults of the presentation (`p:defaultTextStyle`) */
  defaultText?: ListStyle;
  /** first slide number */
  firstSlideNum?: number;
  /** table styles (`ppt/tableStyles.xml`) */
  tableStyles?: TableStyleDef[];
  defaultTableStyle?: string;
  /** notes master of the file and its theme, written back as they were until the master is edited */
  notesMasterXml?: { master?: string; theme: string };
  handoutMasterXml?: { master?: string; theme: string };
  /** package parts this model does not understand, written back as they were */
  raw?: RawParts;
  /** notes master (text styles and placeholders) */
  notesMaster?: PageMaster;
  handoutMaster?: PageMaster;
  /** size of the notes and handout pages, points (absent = 540 × 720) */
  notesSize?: { w: number; h: number };
  /** header and footer of the notes pages chosen here; absent = what the notes pages of the file carry */
  notesHf?: PageHeaderFooter;
  /** protection and other presentation properties kept as XML */
  presPropsXml?: string;
}

export interface TableStylePart {
  fill?: Fill;
  /** Fill or lines taken from the theme (`a:fillRef`, `a:lnRef`). */
  fillRef?: StyleRef['fill'];
  lnRef?: Partial<Record<'l' | 'r' | 't' | 'b' | 'insideH' | 'insideV', StyleRef['ln']>>;
  ln?: { l?: Ln; r?: Ln; t?: Ln; b?: Ln; insideH?: Ln; insideV?: Ln };
  rPr?: RunProps;
}
export interface TableStyleDef {
  /** The definition as it came in the file: written back as it was (it may hold things not modelled here). */
  xml?: string;
  id: string;
  name: string;
  /** Background of the whole table. */
  tblBg?: TableStylePart;
  wholeTbl?: TableStylePart;
  band1H?: TableStylePart;
  band2H?: TableStylePart;
  band1V?: TableStylePart;
  band2V?: TableStylePart;
  firstRow?: TableStylePart;
  lastRow?: TableStylePart;
  firstCol?: TableStylePart;
  lastCol?: TableStylePart;
  neCell?: TableStylePart;
  nwCell?: TableStylePart;
  seCell?: TableStylePart;
  swCell?: TableStylePart;
}
