import { Button, Checkbox, Input, Select, Tab, TabList } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { BORDER_STYLES, borderCss, bordersOf, markTypes, shadeCss, type BorderSide, type BorderStyle, type DropCap, type ParaBorders, type ShadePattern, type Side } from '@suitenova/writer-core';
import { useState, type CSSProperties } from 'react';
import type { WriterUI } from './commands';
import { FONT_NAMES } from './commands';
import { defaultLine, setDropCap } from './commands-textformat';
import { Modal, field, focusDocSoon } from './dialogs';
import { markAttr, selectionParagraph, setMark, updateParagraphs } from './editing';
import type { TabStop } from './tabs';
import './messages-textformat';

const PT_PER_CM = 28.3465;
const num = (s: string, fallback: number): number => {
  const v = Number(s.replace(',', '.'));
  return Number.isFinite(v) ? v : fallback;
};
const toCm = (pt: number): string => String(Math.round((pt / PT_PER_CM) * 100) / 100);
const fromCm = (cm: string): number => Math.round(num(cm, 0) * PT_PER_CM * 20) / 20;
const box: CSSProperties = { border: '1px solid var(--colorNeutralStroke2)', borderRadius: 6, marginBottom: 10 };
const two: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 };

/** The inline CSS `a:b` strings of writer-core as a React style. */
const reactStyle = (css: string[]): CSSProperties =>
  Object.fromEntries(css.map((d) => [d.slice(0, d.indexOf(':')).replace(/-([a-z])/g, (_m, l: string) => l.toUpperCase()), d.slice(d.indexOf(':') + 1)])) as CSSProperties;

// ------------------------------------------------------------------------------------------------ bordes y sombreado

const STYLE_LABELS: Record<BorderStyle, string> = { single: 'Sencilla', thick: 'Gruesa', double: 'Doble', dotted: 'Punteada', dashed: 'Guiones', dotDash: 'Guion y punto', dotDotDash: 'Guion y dos puntos', triple: 'Triple', wave: 'Ondulada' };
const WIDTHS = [0.25, 0.5, 0.75, 1, 1.5, 2.25, 3, 4.5, 6];
const SIDE_LABELS: [Side, string][] = [['top', 'Superior'], ['bottom', 'Inferior'], ['left', 'Izquierdo'], ['right', 'Derecho'], ['between', 'Entre párrafos']];
const PATTERNS: [string, string][] = [['', 'Ninguna'], ['pct5', '5 %'], ['pct10', '10 %'], ['pct12', '12,5 %'], ['pct15', '15 %'], ['pct20', '20 %'], ['pct25', '25 %'], ['pct50', '50 %'], ['pct75', '75 %'], ['solid', 'Sólida'], ['horzStripe', 'Líneas horizontales'], ['vertStripe', 'Líneas verticales'], ['diagStripe', 'Líneas diagonales'], ['horzCross', 'Cuadrícula'], ['diagCross', 'Cuadrícula diagonal']];

