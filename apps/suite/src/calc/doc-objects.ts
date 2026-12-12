import { wordArtStyle, type WordArtFx } from '@suitenova/wordart-core';
import { addThread, neighbor, newId, sortThreads, type Thread } from '@suitenova/comment-core';
import { getUser } from '../comments/identity';
import { byCell, fromCore, toCore, type CellAnchor } from './comments-ops';
import { newParts, partsChange, partsReflow, partsSetText, type SmartArtParts } from '@suitenova/smartart-core';
import { ptSizeOf, smartArtSvgBytes } from './smartart';
import {
  MAX_COLS,
  colOffsetPx,
  formatA1,
  hyperlinkAt,
  invalidCells,
  newPivot,
  newSparklineGroup,
  newValidation,
  normRect,
  parseA1,
  parseFormula,
  printFormula,
  rectContains,
  rowOffsetPx,
  safeUrl,
  shiftRefs,
  tableAt,
  tableParts,
  validTableName,
  validateEntry,
  type CellComment,
  type CellThread,
  type DataValidation,
  type Hyperlink,
  type PageSetup,
  type PivotDef,
  type PivotLabels,
  type Rect,
  type Scalar,
  type Sheet,
  type SheetImage,
  type SlicerDef,
  type SparklineGroup,
  type SparklineType,
  type TableDef,
  type Workbook,
} from '@suitenova/calc-engine';
import { isLineKind } from '@suitenova/shapes-core';
import { PIVOT_LABELS_EN, PIVOT_LABELS_ES, applyPatches, groupShapes, newShapeId, ungroupShapes, withGroupMates, type ShapePatch, type SheetShape, type ShapeKind } from '@suitenova/calc-engine';
import type { CalcDoc } from './doc';

