// Cuadros de campos («Insertar campo», «Fecha y hora») y de bloques de creación, y el menú «Elementos rápidos».
import { Button, Checkbox, Input, Menu, MenuDivider, MenuGroup, MenuGroupHeader, MenuItem, MenuList, MenuPopover, MenuTrigger, Select } from '@fluentui/react-components';
import { Icon, getLocale, t } from '@suitenova/core-ui';
import { DATE_PICTURES, FIELD_CATALOG, collectBookmarks, displayCode, evaluateField, fieldInstr, formatDate, codeToInstr, parseFieldInstr, type BuildingBlock } from '@suitenova/writer-core';
import { useRef, useState, type CSSProperties } from 'react';
import type { WriterUI } from './commands';
import { Modal, field, focusDocSoon } from './dialogs';
import { allBlocks, deleteBlock, fieldAt, fieldNode, fieldValues, importBlocks, insertBlock, insertDate, saveBlock, selectionContent } from './field-actions';
import './messages-fields';

const locale = (): string => (getLocale() === 'en' ? 'en' : 'es');
const list: CSSProperties = { border: '1px solid var(--colorNeutralStroke2)', borderRadius: 6, height: 220, overflowY: 'auto', listStyle: 'none', margin: 0, padding: 4 };
const option = (on: boolean): CSSProperties => ({ padding: '3px 8px', cursor: 'pointer', borderRadius: 4, ...(on ? { background: 'var(--colorBrandBackground2)' } : {}) });

const PROPERTIES = ['Title', 'Subject', 'Author', 'Keywords', 'Comments', 'Category', 'Company', 'Pages', 'Words', 'Characters', 'CreateTime', 'LastSavedTime'];
const TEXT_FORMATS: [string, string][] = [['', 'Ninguno'], ['\\* Upper', 'Mayúsculas'], ['\\* Lower', 'Minúsculas'], ['\\* FirstCap', 'Primera en mayúscula'], ['\\* Caps', 'Cada palabra en mayúscula']];
const NUMBER_FORMATS: [string, string][] = [['', '1, 2, 3…'], ['\\* alphabetic', 'a, b, c…'], ['\\* ALPHABETIC', 'A, B, C…'], ['\\* roman', 'i, ii, iii…'], ['\\* ROMAN', 'I, II, III…'], ['\\* Ordinal', '1.º, 2.º, 3.º…'], ['\\# "0.00"', '0.00'], ['\\# "#,##0"', '#,##0']];
const OPERATORS = ['=', '<>', '<', '>', '<=', '>='];
const quote = (s: string): string => `"${s.replace(/(["\\])/g, '\\$1')}"`;

interface Options {
  date: string;
  property: string;
  style: string;
  bookmark: string;
  text: string;
  left: string;
  op: string;
  right: string;
  yes: string;
  no: string;
  format: string;
}

/** The code of a field with what was chosen for it. */
function codeFor(name: string, o: Options): string {
  const info = FIELD_CATALOG.find((f) => f.name === name)!;
  const parts = [name];
  if (info.takes === 'date') parts.push(`\\@ "${o.date}"`);
  else if (info.takes === 'property') parts.push(quote(o.property));
  else if (info.takes === 'style') parts.push(quote(o.style));
  else if (info.takes === 'bookmark') parts.push(o.bookmark || 'Marcador');
  else if (info.takes === 'sequence') parts.push(o.text || 'Figura');
  else if (info.takes === 'text') parts.push(quote(o.text));
  else if (info.takes === 'compare') parts.push(quote(o.left || '1'), o.op, quote(o.right));
  else if (info.takes === 'variable') parts.push(quote(o.text));
  else if (info.takes === 'if') parts.push(o.left || '1', o.op, quote(o.right), quote(o.yes), quote(o.no));
  else if (info.takes === 'formula') parts.push(o.text || '1 + 1');
  if (info.format && o.format) parts.push(o.format);
  return parts.join(' ');
}