export function BordersDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const c = ui.ctl;
  const st = c.state!;
  const a = selectionParagraph(st)?.attrs ?? {};
  const charBorder = markAttr(st, markTypes.charborder!, 'style') as BorderStyle | undefined;
  const initial = bordersOf(a.border) ?? {};
  const first = Object.values(initial)[0] as BorderSide | undefined;
  const [tab, setTab] = useState<'borders' | 'shading'>('borders');
  const [scope, setScope] = useState<'paragraph' | 'text'>(charBorder ? 'text' : 'paragraph');
  const [borders, setBorders] = useState<ParaBorders>(initial);
  const [style, setStyle] = useState<BorderStyle>(charBorder ?? first?.style ?? 'single');
  const [color, setColor] = useState<string | null>(first?.color ?? null);
  const [width, setWidth] = useState(first?.width ?? 0.5);
  const [textBorder, setTextBorder] = useState(!!charBorder);
  const [vSpace, setVSpace] = useState(String((initial.top ?? initial.bottom)?.space ?? 1));
  const [hSpace, setHSpace] = useState(String((initial.left ?? initial.right)?.space ?? 4));
  const [fill, setFill] = useState<string | null>(a.shade ?? null);
  const [pattern, setPattern] = useState<string>((a.pattern as ShadePattern | null)?.val ?? '');
  const [patternColor, setPatternColor] = useState<string | null>((a.pattern as ShadePattern | null)?.color ?? null);

  const lineFor = (side: Side, pen = { style, color, width }): BorderSide => ({ ...pen, space: side === 'left' || side === 'right' ? num(hSpace, 4) : num(vSpace, 1) });
  /** A new pen goes to the sides that already have a line. */
  const pen = (next: { style?: BorderStyle; color?: string | null; width?: number }) => {
    const p = { style: next.style ?? style, color: next.color === undefined ? color : next.color, width: next.width ?? width };
    setStyle(p.style);
    setColor(p.color);
    setWidth(p.width);
    setBorders((b) => Object.fromEntries(Object.keys(b).map((s) => [s, lineFor(s as Side, p)])));
  };
  const sides = (list: Side[]) => setBorders(Object.fromEntries(list.map((s) => [s, lineFor(s)])));
  const chosen: ParaBorders = Object.fromEntries(Object.entries(borders).map(([s, l]) => [s, { ...(l as BorderSide), space: lineFor(s as Side).space }]));
  const shade: ShadePattern | null = pattern ? { val: pattern, color: patternColor } : null;

  const apply = () => {
    const v = c.view!;
    if (scope === 'text') {
      setMark(markTypes.charborder!, textBorder ? { style, width, color, space: 0 } : null)(v.state, v.dispatch);
    } else {
      updateParagraphs({ border: Object.keys(chosen).length ? chosen : null, shade: fill, shadeRef: fill === a.shade ? (a.shadeRef ?? null) : null, pattern: shade })(v.state, v.dispatch);
    }
    onClose();
    focusDocSoon(ui);
  };

  return (
    <Modal
      title={t('Bordes y sombreado')}
      onClose={onClose}
      width={580}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={apply}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <TabList selectedValue={tab} onTabSelect={(_e, d) => setTab(d.value as 'borders' | 'shading')}>
        <Tab value="borders">{t('Bordes')}</Tab>
        <Tab value="shading">{t('Sombreado')}</Tab>
      </TabList>
      {tab === 'borders' ? (
        <>
          <div style={two}>
            <div style={field}>
              <label htmlFor="bd-scope">{t('Aplicar a')}</label>
              <Select id="bd-scope" value={scope} onChange={(_e, v) => setScope(v.value as typeof scope)}>
                <option value="paragraph">{t('Párrafo')}</option>
                <option value="text">{t('Texto')}</option>
              </Select>
            </div>
            <div style={field}>
              <label htmlFor="bd-style">{t('Estilo de línea')}</label>
              <Select id="bd-style" value={style} onChange={(_e, v) => pen({ style: v.value as BorderStyle })}>
                {BORDER_STYLES.map((s) => (
                  <option key={s} value={s}>
                    {t(STYLE_LABELS[s])}
                  </option>
                ))}
              </Select>
            </div>
            <div style={field}>
              <label htmlFor="bd-width">{t('Ancho (pt)')}</label>
              <Select id="bd-width" value={String(width)} onChange={(_e, v) => pen({ width: Number(v.value) })}>
                {[...new Set([width, ...WIDTHS])].sort((x, y) => x - y).map((w) => (
                  <option key={w} value={w}>
                    {w}
                  </option>
                ))}
              </Select>
            </div>
            <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              {t('Color')} <input type="color" aria-label={t('Color de la línea')} value={color ?? '#000000'} onChange={(e) => pen({ color: e.target.value })} />
              <Button size="small" onClick={() => pen({ color: null })}>
                {t('Automático')}
              </Button>
            </label>
          </div>
          {scope === 'text' ? (
            <Checkbox label={t('Cuadro alrededor del texto')} checked={textBorder} onChange={(_e, v) => setTextBorder(!!v.checked)} />
          ) : (
            <>
              <div style={{ display: 'flex', gap: 8, margin: '6px 0' }}>
                <Button size="small" onClick={() => sides([])}>
                  {t('Ninguno')}
                </Button>
                <Button size="small" onClick={() => sides(['top', 'left', 'bottom', 'right'])}>
                  {t('Cuadro')}
                </Button>
                <Button size="small" onClick={() => sides(['top', 'left', 'bottom', 'right', 'between'])}>
                  {t('Todos')}
                </Button>
              </div>
              <fieldset style={box}>
                <legend>{t('Lados')}</legend>
                {SIDE_LABELS.map(([side, label]) => (
                  <Checkbox
                    key={side}
                    label={t(label)}
                    checked={!!borders[side]}
                    onChange={(_e, v) =>
                      setBorders((b) => {
                        const next = { ...b };
                        if (v.checked) next[side] = { ...defaultLine(side), ...lineFor(side) };
                        else delete next[side];
                        return next;
                      })
                    }
                  />
                ))}
              </fieldset>
              <div style={two}>
                <div style={field}>
                  <label htmlFor="bd-vs">{t('Distancia arriba y abajo (pt)')}</label>
                  <Input id="bd-vs" type="number" min={0} max={31} value={vSpace} onChange={(_e, v) => setVSpace(v.value)} />
                </div>
                <div style={field}>
                  <label htmlFor="bd-hs">{t('Distancia a los lados (pt)')}</label>
                  <Input id="bd-hs" type="number" min={0} max={31} value={hSpace} onChange={(_e, v) => setHSpace(v.value)} />
                </div>
              </div>
            </>
          )}
        </>
      ) : (
        <div style={two}>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 8 }}>
            {t('Relleno')} <input type="color" aria-label={t('Color de relleno')} value={fill ?? '#ffffff'} onChange={(e) => setFill(e.target.value)} />
            <Button size="small" onClick={() => setFill(null)}>
              {t('Sin color')}
            </Button>
          </label>
          <div style={field}>
            <label htmlFor="bd-pat">{t('Trama')}</label>
            <Select id="bd-pat" value={pattern} onChange={(_e, v) => setPattern(v.value)}>
              {PATTERNS.map(([val, label]) => (
                <option key={val} value={val}>
                  {t(label)}
                </option>
              ))}
              {pattern && !PATTERNS.some(([v]) => v === pattern) && <option value={pattern}>{pattern}</option>}
            </Select>
          </div>
          <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            {t('Color de la trama')} <input type="color" aria-label={t('Color de la trama')} disabled={!pattern} value={patternColor ?? '#000000'} onChange={(e) => setPatternColor(e.target.value)} />
          </label>
        </div>
      )}
      <div aria-label={t('Vista previa')} style={{ background: '#fff', color: '#000', borderRadius: 4, padding: '14px 28px' }}>
        {scope === 'text' ? (
          <p style={{ margin: 0 }}>
            <span style={textBorder ? { border: `${width}pt ${style === 'double' ? 'double' : style === 'dotted' ? 'dotted' : style === 'dashed' ? 'dashed' : 'solid'} ${color ?? 'currentColor'}` } : undefined}>{t('Texto de ejemplo')}</span>
          </p>
        ) : (
          <p style={{ margin: 0, ...reactStyle([...shadeCss(fill, shade), ...borderCss(chosen)]), marginLeft: 0, marginRight: 0 }}>{t('Texto de ejemplo')}</p>
        )}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ tabulaciones

