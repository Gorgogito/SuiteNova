// Inspector de estilos: qué estilo tienen el párrafo y el texto donde está el cursor, y qué formato directo llevan encima.
import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { markTypes, styleById } from '@suitenova/writer-core';
import type { Mark } from 'prosemirror-model';
import { useSyncExternalStore } from 'react';
import type { WriterCtl } from './doc';
import { selectionParagraph, updateParagraphs } from './editing';
import './messages-textformat';

const PARA_FORMAT: [string, string, (v: unknown, a: Record<string, unknown>) => boolean][] = [
  ['align', 'Alineación', (v) => v !== null],
  ['indentLeft', 'Sangría izquierda', (v) => !!v],
  ['indentRight', 'Sangría derecha', (v) => !!v],
  ['indentFirst', 'Sangría de primera línea', (v) => !!v],
  ['spaceBefore', 'Espacio anterior', (v) => v !== null],
  ['spaceAfter', 'Espacio posterior', (v) => v !== null],
  ['lineHeight', 'Interlineado', (v) => v !== null],
  ['tabs', 'Tabulaciones', (v) => !!v],
  ['border', 'Bordes', (v) => !!v],
  ['shade', 'Sombreado', (v) => !!v],
  ['pattern', 'Trama', (v) => !!v],
  ['dropCap', 'Letra capital', (v) => !!v],
  ['keepNext', 'Mantener con el siguiente', (v) => !!v],
  ['keepLines', 'Conservar líneas juntas', (v) => !!v],
  ['pageBreakBefore', 'Salto de página anterior', (v) => !!v],
];
const CLEARED: Record<string, unknown> = { align: null, indentLeft: 0, indentRight: 0, indentFirst: 0, spaceBefore: null, spaceAfter: null, lineHeight: null, lineRule: null, tabs: null, border: null, shade: null, shadeRef: null, pattern: null, dropCap: null, keepNext: false, keepLines: false, pageBreakBefore: false };

const MARK_LABELS: Record<string, string> = {
  strong: 'Negrita', em: 'Cursiva', underline: 'Subrayado', strike: 'Tachado', dstrike: 'Doble tachado', superscript: 'Superíndice', subscript: 'Subíndice', color: 'Color de fuente', highlight: 'Resaltado', fontFamily: 'Fuente', fontSize: 'Tamaño', caps: 'Mayúsculas', spacing: 'Espaciado entre caracteres',
  shadow: 'Sombra', outline: 'Contorno', emboss: 'Relieve', imprint: 'Grabado', vanish: 'Oculto', scale: 'Escala', position: 'Posición', kern: 'Interletraje', charborder: 'Borde de texto', textfx: 'Efectos de texto',
};
const markValue = (m: Mark): string => {
  const v = m.attrs.value;
  if (m.type.name === 'fontSize' || m.type.name === 'spacing' || m.type.name === 'position') return `${v} pt`;
  if (m.type.name === 'scale') return `${v} %`;
  return typeof v === 'string' || typeof v === 'number' ? String(v) : '';
};

export function StyleInspector({ ctl }: { ctl: WriterCtl }) {
  useSyncExternalStore(ctl.subscribe, ctl.getVersion);
  const st = ctl.state;
  if (!ctl.styleInspector || !st) return null;
  const p = selectionParagraph(st);
  const a = p?.attrs ?? {};
  const { $from, empty, from, to } = st.selection;
  const marks = empty ? (st.storedMarks ?? $from.marks()) : st.doc.resolve(Math.min(from + 1, to)).marks();
  const cstyle = marks.find((m) => m.type === markTypes.cstyle);
  const direct = marks.filter((m) => MARK_LABELS[m.type.name]);
  const paraDirect = PARA_FORMAT.filter(([k, , has]) => has(a[k], a));
  const run = (cmd: Parameters<typeof runOn>[1]) => runOn(ctl, cmd);
  const name = (id: string | null | undefined, fallback: string) => t(styleById(ctl.styles, id)?.name ?? id ?? fallback);
  const list = (items: string[]) => (items.length ? <ul style={{ margin: '2px 0 6px', paddingLeft: 18 }}>{items.map((x) => <li key={x}>{x}</li>)}</ul> : <p style={{ margin: '2px 0 6px', color: 'var(--colorNeutralForeground3)' }}>{t('Ninguno')}</p>);
  return (
    <aside className="nw-inspector" aria-label={t('Inspector de estilos')}>
      <header>
        <strong>{t('Inspector de estilos')}</strong>
        <Button size="small" appearance="subtle" onClick={() => { ctl.styleInspector = false; ctl.touch(); }}>
          {t('Cerrar')}
        </Button>
      </header>
      <h4>{t('Estilo de párrafo')}</h4>
      <p data-testid="inspector-pstyle">{name(a.style as string | null, 'Normal')}</p>
      <h4>{t('Formato directo de párrafo')}</h4>
      {list(paraDirect.map(([, label]) => t(label)))}
      <Button size="small" disabled={!paraDirect.length} onClick={() => run(updateParagraphs(CLEARED))}>
        {t('Quitar formato de párrafo')}
      </Button>
      <h4>{t('Estilo de carácter')}</h4>
      <p data-testid="inspector-cstyle">{cstyle ? name(cstyle.attrs.id as string, '') : t('Fuente de párrafo predeterminada')}</p>
      <h4>{t('Formato directo de texto')}</h4>
      {list(direct.map((m) => [t(MARK_LABELS[m.type.name]!), markValue(m)].filter(Boolean).join(': ')))}
      <Button
        size="small"
        disabled={!direct.length}
        onClick={() =>
          run((state, dispatch) => {
            const sel = state.selection;
            const tr = state.tr;
            if (sel.empty) tr.setStoredMarks((state.storedMarks ?? sel.$from.marks()).filter((m) => !MARK_LABELS[m.type.name]));
            else for (const n of Object.keys(MARK_LABELS)) tr.removeMark(sel.from, sel.to, markTypes[n]!);
            dispatch?.(tr);
            return true;
          })
        }
      >
        {t('Quitar formato de texto')}
      </Button>
    </aside>
  );
}

function runOn(ctl: WriterCtl, cmd: import('prosemirror-state').Command): void {
  const v = ctl.view;
  if (!v) return;
  cmd(v.state, v.dispatch, v);
  v.focus();
}