export function FieldDialog({ ui, arg, onClose }: { ui: WriterUI; arg?: unknown; onClose: () => void }) {
  const c = ui.ctl;
  const editing = arg && typeof (arg as { pos?: number }).pos === 'number' ? (arg as { pos: number }).pos : null;
  const doc = c.state!.doc;
  const old = editing === null ? null : doc.nodeAt(editing);
  const marks = [...collectBookmarks(doc).keys()].filter((n) => !n.startsWith('_'));
  const properties = [...PROPERTIES, ...c.customProps.map((p) => p.name)];
  const styles = c.styles.filter((s) => s.type !== 'character' && !s.hidden);
  const start: Options = { date: DATE_PICTURES[0]!, property: properties[0]!, style: styles.find((s) => s.heading === 1)?.name ?? 'Normal', bookmark: marks[0] ?? '', text: '', left: '', op: '=', right: '', yes: '', no: '', format: '' };
  const oldCode = old ? displayCode(fieldInstr(old.attrs as never)) : null;
  const [category, setCategory] = useState('Todos');
  const [name, setName] = useState(() => FIELD_CATALOG.find((f) => oldCode?.toUpperCase().startsWith(f.name))?.name ?? 'DATE');
  const [opts, setOpts] = useState<Options>(start);
  const [code, setCode] = useState(oldCode ?? codeFor('DATE', start));
  const info = FIELD_CATALOG.find((f) => f.name === name)!;
  const categories = ['Todos', ...new Set(FIELD_CATALOG.map((f) => f.category))];
  const pick = (next: string) => {
    setName(next);
    setCode(codeFor(next, opts));
  };
  const change = (patch: Partial<Options>) => {
    const next = { ...opts, ...patch };
    setOpts(next);
    setCode(codeFor(name, next));
  };
  const pos = editing ?? c.state!.selection.from;
  const spec = parseFieldInstr(codeToInstr(code));
  const preview = code.trim() ? evaluateField(spec ? fieldInstr(spec) : codeToInstr(code), fieldValues(c, pos)) : null;
  const accept = () => {
    const v = c.view;
    if (!v || !code.trim()) return;
    const node = fieldNode(c, codeToInstr(code.trim()), pos);
    const tr = v.state.tr;
    if (old && editing !== null) tr.replaceWith(editing, editing + old.nodeSize, node.mark(old.marks));
    else tr.replaceSelectionWith(node);
    v.dispatch(tr.scrollIntoView());
    // numbers and references are worked out over the whole document
    c.updateFieldsNow();
    onClose();
    focusDocSoon(ui);
  };
  const select = (id: string, label: string, value: string, items: [string, string][], on: (v: string) => void) => (
    <div style={field}>
      <label htmlFor={id}>{t(label)}</label>
      <Select id={id} value={value} onChange={(_e, d) => on(d.value)}>
        {items.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </Select>
    </div>
  );
  const input = (id: string, label: string, key: keyof Options) => (
    <div style={field}>
      <label htmlFor={id}>{t(label)}</label>
      <Input id={id} value={opts[key]} onChange={(_e, d) => change({ [key]: d.value })} />
    </div>
  );
  return (
    <Modal
      title={t(old ? 'Editar campo' : 'Insertar campo')}
      onClose={onClose}
      width={620}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={!code.trim()} onClick={accept}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={{ display: 'grid', gridTemplateColumns: '220px 1fr', gap: 16 }}>
        <div>
          {select('fl-category', 'Categoría', category, categories.map((x) => [x, t(x)]), setCategory)}
          <ul style={list} role="listbox" aria-label={t('Nombres de campo')}>
            {FIELD_CATALOG.filter((f) => category === 'Todos' || f.category === category).map((f) => (
              <li key={f.name} role="option" tabIndex={0} aria-selected={name === f.name} style={option(name === f.name)} onClick={() => pick(f.name)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), pick(f.name))}>
                {f.name}
              </li>
            ))}
          </ul>
        </div>
        <div>
          <p style={{ marginTop: 0 }}>{t(info.description)}</p>
          {info.takes === 'date' && select('fl-date', 'Formato de fecha', opts.date, DATE_PICTURES.map((p) => [p, formatDate(new Date(), p, locale())]), (v) => change({ date: v }))}
          {info.takes === 'property' && select('fl-property', 'Propiedad', opts.property, properties.map((p) => [p, p]), (v) => change({ property: v }))}
          {info.takes === 'style' && select('fl-style', 'Estilo', opts.style, styles.map((s) => [s.name, t(s.name)]), (v) => change({ style: v }))}
          {info.takes === 'bookmark' &&
            (marks.length ? select('fl-bookmark', 'Marcador', opts.bookmark, marks.map((m) => [m, m]), (v) => change({ bookmark: v })) : <p>{t('El documento no tiene marcadores: cree uno en Insertar > Marcador.')}</p>)}
          {info.takes === 'sequence' && input('fl-sequence', 'Nombre de la secuencia', 'text')}
          {info.takes === 'text' && input('fl-text', name === 'MERGEFIELD' ? 'Nombre de la columna' : 'Texto', 'text')}
          {info.takes === 'formula' && input('fl-formula', 'Fórmula', 'text')}
          {info.takes === 'variable' &&
            (Object.keys(c.variables ?? {}).length ? select('fl-variable', 'Variable', opts.text, ['', ...Object.keys(c.variables ?? {})].map((v) => [v, v]), (v) => change({ text: v })) : input('fl-text', 'Nombre de la variable', 'text'))}
          {info.takes === 'compare' && (
            <>
              {input('fl-left', 'Primer valor', 'left')}
              {select('fl-op', 'Comparación', opts.op, OPERATORS.map((o) => [o, o]), (v) => change({ op: v }))}
              {input('fl-right', 'Segundo valor', 'right')}
            </>
          )}
          {info.takes === 'if' && (
            <>
              {input('fl-left', 'Primer valor', 'left')}
              {select('fl-op', 'Comparación', opts.op, OPERATORS.map((o) => [o, o]), (v) => change({ op: v }))}
              {input('fl-right', 'Segundo valor', 'right')}
              {input('fl-yes', 'Texto si se cumple', 'yes')}
              {input('fl-no', 'Texto si no se cumple', 'no')}
            </>
          )}
          {info.format && select('fl-format', 'Formato', opts.format, (info.format === 'text' ? TEXT_FORMATS : NUMBER_FORMATS).map(([v, l]) => [v, t(l)]), (v) => change({ format: v }))}
          <div style={field}>
            <label htmlFor="fl-code">{t('Código del campo')}</label>
            <Input id="fl-code" value={code} onChange={(_e, d) => setCode(d.value)} />
          </div>
          <div style={field}>
            <span>{t('Vista previa')}</span>
            <output data-testid="field-preview">{preview ?? t('Se calcula al actualizar los campos.')}</output>
          </div>
        </div>
      </div>
    </Modal>
  );
}