let counter = 0;
export const uid = (prefix: string): string => `${prefix}-${Date.now().toString(36)}-${(counter++).toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;

export const HYPERLINK_COLOR = '#0563c1';

/** Returned by `commitEdit` while a validation alert waits for the user (nothing to show as an error). */
export const ENTRY_PENDING = '\u0001entry';

export type ObjectKind = 'image' | 'slicer' | 'shape';

/** What the user has to answer when a typed value breaks a validation rule. */
export interface EntryAlert {
  rule: DataValidation;
  title: string;
  message: string;
  /** "stop" cannot be accepted; the others can. */
  style: DataValidation['errorStyle'];
  move: 'down' | 'right' | 'up' | 'left' | 'none';
}

/** Operations on the objects of a sheet: validation, links, notes, pictures, tables, sparklines, pivots, slicers, printing. */
export class DocObjects {
  /** Draw a circle around values that break their rule. */
  circleInvalid = false;
  selectedImage: string | null = null;
  selectedShape: string | null = null;
  /** Formas seleccionadas a la vez (un grupo entero, o varias con Ctrl+clic); `selectedShape` es la principal. */
  private multiShapes: string[] = [];
  selectedSlicer: string | null = null;
  /** The pivot table whose field list is open. */
  pivotPane: string | null = null;
  /** Set while a typed value is waiting for the user's decision. */
  alert: EntryAlert | null = null;

  constructor(private d: CalcDoc) {}

  private get id(): number {
    return this.d.activeSheetId;
  }
  private get sheet(): Sheet {
    return this.d.sheet;
  }
  private get wb() {
    return this.d.wb;
  }

  get pivotLabels(): PivotLabels {
    return this.d.locale === 'en' ? PIVOT_LABELS_EN : PIVOT_LABELS_ES;
  }

  // ------------------------------------------------------------------------------------------------ selection of objects
  /** Una forma de un grupo elegida sola, con el grupo intacto (segundo clic sobre un miembro de un grupo elegido). */
  childMode = false;

  /** Elige una sola forma de un grupo sin deshacer el grupo: se puede dar formato, mover, girar o cambiar de tamaño solo a ella. */
  selectChild(id: string): void {
    this.selectedImage = null;
    this.selectedSlicer = null;
    this.selectedShape = id;
    this.multiShapes = [];
    this.childMode = true;
    this.d.selectedChart = null;
    this.d.touch();
  }

  selectObject(kind: ObjectKind | null, id: string | null): void {
    this.childMode = false;
    this.selectedImage = kind === 'image' ? id : null;
    this.selectedShape = kind === 'shape' ? id : null;
    // un grupo se selecciona entero
    const mates = kind === 'shape' && id ? withGroupMates(this.sheet.shapes, [id]) : [];
    this.multiShapes = mates.length > 1 ? mates : [];
    this.selectedSlicer = kind === 'slicer' ? id : null;
    if (kind) this.d.selectedChart = null;
    this.d.touch();
  }

  /** Las formas seleccionadas que existen en la hoja activa (varias si es un grupo o una selección múltiple). */
  get selectedShapes(): string[] {
    const exist = new Set(this.sheet.shapes.map((s) => s.id));
    if (this.selectedShape && this.multiShapes.includes(this.selectedShape)) return this.multiShapes.filter((i) => exist.has(i));
    return this.selectedShape && exist.has(this.selectedShape) ? [this.selectedShape] : [];
  }

  /** Modo «Seleccionar objetos»: arrastrar sobre la hoja dibuja un recuadro que elige las formas (en vez de elegir celdas). */
  selectMode = false;
  setSelectMode(on: boolean): void {
    if (this.selectMode === on) return;
    this.selectMode = on;
    this.d.touch();
  }

  /** Elige varias formas a la vez (con sus grupos); `add` las suma a las ya elegidas. Una lista vacía sin `add` deselecciona. */
  selectShapes(ids: string[], add = false): void {
    this.childMode = false;
    const wanted = withGroupMates(this.sheet.shapes, ids);
    const next = add ? [...this.selectedShapes, ...wanted.filter((i) => !this.selectedShapes.includes(i))] : wanted;
    this.selectedImage = null;
    this.selectedSlicer = null;
    this.multiShapes = next.length > 1 ? next : [];
    this.selectedShape = next[next.length - 1] ?? null;
    if (next.length) this.d.selectedChart = null;
    this.d.touch();
  }

  /** Ctrl/Mayús+clic: añade o quita una forma (con su grupo) de la selección. */
  toggleShapeSelection(id: string): void {
    this.childMode = false;
    const current = this.selectedShapes;
    const target = withGroupMates(this.sheet.shapes, [id]);
    const allIn = target.every((t) => current.includes(t));
    const next = allIn ? current.filter((c) => !target.includes(c)) : [...current, ...target.filter((t) => !current.includes(t))];
    this.selectedImage = null;
    this.selectedSlicer = null;
    this.multiShapes = next.length > 1 ? next : [];
    this.selectedShape = next.includes(id) ? id : (next[next.length - 1] ?? null);
    if (next.length) this.d.selectedChart = null;
    this.d.touch();
  }

  /** Agrupa las formas seleccionadas (dos o más). */
  groupSelectedShapes(): void {
    const ids = this.selectedShapes;
    if (ids.length < 2 || !this.d.prot.allowed('objects')) return;
    let gid: string | null = null;
    this.d.run('Agrupar formas', () => this.wb.editObjects(this.id, (s) => void (gid = groupShapes(s.shapes, ids))));
    if (gid && this.selectedShape) this.selectObject('shape', this.selectedShape);
  }

  /** Deshace los grupos de las formas seleccionadas; quedan seleccionadas todas, sueltas. */
  ungroupSelectedShapes(): void {
    const ids = this.selectedShapes;
    if (!ids.length || !this.d.prot.allowed('objects')) return;
    let freed: string[] = [];
    this.d.run('Desagrupar formas', () => this.wb.editObjects(this.id, (s) => void (freed = ungroupShapes(s.shapes, ids))));
    const keep = this.selectedShape;
    this.multiShapes = freed.length > 1 ? freed : [];
    this.selectedShape = keep;
    this.d.touch();
  }

  /** ¿Alguna de las formas seleccionadas pertenece a un grupo? */
  get selectionHasGroup(): boolean {
    const ids = this.selectedShapes;
    return this.sheet.shapes.some((s) => ids.includes(s.id) && !!s.group);
  }

  /** Cambios de posición, tamaño o giro de varias formas en un solo paso de deshacer. */
  updateShapes(patches: ShapePatch[], label: string): void {
    if (!patches.length || !this.d.prot.allowed('objects')) return;
    this.d.run(label, () => this.wb.editObjects(this.id, (s) => applyPatches(s.shapes, patches)));
  }

  /** Elimina todas las formas seleccionadas. */
  deleteSelectedShapes(): void {
    const ids = this.selectedShapes;
    if (!ids.length || !this.d.prot.allowed('objects')) return;
    this.selectedShape = null;
    this.multiShapes = [];
    this.d.run(ids.length > 1 ? 'Eliminar formas' : 'Eliminar forma', () => this.wb.editObjects(this.id, (s) => void (s.shapes = s.shapes.filter((x) => !ids.includes(x.id)))));
  }

  // ------------------------------------------------------------------------------------------------ data validation
  validationAtActive(): DataValidation | undefined {
    const { row, col } = this.d.sel.active;
    return this.sheet.validations.find((v) => v.ranges.some((r) => rectContains(normRect(r), row, col)));
  }

  /** Apply a rule to the selected cells, replacing any rule that covered them. */
  setValidation(rule: Omit<DataValidation, 'id' | 'ranges'>, ranges: Rect[] = this.d.sel.ranges.map((r) => normRect(r))): void {
    if (!this.d.prot.allowed('formatCells')) return;
    this.d.commitIfEditing();
    this.d.run('Validación de datos', () =>
      this.wb.editObjects(this.id, (s) => {
        s.validations = this.withoutCells(s.validations, ranges);
        if (rule.type !== 'any' || rule.inputMessage || rule.showInput) s.validations.push({ ...newValidation(uid('dv'), ranges), ...rule, ranges });
      }),
    );
  }

  clearValidation(ranges: Rect[] = this.d.sel.ranges.map((r) => normRect(r))): void {
    if (!this.d.prot.allowed('formatCells')) return;
    this.d.run('Borrar validación de datos', () =>
      this.wb.editObjects(this.id, (s) => {
        s.validations = this.withoutCells(s.validations, ranges);
      }),
    );
  }

  /** The rules minus the cells of `cut` (a rule that loses all its cells disappears). */
  private withoutCells(rules: DataValidation[], cut: Rect[]): DataValidation[] {
    return rules.flatMap((v) => {
      let parts = v.ranges.map((r) => normRect(r));
      for (const c of cut) parts = parts.flatMap((p) => subtract(p, normRect(c)));
      return parts.length ? [{ ...v, ranges: parts }] : [];
    });
  }

  /** Check a value being typed. Returns the alert to show when it is not acceptable. */
  checkEntry(sheetId: number, row: number, col: number, value: Scalar, move: EntryAlert['move']): EntryAlert | null {
    const { ok, rule } = validateEntry(this.wb, sheetId, row, col, value);
    if (ok || !rule || !rule.showError) return null;
    const style = rule.errorStyle;
    const title = rule.errorTitle || (style === 'stop' ? 'Valor no válido' : style === 'warning' ? 'Advertencia' : 'Información');
    const message = rule.errorMessage || 'El valor que ha escrito no es válido. Otro usuario ha restringido los valores que pueden escribirse en esta celda.';
    return { rule, title, message, style, move };
  }

  /** The user's answer to a validation alert: keep editing, accept the value, or drop the edit. Returns an error text to show. */
  resolveAlert(action: 'retry' | 'accept' | 'cancel'): string | null {
    const a = this.alert;
    this.alert = null;
    if (!a) return null;
    if (action === 'accept') return this.d.commitEdit(a.move, { force: true });
    if (action === 'cancel') this.d.cancelEdit();
    this.d.touch();
    return null;
  }

  /** Write an item picked from a drop-down list into the active cell. */
  chooseListValue(text: string): string | null {
    this.d.beginEdit({ text, mode: 'enter' });
    return this.d.commitEdit('none', { force: true });
  }

  invalid(): { row: number; col: number }[] {
    return invalidCells(this.wb, this.id);
  }

  toggleCircleInvalid(): void {
    this.circleInvalid = !this.circleInvalid;
    this.d.touch();
  }

  // ------------------------------------------------------------------------------------------------ hyperlinks
  hyperlinkAtActive(): Hyperlink | undefined {
    const { row, col } = this.d.sel.active;
    return hyperlinkAt(this.sheet, row, col);
  }

  /** Make the selected cell a link. `text` replaces the cell's text when given. */
  setHyperlink(link: { url?: string; location?: string; tooltip?: string; text?: string }, rect: Rect = normRect(this.d.activeRange)): void {
    if (!this.d.prot.allowed('insertHyperlinks') || !this.d.prot.canEdit([rect])) return;
    this.d.commitIfEditing();
    this.d.run('Insertar hipervínculo', () => {
      const patches = [];
      const anchor = { row: rect.r1, col: rect.c1 };
      if (link.text !== undefined && link.text !== '') patches.push(this.wb.setInput(this.id, anchor.row, anchor.col, link.text.startsWith('=') ? `'${link.text}` : link.text));
      else if (this.wb.getValue(this.id, anchor.row, anchor.col) === null) patches.push(this.wb.setInput(this.id, anchor.row, anchor.col, link.url ?? link.location ?? ''));
      patches.push(
        this.wb.editObjects(this.id, (s) => {
          s.hyperlinks = s.hyperlinks.filter((h) => !overlaps(normRect(h.rect), rect));
          s.hyperlinks.push({ rect, url: link.url || undefined, location: link.location || undefined, tooltip: link.tooltip || undefined });
        }),
      );
      // the cell looks like a link unless it already has its own colour
      const st = this.wb.getStyle(this.id, anchor.row, anchor.col);
      if (!st.color && !st.underline) patches.push(this.wb.formatRange(this.id, rect, { color: HYPERLINK_COLOR, underline: true }));
      return patches;
    });
  }

  removeHyperlink(rect: Rect = normRect(this.d.activeRange)): void {
    if (!this.d.prot.canEdit([rect])) return;
    this.d.run('Quitar hipervínculo', () => {
      const patches = [
        this.wb.editObjects(this.id, (s) => {
          s.hyperlinks = s.hyperlinks.filter((h) => !overlaps(normRect(h.rect), rect));
        }),
      ];
      const st = this.wb.getStyle(this.id, rect.r1, rect.c1);
      if (st.color === HYPERLINK_COLOR && st.underline) patches.push(this.wb.formatRange(this.id, rect, { color: undefined, underline: undefined }));
      return patches;
    });
  }

  /** Follow a link: internal places are selected, external addresses go to `open` (the system's handler). Returns an error text. */
  followHyperlink(h: Hyperlink, open: (url: string) => void): string | null {
    if (h.location) {
      return this.d.goTo(h.location) ? null : `No se encontró «${h.location}».`;
    }
    if (h.url) {
      const safe = safeUrl(h.url);
      if (!safe) return 'Por seguridad solo se abren direcciones web (http, https), de correo (mailto) y de teléfono (tel).';
      open(safe);
    }
    return null;
  }

  // ------------------------------------------------------------------------------------------------ notes (comments)
  commentAtActive(): CellComment | undefined {
    const { row, col } = this.d.sel.active;
    return this.sheet.comments.find((c) => c.row === row && c.col === col);
  }

  saveComment(row: number, col: number, text: string, author: string): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.commitIfEditing();
    this.d.run('Nota', () =>
      this.wb.editObjects(this.id, (s) => {
        const i = s.comments.findIndex((c) => c.row === row && c.col === col);
        if (!text.trim()) {
          if (i >= 0) s.comments.splice(i, 1);
        } else if (i >= 0) s.comments[i] = { ...s.comments[i]!, text };
        else s.comments.push({ row, col, author, text });
      }),
    );
  }

  deleteComments(rect: Rect = normRect(this.d.activeRange)): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run('Eliminar nota', () =>
      this.wb.editObjects(this.id, (s) => {
        s.comments = s.comments.filter((c) => !rectContains(rect, c.row, c.col));
      }),
    );
  }

  toggleCommentVisible(row: number, col: number): void {
    this.d.run('Mostrar u ocultar nota', () =>
      this.wb.editObjects(this.id, (s) => {
        const c = s.comments.find((x) => x.row === row && x.col === col);
        if (c) c.visible = !c.visible;
      }),
    );
  }

  setAllCommentsVisible(visible: boolean): void {
    this.d.run(visible ? 'Mostrar todas las notas' : 'Ocultar todas las notas', () =>
      this.wb.editObjects(this.id, (s) => {
        for (const c of s.comments) c.visible = visible;
      }),
    );
  }

  /** Move to the next (or previous) note of the sheet, in reading order. */
  goToComment(dir: 1 | -1): boolean {
    const list = [...this.sheet.comments].sort((a, b) => a.row - b.row || a.col - b.col);
    if (!list.length) return false;
    const { row, col } = this.d.sel.active;
    const here = (c: CellComment) => c.row * MAX_COLS + c.col;
    const cur = row * MAX_COLS + col;
    const next = dir > 0 ? (list.find((c) => here(c) > cur) ?? list[0]!) : ([...list].reverse().find((c) => here(c) < cur) ?? list[list.length - 1]!);
    this.d.selectCell(next.row, next.col);
    return true;
  }

  // ------------------------------------------------------------------------------------------------ conversations (comments with replies)
  /** The comments pane is open. */
  commentsPane = false;
  /** The message being written or edited in the pane. */
  editingComment: string | null = null;

  threadAtActive(): CellThread | undefined {
    const { row, col } = this.d.sel.active;
    return this.sheet.threads.find((t) => t.row === row && t.col === col);
  }

  /** The conversations of the sheet in reading order (as shared threads). */
  threadList(): Thread<CellAnchor>[] {
    return sortThreads(toCore(this.sheet.threads), byCell);
  }

  /** Change the conversations of the sheet with a shared operation (one step of undo). */
  changeThreads(label: string, f: (l: Thread<CellAnchor>[]) => Thread<CellAnchor>[]): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.commitIfEditing();
    this.d.run(label, () =>
      this.wb.editObjects(this.id, (s) => {
        s.threads = fromCore(f(toCore(s.threads)));
      }),
    );
  }

  /** «Nuevo comentario»: an empty conversation in the active cell, written in the pane (sent empty, it is dropped). */
  newThread(): void {
    const { row, col } = this.d.sel.active;
    if (this.threadAtActive()) {
      this.commentsPane = true;
      return;
    }
    if (this.commentAtActive()) return;
    const me = getUser();
    const id = newId('c');
    this.changeThreads('Nuevo comentario', (l) => addThread(l, { id, anchor: { row, col }, author: me, text: '' }).list);
    this.editingComment = id;
    this.commentsPane = true;
  }

  /** A note becomes a conversation (its text is the comment) and the other way round, as in Excel. */
  convertToThread(): void {
    const n = this.commentAtActive();
    if (!n || !this.d.prot.allowed('objects')) return;
    this.d.commitIfEditing();
    this.d.run('Convertir en comentario', () =>
      this.wb.editObjects(this.id, (s) => {
        s.comments = s.comments.filter((c) => !(c.row === n.row && c.col === n.col));
        const id = newId('c');
        s.threads.push({ id, row: n.row, col: n.col, messages: [{ id, author: n.author || 'Autor', date: new Date().toISOString(), text: n.text }] });
      }),
    );
  }

  convertToNote(): void {
    const t = this.threadAtActive();
    if (!t || !this.d.prot.allowed('objects')) return;
    this.d.commitIfEditing();
    // the replies go under the comment, as in Excel
    const [first, ...rest] = t.messages;
    const text = [first?.text ?? '', ...rest.map((m) => `↳ ${m.author}: ${m.text}`)].join('\n');
    this.d.run('Convertir en nota', () =>
      this.wb.editObjects(this.id, (s) => {
        s.threads = s.threads.filter((x) => x.id !== t.id);
        s.comments.push({ row: t.row, col: t.col, author: first?.author ?? 'Autor', text });
      }),
    );
  }

  /** Move to the next (or previous) conversation of the sheet, in reading order. */
  goToThread(dir: 1 | -1): boolean {
    const list = this.threadList();
    if (!list.length) return false;
    const cur = this.threadAtActive();
    const next = neighbor(list, cur?.id, dir) ?? list[0]!;
    this.d.selectCell(next.anchor.row, next.anchor.col);
    return true;
  }

  // ------------------------------------------------------------------------------------------------ shapes and text boxes
  /** Put a shape (or a text box) on the sheet next to the active cell. Returns its id ('' when the sheet is protected). */
  insertShape(kind: ShapeKind): string {
    if (!this.d.prot.allowed('objects')) return '';
    this.d.commitIfEditing();
    const { row, col } = this.d.sel.active;
    const size: Record<string, [number, number]> = { ellipse: [120, 90], triangle: [110, 90], diamond: [110, 90], rightArrow: [140, 70], leftArrow: [140, 70], textBox: [170, 60] };
    const [width, height] = size[kind] ?? (isLineKind(kind) ? [160, 60] : [140, 80]);
    const shape: SheetShape = { id: newShapeId(), kind, x: colOffsetPx(this.sheet, col) + 12, y: rowOffsetPx(this.sheet, row) + 12, width, height, ...(kind === 'textBox' ? { text: 'Texto' } : {}) };
    this.d.run('Insertar forma', () => this.wb.editObjects(this.id, (s) => void s.shapes.push(shape)));
    this.selectObject('shape', shape.id);
    return shape.id;
  }

  /** Inserta un cuadro de WordArt con el estilo dado junto a la celda activa. Devuelve su identificador ('' con la hoja protegida). */
  insertWordArt(styleId: string): string {
    if (!this.d.prot.allowed('objects')) return '';
    this.d.commitIfEditing();
    const { row, col } = this.d.sel.active;
    const shape: SheetShape = {
      id: newShapeId(),
      kind: 'textBox',
      x: colOffsetPx(this.sheet, col) + 12,
      y: rowOffsetPx(this.sheet, row) + 12,
      width: 360,
      height: 100,
      fill: null,
      line: null,
      text: 'Su texto aquí',
      fontSize: 40,
      bold: true,
      hAlign: 'center',
      vAlign: 'middle',
      wordart: { fx: structuredClone(wordArtStyle(styleId).fx), warp: null },
    };
    this.d.run('Insertar WordArt', () => this.wb.editObjects(this.id, (s) => void s.shapes.push(shape)));
    this.selectObject('shape', shape.id);
    return shape.id;
  }

  /**
   * Inserta una ecuación (un cuadro cuyo contenido es la fórmula) junto a la celda activa. `pic` es la imagen de la fórmula (respaldo
   * para los programas que no la entienden) y su tamaño natural en píxeles. Devuelve su identificador ('' con la hoja protegida).
   */
  insertEquation(tex: string, size: number, pic: { bytes: Uint8Array; w: number; h: number }): string {
    if (!this.d.prot.allowed('objects')) return '';
    this.d.commitIfEditing();
    const { row, col } = this.d.sel.active;
    const fallback = this.wb.addMedia('image/png', pic.bytes);
    const shape: SheetShape = {
      id: newShapeId(),
      kind: 'textBox',
      x: colOffsetPx(this.sheet, col) + 12,
      y: rowOffsetPx(this.sheet, row) + 12,
      width: Math.ceil(pic.w),
      height: Math.ceil(pic.h),
      fill: null,
      line: null,
      name: 'Ecuación',
      alt: tex,
      math: { tex, display: true, size, fallback },
    };
    this.d.run('Insertar ecuación', () => this.wb.editObjects(this.id, (s) => void s.shapes.push(shape)));
    this.selectObject('shape', shape.id);
    return shape.id;
  }

  /** Cambia la fórmula de una ecuación: el cuadro conserva su lugar y toma el tamaño natural de la nueva (si algo cambió). */
  setEquation(id: string, tex: string, size: number, pic: { bytes: Uint8Array; w: number; h: number }): void {
    const cur = this.sheet.shapes.find((o) => o.id === id);
    if (!cur?.math) return;
    const same = cur.math.tex === tex && (cur.math.size ?? 14) === size;
    if (same) return;
    const fallback = this.wb.addMedia('image/png', pic.bytes);
    const w = Math.ceil(pic.w);
    const h = Math.ceil(pic.h);
    this.updateShape(
      id,
      { alt: tex, x: cur.x + (cur.width - w) / 2, y: cur.y + (cur.height - h) / 2, width: w, height: h, math: { tex, display: cur.math.display, size, fallback } },
      'Editar ecuación',
    );
  }

  /** WordArt de la forma elegida: `null` lo quita; el estilo y la transformación se pueden cambiar por separado. */
  setWordArt(patch: { fx?: WordArtFx; warp?: { prst: string; adj?: Record<string, number> } | null } | null, label = 'Formato de WordArt'): void {
    const id = this.selectedShape;
    const s = id ? this.sheet.shapes.find((o) => o.id === id) : undefined;
    if (!s || isLineKind(s.kind)) return;
    if (patch === null) {
      this.updateShape(s.id, { wordart: undefined }, 'Quitar WordArt');
      return;
    }
    const cur = s.wordart;
    this.updateShape(s.id, { wordart: { fx: patch.fx ?? cur?.fx ?? structuredClone(wordArtStyle('tx1').fx), warp: patch.warp === undefined ? (cur?.warp ?? null) : patch.warp } }, label);
  }

  updateShape(id: string, patch: Partial<Omit<SheetShape, 'id'>>, label = 'Modificar forma'): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run(label, () =>
      this.wb.editObjects(this.id, (s) => {
        const i = s.shapes.findIndex((x) => x.id === id);
        if (i >= 0) s.shapes[i] = { ...s.shapes[i]!, ...patch };
      }),
    );
  }

  deleteShape(id: string): void {
    if (!this.d.prot.allowed('objects')) return;
    if (this.selectedShape === id) this.selectedShape = null;
    this.d.run('Eliminar forma', () => this.wb.editObjects(this.id, (s) => void (s.shapes = s.shapes.filter((x) => x.id !== id))));
  }

  // ------------------------------------------------------------------------------------------------ pictures
  /** Put a picture on the sheet at the active cell. Sizes are in pixels; big pictures are scaled to fit. */
  insertImage(mime: string, data: Uint8Array, width: number, height: number, name: string): string {
    if (!this.d.prot.allowed('objects')) return '';
    this.d.commitIfEditing();
    const maxW = 480;
    const scale = width > maxW ? maxW / width : 1;
    const w = Math.max(16, Math.round(width * scale));
    const h = Math.max(16, Math.round(height * scale));
    const { row, col } = this.d.sel.active;
    const img: SheetImage = { id: uid('img'), media: this.wb.addMedia(mime, data), x: colOffsetPx(this.sheet, col), y: rowOffsetPx(this.sheet, row), width: w, height: h, name, anchor: 'twoCell' };
    this.d.run('Insertar imagen', () => this.wb.editObjects(this.id, (s) => void s.images.push(img)));
    this.selectObject('image', img.id);
    return img.id;
  }

  /** Puts an icon on the sheet at the active cell: the PNG is the picture and the SVG hangs from it (`svg`). */
  insertIcon(png: Uint8Array, svg: Uint8Array, size: number, name: string): string {
    if (!this.d.prot.allowed('objects')) return '';
    this.d.commitIfEditing();
    const { row, col } = this.d.sel.active;
    const img: SheetImage = { id: uid('img'), media: this.wb.addMedia('image/png', png), svg: this.wb.addMedia('image/svg+xml', svg), x: colOffsetPx(this.sheet, col), y: rowOffsetPx(this.sheet, row), width: size, height: size, name, alt: name, anchor: 'twoCell' };
    this.d.run('Insertar icono', () => this.wb.editObjects(this.id, (s) => void s.images.push(img)));
    this.selectObject('image', img.id);
    return img.id;
  }

  updateImage(id: string, patch: Partial<Omit<SheetImage, 'id'>>, label = 'Modificar imagen'): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run(label, () =>
      this.wb.editObjects(this.id, (s) => {
        const i = s.images.findIndex((x) => x.id === id);
        if (i < 0) return;
        const cur = s.images[i]!;
        let next = { ...cur, ...patch };
        // un SmartArt vuelve a distribuirse con su tamaño nuevo
        if (cur.smartart && !patch.smartart && (Math.abs(next.width - cur.width) > 0.5 || Math.abs(next.height - cur.height) > 0.5)) {
          const parts = partsReflow(cur.smartart, ptSizeOf(next));
          if (parts) next = { ...next, smartart: parts, media: this.wb.addMedia('image/svg+xml', smartArtSvgBytes(parts, next.width, next.height)) };
        }
        s.images[i] = next;
      }),
    );
  }

  /** Pone un SmartArt nuevo del catálogo en la celda activa; queda elegido. */
  insertSmartArt(o: { layout: string; text: string; style: string; colors: string }, width = 480, height = 300): string {
    if (!this.d.prot.allowed('objects')) return '';
    this.d.commitIfEditing();
    const parts = newParts({ ...o, width: width * 0.75, height: height * 0.75 });
    const { row, col } = this.d.sel.active;
    const img: SheetImage = { id: uid('img'), media: this.wb.addMedia('image/svg+xml', smartArtSvgBytes(parts, width, height)), x: colOffsetPx(this.sheet, col), y: rowOffsetPx(this.sheet, row), width, height, name: 'SmartArt', smartart: parts };
    this.d.run('Insertar SmartArt', () => this.wb.editObjects(this.id, (s) => void s.images.push(img)));
    this.selectObject('image', img.id);
    return img.id;
  }

  /** Cambia el texto, el diseño, los colores, el estilo o el tamaño de un SmartArt (un solo paso de deshacer). */
  editSmartArt(id: string, change: { text?: string; layout?: string; style?: string; colors?: string; width?: number; height?: number }, label = 'Editar SmartArt'): void {
    if (!this.d.prot.allowed('objects')) return;
    const cur = this.sheet.images.find((x) => x.id === id);
    if (!cur?.smartart) return;
    const width = change.width ?? cur.width;
    const height = change.height ?? cur.height;
    const size = ptSizeOf({ width, height });
    let parts: SmartArtParts | null = cur.smartart;
    let touched = false;
    if (change.text !== undefined) (parts = partsSetText(parts, change.text, size)), (touched = true);
    if (parts && (change.layout || change.style || change.colors)) (parts = partsChange(parts, { layout: change.layout, style: change.style, colors: change.colors }, size)), (touched = true);
    if (parts && !touched) parts = partsReflow(parts, size);
    if (!parts) return;
    const next = parts;
    this.d.run(label, () =>
      this.wb.editObjects(this.id, (s) => {
        const i = s.images.findIndex((x) => x.id === id);
        if (i >= 0) s.images[i] = { ...s.images[i]!, width, height, smartart: next, media: this.wb.addMedia('image/svg+xml', smartArtSvgBytes(next, width, height)) };
      }),
    );
  }

  /** El SmartArt elegido, o undefined. */
  get selectedSmartArt(): SheetImage | undefined {
    const img = this.selectedImage ? this.sheet.images.find((i) => i.id === this.selectedImage) : undefined;
    return img?.smartart ? img : undefined;
  }

  deleteImage(id: string): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run('Eliminar imagen', () => this.wb.editObjects(this.id, (s) => void (s.images = s.images.filter((x) => x.id !== id))));
    if (this.selectedImage === id) this.selectedImage = null;
    this.d.touch();
  }

  // ------------------------------------------------------------------------------------------------ tables
  tableAtActive(): { sheet: Sheet; table: TableDef } | undefined {
    const { row, col } = this.d.sel.active;
    const t = tableAt(this.sheet, row, col);
    return t ? { sheet: this.sheet, table: t } : undefined;
  }

  /** Make a table of the selection (or of the data block around the cursor). */
  createTable(hasHeader: boolean, rect?: Rect): string | null {
    if (!this.d.prot.allowed('formatCells')) return this.d.notice;
    this.d.commitIfEditing();
    const r = rect ?? this.defaultBlock();
    if (!r) return 'Selecciona las celdas que quieres convertir en tabla.';
    const id = uid('tbl');
    let error: string | null = null;
    this.d.run('Crear tabla', () => {
      try {
        return this.wb.createTable(this.id, r, { id, header: hasHeader });
      } catch (e) {
        error = (e as Error).message;
        return [];
      }
    });
    if (!error) this.d.selectCell(r.r1, r.c1);
    return error;
  }

  /** The selection, or the block of data around the active cell when only one cell is selected. */
  defaultBlock(): Rect | null {
    const r = normRect(this.d.activeRange);
    if (r.r1 !== r.r2 || r.c1 !== r.c2) return r;
    return this.d.usedBlock();
  }

  editTable(id: string, label: string, fn: (t: TableDef) => void): void {
    if (!this.d.prot.allowed('formatCells')) return;
    this.d.run(label, () =>
      this.wb.editObjects(
        this.id,
        (s) => {
          const t = s.tables.find((x) => x.id === id);
          if (t) fn(t);
        },
        false,
      ),
    );
  }

  setTableTotals(id: string, on: boolean): void {
    this.d.run('Fila de totales', () => this.wb.setTableTotals(this.id, id, on));
  }

  setTableColumnTotal(id: string, index: number, total: NonNullable<TableDef['columns'][number]['total']>): void {
    this.d.run('Función de totales', () => this.wb.setTableColumnTotal(this.id, id, index, total));
  }

  renameTable(id: string, name: string): string | null {
    if (!this.d.prot.allowed('formatCells')) return this.d.notice;
    if (!validTableName(name)) return 'El nombre de la tabla no es válido: use letras, números, guiones bajos y puntos, sin espacios.';
    let error: string | null = null;
    this.d.run('Cambiar nombre de tabla', () => {
      try {
        return this.wb.renameTable(this.id, id, name);
      } catch (e) {
        error = (e as Error).message;
        return [];
      }
    });
    return error;
  }

  resizeTable(id: string, rect: Rect): string | null {
    if (!this.d.prot.allowed('formatCells')) return this.d.notice;
    let error: string | null = null;
    this.d.run('Cambiar tamaño de la tabla', () => {
      try {
        return this.wb.resizeTable(this.id, id, rect);
      } catch (e) {
        error = (e as Error).message;
        return [];
      }
    });
    return error;
  }

  convertTableToRange(id: string): void {
    if (!this.d.prot.allowed('formatCells')) return;
    this.d.run('Convertir en rango', () => this.wb.removeTable(this.id, id));
  }

  /**
   * Called with a typed entry: a cell just under a table (or beside its header) makes the table grow, and a formula typed in a
   * column that has none turns it into a calculated column. Returns the patches to put in the same undo step.
   */
  afterEntry(sheetId: number, row: number, col: number, text: string): ReturnType<Workbook['resizeTable']>[] {
    const sheet = this.wb.sheet(sheetId);
    const patches: ReturnType<Workbook['resizeTable']>[] = [];
    if (!sheet.tables.length) return patches;
    const v = this.wb.getValue(sheetId, row, col);
    const hasValue = v !== null || text.trim() !== '';
    for (const t of sheet.tables) {
      const r = normRect(t.ref);
      const below = !t.totals && row === r.r2 + 1 && col >= r.c1 && col <= r.c2 && hasValue;
      const right = t.header && col === r.c2 + 1 && row === r.r1 && hasValue && typeof v === 'string';
      if (below) {
        // the whole row below must be otherwise empty, as in Excel
        patches.push(this.wb.resizeTable(sheetId, t.id, { ...r, r2: r.r2 + 1 }));
      } else if (right) {
        patches.push(this.wb.resizeTable(sheetId, t.id, { ...r, c2: r.c2 + 1 }));
      }
    }
    const t = tableAt(this.wb.sheet(sheetId), row, col);
    if (t && text.startsWith('=')) {
      const parts = tableParts(t);
      const idx = col - parts.all.c1;
      if (row >= parts.data.r1 && row <= parts.data.r2 && t.columns[idx] && !t.columns[idx]!.calc) {
        let othersEmpty = true;
        for (let rr = parts.data.r1; rr <= parts.data.r2; rr++) if (rr !== row && this.wb.getCell(sheetId, rr, col)?.value != null) othersEmpty = false;
        const cell = this.wb.getCell(sheetId, row, col);
        if (othersEmpty && cell?.formula && parts.data.r2 > parts.data.r1) patches.push(this.wb.setCalculatedColumn(sheetId, t.id, idx, cell.formula.text, row));
      }
    }
    return patches;
  }

  // ------------------------------------------------------------------------------------------------ sparklines
  /**
   * Put a sparkline in each cell of `location`, drawing the matching row (or column) of `data`.
   * Returns an error text when the shapes do not fit.
   */
  insertSparklines(type: SparklineType, data: Rect, location: Rect): string | null {
    if (!this.d.prot.allowed('objects')) return this.d.notice;
    const dr = normRect(data);
    const lr = normRect(location);
    const nLoc = (lr.r2 - lr.r1 + 1) * (lr.c2 - lr.c1 + 1);
    const dRows = dr.r2 - dr.r1 + 1;
    const dCols = dr.c2 - dr.c1 + 1;
    const sheetName = this.sheet.name;
    const q = /^[A-Za-z_][\w.]*$/.test(sheetName) ? sheetName : `'${sheetName.replace(/'/g, "''")}'`;
    const items: SparklineGroup['items'] = [];
    const cells: { row: number; col: number }[] = [];
    for (let r = lr.r1; r <= lr.r2; r++) for (let c = lr.c1; c <= lr.c2; c++) cells.push({ row: r, col: c });
    const abs = (x: Rect) => `${q}!${formatA1(x.r1, x.c1, true, true)}${x.r1 === x.r2 && x.c1 === x.c2 ? '' : ':' + formatA1(x.r2, x.c2, true, true)}`;
    if (nLoc === 1) {
      items.push({ ...cells[0]!, source: abs(dr) });
    } else if (nLoc === dRows && dCols >= 1) {
      cells.forEach((c, i) => items.push({ ...c, source: abs({ r1: dr.r1 + i, r2: dr.r1 + i, c1: dr.c1, c2: dr.c2 }) }));
    } else if (nLoc === dCols && dRows >= 1) {
      cells.forEach((c, i) => items.push({ ...c, source: abs({ c1: dr.c1 + i, c2: dr.c1 + i, r1: dr.r1, r2: dr.r2 }) }));
    } else return 'El número de celdas del rango de ubicación no coincide con el de filas o columnas de los datos.';
    this.d.run('Insertar minigráficos', () =>
      this.wb.editObjects(this.id, (s) => {
        // a cell shows one sparkline: replace those already there
        for (const g of s.sparklines) g.items = g.items.filter((i) => !items.some((n) => n.row === i.row && n.col === i.col));
        s.sparklines = s.sparklines.filter((g) => g.items.length);
        s.sparklines.push({ ...newSparklineGroup(uid('sp'), type), items });
      }),
    );
    return null;
  }

  editSparklineGroup(id: string, patch: Partial<SparklineGroup>): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run('Formato de minigráficos', () =>
      this.wb.editObjects(this.id, (s) => {
        const g = s.sparklines.find((x) => x.id === id);
        if (g) Object.assign(g, patch);
      }),
    );
  }

  clearSparklines(rect: Rect = normRect(this.d.activeRange), wholeGroup = false): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run('Borrar minigráficos', () =>
      this.wb.editObjects(this.id, (s) => {
        const hit = (i: { row: number; col: number }) => rectContains(rect, i.row, i.col);
        const groupsHit = new Set(s.sparklines.filter((g) => g.items.some(hit)).map((g) => g.id));
        for (const g of s.sparklines) g.items = wholeGroup && groupsHit.has(g.id) ? [] : g.items.filter((i) => !hit(i));
        s.sparklines = s.sparklines.filter((g) => g.items.length);
      }),
    );
  }

  // ------------------------------------------------------------------------------------------------ names
  /** Define a name; `sheetScope` makes it local to the active sheet. */
  defineName(name: string, text: string, sheetScope: boolean): string | null {
    if (!/^[A-Za-z_À-￿][\w.À-￿]*$/.test(name) || parseA1(name)) return 'El nombre no es válido.';
    try {
      parseFormula(text.replace(/^=/, ''));
    } catch {
      return 'La fórmula del nombre no es válida.';
    }
    this.wb.defineName(name, text, sheetScope ? this.id : undefined);
    this.d.dirty = true;
    this.d.touch();
    return null;
  }

  removeName(name: string, scope: 'sheet' | 'workbook'): void {
    this.wb.removeName(name, scope === 'sheet' ? this.id : undefined);
    this.d.dirty = true;
    this.d.touch();
  }

  // ------------------------------------------------------------------------------------------------ printing
  setPrintArea(add = false): void {
    const areas = this.d.sel.ranges.map((r) => normRect(r));
    this.d.run('Establecer área de impresión', () =>
      this.wb.editObjects(this.id, (s) => {
        s.print.areas = add ? [...s.print.areas, ...areas] : areas;
      }),
    );
  }

  clearPrintArea(): void {
    this.d.run('Borrar área de impresión', () => this.wb.editObjects(this.id, (s) => void (s.print.areas = [])));
  }

  setPrintTitles(rows: { r1: number; r2: number } | undefined, cols: { c1: number; c2: number } | undefined): void {
    this.d.run('Títulos de impresión', () =>
      this.wb.editObjects(this.id, (s) => {
        s.print.titleRows = rows;
        s.print.titleCols = cols;
      }),
    );
  }

  setPage(patch: Partial<PageSetup>, label = 'Configurar página'): void {
    this.d.run(label, () =>
      this.wb.editObjects(this.id, (s) => {
        s.print.page = { ...s.print.page, ...patch };
      }),
    );
  }

  /** Insert a manual page break above/left of the active cell (or remove the one there). */
  togglePageBreaks(): void {
    const { row, col } = this.d.sel.active;
    this.d.run('Salto de página', () =>
      this.wb.editObjects(this.id, (s) => {
        const toggle = (list: number[], at: number) => {
          const i = list.indexOf(at - 1);
          if (i >= 0) list.splice(i, 1);
          else if (at > 0) list.push(at - 1);
        };
        // a break goes between index-1 and index: stored as the last row/column before the break
        if (row > 0) toggle(s.print.rowBreaks, row);
        if (col > 0) toggle(s.print.colBreaks, col);
      }),
    );
  }

  clearPageBreaks(): void {
    this.d.run('Restablecer saltos de página', () =>
      this.wb.editObjects(this.id, (s) => {
        s.print.rowBreaks = [];
        s.print.colBreaks = [];
      }),
    );
  }

  // ------------------------------------------------------------------------------------------------ pivot tables
  pivotAtActive(): { sheet: Sheet; pivot: PivotDef } | undefined {
    const { row, col } = this.d.sel.active;
    const p = this.wb.pivotAt(this.id, row, col);
    return p ? { sheet: this.sheet, pivot: p } : undefined;
  }

  pivotById(id: string | null): { sheet: Sheet; pivot: PivotDef } | undefined {
    return id ? this.wb.pivotById(id) : undefined;
  }

  /** Create an empty pivot table at a cell of a sheet. Returns an error text, or the id on success. */
  createPivot(source: PivotDef['source'], destSheetId: number, row: number, col: number): { error?: string; id?: string } {
    this.d.commitIfEditing();
    const taken = new Set(this.wb.sheets.flatMap((s) => s.pivots.map((p) => p.name.toLowerCase())));
    let n = 1;
    while (taken.has(`tabladinámica${n}`) || taken.has(`pivottable${n}`)) n++;
    const name = this.d.locale === 'en' ? `PivotTable${n}` : `TablaDinámica${n}`;
    const def = newPivot(uid('pv'), name, source, row, col);
    // fail early if the source does not exist
    if (!this.wb.pivotData(def)) return { error: 'No se encuentra el origen de datos.' };
    let error: string | undefined;
    const prev = this.d.activeSheetId;
    this.d.run('Crear tabla dinámica', () => {
      try {
        return this.wb.addPivot(destSheetId, def, this.pivotLabels);
      } catch (e) {
        error = (e as Error).message;
        return [];
      }
    });
    if (error) return { error };
    if (destSheetId !== prev) this.d.activateSheet(destSheetId);
    this.d.selectCell(row, col);
    this.pivotPane = def.id;
    this.d.touch();
    return { id: def.id };
  }

  updatePivot(id: string, label: string, fn: (p: PivotDef) => void): string | null {
    if (!this.d.prot.allowed('pivotTables')) return this.d.notice;
    const found = this.wb.pivotById(id);
    if (!found) return 'La tabla dinámica ya no existe.';
    let error: string | null = null;
    this.d.run(label, () => {
      try {
        return this.wb.updatePivot(found.sheet.id, id, fn, this.pivotLabels);
      } catch (e) {
        error = (e as Error).message;
        return [];
      }
    });
    return error;
  }

  refreshPivot(id: string): string | null {
    if (!this.d.prot.allowed('pivotTables')) return this.d.notice;
    const found = this.wb.pivotById(id);
    if (!found) return 'La tabla dinámica ya no existe.';
    let error: string | null = null;
    this.d.run('Actualizar tabla dinámica', () => {
      try {
        return this.wb.renderPivot(found.sheet.id, id, this.pivotLabels);
      } catch (e) {
        error = (e as Error).message;
        return [];
      }
    });
    return error;
  }

  refreshAllPivots(): string | null {
    if (!this.d.prot.allowed('pivotTables')) return this.d.notice;
    let error: string | null = null;
    this.d.run('Actualizar todo', () => {
      const patches = [];
      for (const s of this.wb.sheets) {
        for (const p of s.pivots) {
          try {
            patches.push(this.wb.renderPivot(s.id, p.id, this.pivotLabels));
          } catch (e) {
            error = (e as Error).message;
          }
        }
      }
      return patches;
    });
    return error;
  }

  deletePivot(id: string): void {
    if (!this.d.prot.allowed('pivotTables')) return;
    const found = this.wb.pivotById(id);
    if (!found) return;
    this.d.run('Eliminar tabla dinámica', () => this.wb.removePivot(found.sheet.id, id, true));
    if (this.pivotPane === id) this.pivotPane = null;
    this.d.touch();
  }

  // ------------------------------------------------------------------------------------------------ slicers
  insertSlicer(target: SlicerDef['target'], field: string): string {
    if (!this.d.prot.allowed('objects')) return '';
    const sheet = this.sheet;
    const existing = sheet.slicers.length;
    let { row, col } = this.d.sel.active;
    // next to the report it filters, not on top of it
    const home = target.kind === 'pivot' ? this.wb.pivotById(target.id) : undefined;
    if (home && home.sheet.id === this.id) {
      row = home.pivot.row;
      col = home.pivot.col + (home.pivot.size?.cols ?? 3) + 1;
    }
    const sl: SlicerDef = {
      id: uid('sl'),
      name: `${field}${existing ? ` ${existing + 1}` : ''}`,
      caption: field,
      target,
      field,
      selected: null,
      x: colOffsetPx(sheet, col) + existing * 24,
      y: rowOffsetPx(sheet, row) + existing * 24,
      width: 180,
      height: 220,
      columns: 1,
    };
    this.d.run('Insertar segmentación', () => this.wb.editObjects(this.id, (s) => void s.slicers.push(sl)));
    this.selectObject('slicer', sl.id);
    return sl.id;
  }

  setSlicer(id: string, selected: string[] | null): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run('Segmentación', () => this.wb.setSlicerSelection(this.id, id, selected));
  }

  updateSlicer(id: string, patch: Partial<Omit<SlicerDef, 'id'>>, label = 'Modificar segmentación'): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run(label, () =>
      this.wb.editObjects(this.id, (s) => {
        const i = s.slicers.findIndex((x) => x.id === id);
        if (i >= 0) s.slicers[i] = { ...s.slicers[i]!, ...patch };
      }),
    );
  }

  /** A timeline: a slicer for the dates of a pivot table, with periods (years, quarters, months or days) to pick. */
  insertTimeline(pivotId: string, field: string): string {
    if (!this.d.prot.allowed('objects')) return '';
    const found = this.wb.pivotById(pivotId);
    if (!found) return '';
    const sheet = this.sheet;
    const existing = sheet.slicers.length;
    const { row, col } = found.sheet.id === this.id ? { row: found.pivot.row + (found.pivot.size?.rows ?? 4) + 1, col: found.pivot.col } : this.d.sel.active;
    const sl: SlicerDef = {
      id: uid('sl'),
      name: `${field}${existing ? ` ${existing + 1}` : ''}`,
      caption: field,
      target: { kind: 'pivot', id: pivotId },
      field,
      selected: null,
      x: colOffsetPx(sheet, col) + existing * 24,
      y: rowOffsetPx(sheet, row) + existing * 24,
      width: 460,
      height: 96,
      columns: 1,
      timeline: { level: 'months' },
    };
    this.d.run('Insertar escala de tiempo', () => this.wb.editObjects(this.id, (s) => void s.slicers.push(sl)));
    this.selectObject('slicer', sl.id);
    return sl.id;
  }

  setTimeline(id: string, range: { from: number; to: number } | null): void {
    if (!this.d.prot.allowed('objects')) return;
    this.d.run('Escala de tiempo', () => this.wb.setTimelineRange(this.id, id, range));
  }

  deleteSlicer(id: string): void {
    if (!this.d.prot.allowed('objects')) return;
    // a timeline that goes away stops filtering
    if (this.sheet.slicers.find((x) => x.id === id)?.timeline?.from !== undefined) this.setTimeline(id, null);
    this.d.run('Eliminar segmentación', () => this.wb.editObjects(this.id, (s) => void (s.slicers = s.slicers.filter((x) => x.id !== id))));
    if (this.selectedSlicer === id) this.selectedSlicer = null;
    this.d.touch();
  }

  /** The calculated formula text of a column for the first data row, shifted to another row (used by the UI for previews). */
  shiftedCalc(formula: string, byRows: number): string {
    return printFormula(shiftRefs(parseFormula(formula), byRows, 0));
  }
}

// ---------------------------------------------------------------------------------------------------- helpers
export function overlaps(a: Rect, b: Rect): boolean {
  return a.r1 <= b.r2 && a.r2 >= b.r1 && a.c1 <= b.c2 && a.c2 >= b.c1;
}

/** `r` minus `cut`, as up to four rectangles. */
export function subtract(r: Rect, cut: Rect): Rect[] {
  if (!overlaps(r, cut)) return [r];
  const out: Rect[] = [];
  if (cut.r1 > r.r1) out.push({ ...r, r2: cut.r1 - 1 });
  if (cut.r2 < r.r2) out.push({ ...r, r1: cut.r2 + 1 });
  const r1 = Math.max(r.r1, cut.r1);
  const r2 = Math.min(r.r2, cut.r2);
  if (cut.c1 > r.c1) out.push({ r1, r2, c1: r.c1, c2: cut.c1 - 1 });
  if (cut.c2 < r.c2) out.push({ r1, r2, c1: cut.c2 + 1, c2: r.c2 });
  return out;
}