const KINDS: [TabStop['kind'], string][] = [['left', 'Izquierda'], ['center', 'Centrada'], ['right', 'Derecha'], ['decimal', 'Decimal'], ['bar', 'Barra']];
const LEADERS: [NonNullable<TabStop['leader']>, string][] = [['none', 'Ninguno'], ['dot', 'Puntos'], ['hyphen', 'Guiones'], ['underscore', 'Línea'], ['middleDot', 'Punto medio']];

export function TabsDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const c = ui.ctl;
  const current = (selectionParagraph(c.state!)?.attrs.tabs ?? []) as TabStop[];
  const [stops, setStops] = useState<TabStop[]>(() => [...current].sort((x, y) => x.pos - y.pos));
  const [picked, setPicked] = useState<number | null>(stops[0]?.pos ?? null);
  const [pos, setPos] = useState(stops[0] ? toCm(stops[0].pos) : '');
  const [kind, setKind] = useState<TabStop['kind']>(stops[0]?.kind ?? 'left');
  const [leader, setLeader] = useState<NonNullable<TabStop['leader']>>(stops[0]?.leader ?? 'none');
  const [every, setEvery] = useState(toCm(c.defaults.tabStop ?? 36));

  const pick = (s: TabStop) => {
    setPicked(s.pos);
    setPos(toCm(s.pos));
    setKind(s.kind);
    setLeader(s.leader ?? 'none');
  };
  const withSet = (): TabStop[] => {
    if (!pos.trim()) return stops;
    const at = fromCm(pos);
    const made: TabStop = { pos: at, kind, ...(leader !== 'none' ? { leader } : {}) };
    return [...stops.filter((s) => Math.abs(s.pos - at) > 0.5), made].sort((x, y) => x.pos - y.pos);
  };
  const set = () => {
    setStops(withSet());
    setPicked(fromCm(pos));
  };
  const apply = () => {
    const v = c.view!;
    // what is typed and not yet set counts too, as in Word
    const out = picked !== null || !pos.trim() ? stops : withSet();
    updateParagraphs({ tabs: out.length ? out : null })(v.state, v.dispatch);
    const step = fromCm(every);
    if (step > 0 && Math.abs(step - (c.defaults.tabStop ?? 36)) > 0.3) c.setDefaults({ tabStop: step });
    onClose();
    focusDocSoon(ui);
  };

  return (
    <Modal
      title={t('Tabulaciones')}
      onClose={onClose}
      width={480}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={apply}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={two}>
        <div style={field}>
          <label htmlFor="tb-pos">{t('Posición (cm)')}</label>
          <Input id="tb-pos" type="number" min={0} step={0.25} value={pos} onChange={(_e, v) => { setPos(v.value); setPicked(null); }} />
        </div>
        <div style={field}>
          <label htmlFor="tb-every">{t('Tabulaciones predeterminadas (cm)')}</label>
          <Input id="tb-every" type="number" min={0.1} step={0.25} value={every} onChange={(_e, v) => setEvery(v.value)} />
        </div>
      </div>
      <div role="listbox" aria-label={t('Tabulaciones del párrafo')} style={{ ...box, height: 110, overflow: 'auto' }}>
        {stops.map((s) => (
          <div key={s.pos} role="option" aria-selected={picked === s.pos} tabIndex={0} onClick={() => pick(s)} onKeyDown={(e) => e.key === 'Enter' && pick(s)} style={{ padding: '2px 10px', cursor: 'pointer', background: picked === s.pos ? 'var(--colorBrandBackground2)' : undefined }}>
            {toCm(s.pos)} cm · {t(KINDS.find(([k]) => k === s.kind)![1])}
            {s.leader && s.leader !== 'none' ? ` · ${t(LEADERS.find(([k]) => k === s.leader)![1])}` : ''}
          </div>
        ))}
      </div>
      <div style={two}>
        <div style={field}>
          <label htmlFor="tb-kind">{t('Alineación')}</label>
          <Select id="tb-kind" value={kind} onChange={(_e, v) => setKind(v.value as TabStop['kind'])}>
            {KINDS.map(([k, l]) => (
              <option key={k} value={k}>
                {t(l)}
              </option>
            ))}
          </Select>
        </div>
        <div style={field}>
          <label htmlFor="tb-leader">{t('Relleno')}</label>
          <Select id="tb-leader" value={leader} onChange={(_e, v) => setLeader(v.value as typeof leader)}>
            {LEADERS.map(([k, l]) => (
              <option key={k} value={k}>
                {t(l)}
              </option>
            ))}
          </Select>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="small" onClick={set} disabled={!pos.trim()}>
          {t('Establecer')}
        </Button>
        <Button
          size="small"
          disabled={picked === null}
          onClick={() => {
            setStops(stops.filter((s) => s.pos !== picked));
            setPicked(null);
            setPos('');
          }}
        >
          {t('Borrar')}
        </Button>
        <Button
          size="small"
          disabled={!stops.length}
          onClick={() => {
            setStops([]);
            setPicked(null);
            setPos('');
          }}
        >
          {t('Borrar todas')}
        </Button>
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ letra capital

export function DropCapDialog({ ui, onClose }: { ui: WriterUI; onClose: () => void }) {
  const c = ui.ctl;
  const cap = (selectionParagraph(c.state!)?.attrs.dropCap ?? null) as DropCap | null;
  const [type, setType] = useState<DropCap['type'] | 'none'>(cap?.type ?? 'drop');
  const [lines, setLines] = useState(String(cap?.lines ?? 3));
  const [space, setSpace] = useState(toCm(cap?.space ?? 0));
  const [font, setFont] = useState(cap?.font ?? '');
  const apply = () => {
    const v = c.view!;
    setDropCap(ui, type === 'none' ? null : type, Math.max(2, Math.min(10, Math.round(num(lines, 3)))), fromCm(space), font || null)(v.state, v.dispatch);
    onClose();
    focusDocSoon(ui);
  };
  return (
    <Modal
      title={t('Letra capital')}
      onClose={onClose}
      width={420}
      actions={
        <>
          <Button onClick={onClose}>{t('Cancelar')}</Button>
          <Button appearance="primary" onClick={apply}>
            {t('Aceptar')}
          </Button>
        </>
      }
    >
      <div style={two}>
        <div style={field}>
          <label htmlFor="dc-type">{t('Posición')}</label>
          <Select id="dc-type" value={type} onChange={(_e, v) => setType(v.value as typeof type)}>
            <option value="none">{t('Ninguna')}</option>
            <option value="drop">{t('En el texto')}</option>
            <option value="margin">{t('En el margen')}</option>
          </Select>
        </div>
        <div style={field}>
          <label htmlFor="dc-font">{t('Fuente')}</label>
          <Select id="dc-font" value={font} onChange={(_e, v) => setFont(v.value)}>
            <option value="">{t('La del texto')}</option>
            {[...new Set([...(cap?.font ? [cap.font] : []), ...FONT_NAMES])].map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </Select>
        </div>
        <div style={field}>
          <label htmlFor="dc-lines">{t('Líneas que ocupa')}</label>
          <Input id="dc-lines" type="number" min={2} max={10} value={lines} onChange={(_e, v) => setLines(v.value)} />
        </div>
        <div style={field}>
          <label htmlFor="dc-space">{t('Distancia desde el texto (cm)')}</label>
          <Input id="dc-space" type="number" min={0} step={0.1} value={space} onChange={(_e, v) => setSpace(v.value)} />
        </div>
      </div>
    </Modal>
  );
}