export function DateTimeDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const c = ui.ctl;
  const [picture, setPicture] = useState(DATE_PICTURES[0]!);
  const [auto, setAuto] = useState(false);
  const now = new Date();
  const accept = () => {
    const v = c.view;
    if (v) insertDate(c, picture, auto)(v.state, v.dispatch);
    onClose();
    focusDocSoon(ui);
  };
  return (
    <Modal
      title={t('Fecha y hora')}
      onClose={onClose}
      width={380}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={accept}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <ul style={list} role="listbox" aria-label={t('Formatos disponibles')}>
        {DATE_PICTURES.map((p) => (
          <li key={p} role="option" tabIndex={0} aria-selected={picture === p} style={option(picture === p)} onClick={() => setPicture(p)} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setPicture(p))}>
            {formatDate(now, p, locale())}
          </li>
        ))}
      </ul>
      <Checkbox checked={auto} onChange={(_e, d) => setAuto(!!d.checked)} label={t('Actualizar automáticamente')} />
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ building blocks

const GALLERY: Record<BuildingBlock['gallery'], string> = { autoText: 'Autotexto', quickPart: 'Elementos rápidos' };

export function SaveBlockDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const c = ui.ctl;
  const content = selectionContent(c.state!);
  const [name, setName] = useState(() => c.state!.doc.textBetween(c.state!.selection.from, c.state!.selection.to, ' ').trim().split(/\s+/).slice(0, 3).join(' '));
  const [gallery, setGallery] = useState<BuildingBlock['gallery']>('autoText');
  const [category, setCategory] = useState('General');
  const [description, setDescription] = useState('');
  const [inDocument, setInDocument] = useState(c.isTemplate);
  const accept = () => {
    const block: BuildingBlock = { name: name.trim(), gallery, category: category.trim() || 'General', content, ...(description.trim() ? { description: description.trim() } : {}) };
    if (inDocument) c.setBuildingBlock(block);
    else saveBlock(block);
    c.touch();
    onClose();
    focusDocSoon(ui);
  };
  return (
    <Modal
      title={t('Crear bloque de creación')}
      onClose={onClose}
      width={420}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={!name.trim() || !content.length} onClick={accept}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={field}>
        <label htmlFor="bb-name">{t('Nombre')}</label>
        <Input id="bb-name" value={name} onChange={(_e, d) => setName(d.value)} />
      </div>
      <div style={field}>
        <label htmlFor="bb-gallery">{t('Galería')}</label>
        <Select id="bb-gallery" value={gallery} onChange={(_e, d) => setGallery(d.value as BuildingBlock['gallery'])}>
          <option value="autoText">{t('Autotexto')}</option>
          <option value="quickPart">{t('Elementos rápidos')}</option>
        </Select>
      </div>
      <div style={field}>
        <label htmlFor="bb-category">{t('Categoría')}</label>
        <Input id="bb-category" value={category} onChange={(_e, d) => setCategory(d.value)} />
      </div>
      <div style={field}>
        <label htmlFor="bb-description">{t('Descripción')}</label>
        <Input id="bb-description" value={description} onChange={(_e, d) => setDescription(d.value)} />
      </div>
      <Checkbox checked={inDocument} onChange={(_e, d) => setInDocument(!!d.checked)} label={t('Guardar dentro de este documento o plantilla (viaja con el archivo)')} />
    </Modal>
  );
}

const plain = (content: unknown[]): string => {
  const walk = (n: { text?: string; content?: unknown[] }): string => n.text ?? (n.content ?? []).map((k) => walk(k as never)).join('');
  return content.map((n) => walk(n as never)).join(' ').trim();
};

export function BlocksDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const c = ui.ctl;
  const [, setVersion] = useState(0);
  const blocks = allBlocks(c);
  const [at, setAt] = useState(0);
  const current = blocks[Math.min(at, blocks.length - 1)];
  const [notice, setNotice] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const importFrom = async (file: File) => {
    try {
      const n = await importBlocks(new Uint8Array(await file.arrayBuffer()));
      setNotice(n ? t('Bloques importados: {n}', { n }) : t('El archivo no tiene Autotexto ni partes rápidas.'));
    } catch (e) {
      setNotice(e instanceof DOMException && e.name === 'QuotaExceededError' ? t('No hay espacio en este equipo para tantos bloques.') : t('No se pudo leer el archivo.'));
    }
    setVersion((x) => x + 1);
  };
  const insert = () => {
    const v = c.view;
    if (v && current) insertBlock(current)(v.state, v.dispatch);
    onClose();
    focusDocSoon(ui);
  };
  const remove = () => {
    if (!current) return;
    if (current.own) c.removeBuildingBlock(current);
    else deleteBlock(current);
    setVersion((x) => x + 1);
  };
  return (
    <Modal
      title={t('Organizador de bloques de creación')}
      onClose={onClose}
      width={560}
      actions={
        <>
          <Button onClick={() => fileRef.current?.click()}>{t('Importar…')}</Button>
          <Button onClick={remove} disabled={!current}>
            {t('Eliminar')}
          </Button>
          <Button onClick={onClose}>{t('Cerrar')}</Button>
          <Button appearance="primary" disabled={!current || !c.view} onClick={insert}>
            {t('Insertar')}
          </Button>
        </>
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept=".dotx,.dotm,.docx,.docm"
        hidden
        data-testid="blocks-file"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void importFrom(f);
        }}
      />
      <p style={{ marginTop: 0, fontSize: 12 }}>{t('Word guarda los suyos en Normal.dotm y en Building Blocks.dotx, dentro de la carpeta AppData\\Roaming\\Microsoft.')}</p>
      {notice && <p role="status">{notice}</p>}
      {blocks.length === 0 ? (
        <p>{t('No hay bloques de creación. Seleccione texto y use Insertar > Partes rápidas > Guardar selección.')}</p>
      ) : (
        <>
          <ul style={list} role="listbox" aria-label={t('Bloques de creación')}>
            {blocks.map((b, i) => (
              <li key={`${b.gallery}/${b.name}`} role="option" tabIndex={0} aria-selected={b === current} style={option(b === current)} onClick={() => setAt(i)} onDoubleClick={insert} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), setAt(i))}>
                <strong>{b.name}</strong> · {t(GALLERY[b.gallery])} · {b.category}
                {b.own ? ` · ${t('en el documento')}` : ''}
              </li>
            ))}
          </ul>
          {current && (
            <p data-testid="block-preview">
              {current.description ? <em>{current.description}. </em> : null}
              {plain(current.content).slice(0, 300)}
            </p>
          )}
        </>
      )}
    </Modal>
  );
}

/** «Elementos rápidos» of the Insert tab: the blocks by gallery, the document properties and the field and block dialogs. */
export function QuickPartsMenu({ ui }: { ui: WriterUI }) {
  const c = ui.ctl;
  const [open, setOpen] = useState(false);
  const blocks = open ? allBlocks(c) : [];
  const run = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  const exec = (name: string) => {
    const b = blocks.find((x) => `${x.gallery}/${x.name}` === name);
    const v = c.view;
    if (b && v) insertBlock(b)(v.state, v.dispatch);
    focusDocSoon(ui);
  };
  const property = (p: string) => {
    const v = c.view;
    if (!v) return;
    v.dispatch(v.state.tr.replaceSelectionWith(fieldNode(c, `DOCPROPERTY "${p}"`, v.state.selection.from)));
    focusDocSoon(ui);
  };
  return (
    <Menu open={open} onOpenChange={(_e, d) => setOpen(d.open)} positioning="below-start">
      <MenuTrigger disableButtonEnhancement>
        <button type="button" className="nv-btn nv-btn--small" aria-label={t('Elementos rápidos')} title={t('Elementos rápidos')} disabled={!c.view}>
          <Icon name="book" />
        </button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          {(['autoText', 'quickPart'] as const).map((g) => {
            const own = blocks.filter((b) => b.gallery === g);
            return own.length ? (
              <MenuGroup key={g}>
                <MenuGroupHeader>{t(GALLERY[g])}</MenuGroupHeader>
                {own.map((b) => (
                  <MenuItem key={b.name} onClick={run(() => exec(`${g}/${b.name}`))}>
                    {b.name}
                  </MenuItem>
                ))}
              </MenuGroup>
            ) : null;
          })}
          {blocks.length ? <MenuDivider /> : null}
          <Menu>
            <MenuTrigger disableButtonEnhancement>
              <MenuItem>{t('Propiedad del documento')}</MenuItem>
            </MenuTrigger>
            <MenuPopover>
              <MenuList>
                {['Title', 'Subject', 'Author', 'Company', 'Keywords', 'Category', 'Comments', ...c.customProps.map((p) => p.name)].map((p) => (
                  <MenuItem key={p} onClick={run(() => property(p))}>
                    {t(p)}
                  </MenuItem>
                ))}
              </MenuList>
            </MenuPopover>
          </Menu>
          <MenuItem onClick={run(() => ui.openDialog('field'))}>{t('Insertar campo…')}</MenuItem>
          <MenuItem disabled={!c.state || c.state.selection.empty} onClick={run(() => ui.openDialog('saveBlock'))}>
            {t('Guardar selección como bloque…')}
          </MenuItem>
          <MenuItem onClick={run(() => ui.openDialog('blocks'))}>{t('Organizador de bloques de creación…')}</MenuItem>
          <MenuItem disabled={!c.view || !fieldAt(c.state!)} onClick={run(() => ui.openDialog('field', { pos: fieldAt(c.state!)!.pos }))}>
            {t('Editar campo…')}
          </MenuItem>
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
