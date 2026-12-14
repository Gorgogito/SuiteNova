import { Icon, t } from '@suitenova/core-ui';
import { PRESETS, TRANSITION_KINDS, attrOfEffect, kindOf, makeTransition, optionOf, docText, effectXml, iterateXml, presetInfo, totalDuration, withAttr, withDuration, type AnimEffect, type PresetInfo, type SlideElement } from '@suitenova/slides-core';
import { useEffect, useRef, useState } from 'react';
import { addEffect, applyEffect, editEffect, effectsOf, moveEffect, moveEffectTo, patchEffect, removeEffect, selectedEffect, setByParagraph, setOption, setTransition, pickTransitionSound, setTransitionSound } from './animctl';
import type { SlidesUI } from './commands';
import { clickGroups, timeline, triggerGroups } from './present/engine';
import { Gallery, useUi } from './ribbonParts';

/** A number box that commits on Enter or when it loses focus (so that typing is one undo step, not one per digit). */
export function NumField({ label, value, onCommit, min = 0, max = 3600, step = 0.1, unit = 's', disabled }: { label: string; value: number; onCommit: (v: number) => void; min?: number; max?: number; step?: number; unit?: string; disabled?: boolean }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const commit = () => {
    const n = Number(text.replace(',', '.'));
    if (!Number.isFinite(n)) return setText(String(value));
    const v = Math.min(max, Math.max(min, n));
    setText(String(v));
    if (v !== value) onCommit(v);
  };
  return (
    <label className="sl-numfield">
      <span>{label}</span>
      <input type="number" inputMode="decimal" min={min} max={max} step={step} value={text} disabled={disabled} aria-label={label} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === 'Enter' && commit()} />
      <span aria-hidden="true">{unit}</span>
    </label>
  );
}

const SECOND = 1000;

// ------------------------------------------------------------------------------------------ transitions

const GROUPS = [
  { id: 'subtle', label: 'Sutiles' },
  { id: 'exciting', label: 'Llamativas' },
  { id: 'dynamic', label: 'Contenido dinámico' },
] as const;

export function TransitionGallery({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const cur = c.slide.transition;
  const kind = kindOf(cur);
  const none = !cur || cur.type === 'none';
  return (
    <Gallery label={t('Transición')} icon="slideshow" wide>
      {(close) => {
        const pick = (run: () => void) => () => {
          run();
          close();
          c.containerFocus?.();
        };
        return (
          <div className="sl-effects sl-effects--anim" role="menu" aria-label={t('Transiciones')}>
            {GROUPS.map((g) => (
              <div key={g.id} className="sl-effects__group" role="group" aria-label={t(g.label)}>
                <div className="sl-swatchtitle">{t(g.label)}</div>
                {g.id === 'subtle' && (
                  <button type="button" role="menuitemradio" aria-checked={none} onClick={pick(() => setTransition(c, (old) => (old?.advTm !== undefined || old?.sound ? { type: 'none', advTm: old.advTm, advClick: old.advClick, sound: old.sound } : undefined)))}>
                    <span className="sl-effects__name">{t('Ninguna')}</span>
                  </button>
                )}
                {TRANSITION_KINDS.filter((k) => k.group === g.id).map((k) => (
                  <button key={k.id} type="button" role="menuitemradio" aria-checked={kind?.id === k.id} title={t(k.label)} onClick={pick(() => setTransition(c, (old) => makeTransition(k, undefined, old)))}>
                    <span className="sl-effects__name">{t(k.label)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        );
      }}
    </Gallery>
  );
}

export function TransitionOptions({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const cur = c.slide.transition;
  const kind = kindOf(cur);
  const chosen = optionOf(cur);
  return (
    <Gallery label={t('Opciones de efectos')} icon="settings" size="large">
      {(close) => (
        <div className="sl-effects" role="menu" aria-label={t('Opciones de efectos')}>
          {!kind?.options && <div className="sl-swatchtitle">{t('Esta transición no tiene opciones.')}</div>}
          {kind?.options?.map((o) => (
            <button
              key={o.label}
              type="button"
              role="menuitemradio"
              aria-checked={chosen === o}
              onClick={() => {
                setTransition(c, (old) => makeTransition(kind, o, old));
                close();
              }}
            >
              <span className="sl-effects__name">{t(o.label)}</span>
            </button>
          ))}
        </div>
      )}
    </Gallery>
  );
}

export function TransitionTiming({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const cur = c.slide.transition;
  const has = !!cur && cur.type !== 'none';
  const dur = cur?.dur ?? ({ slow: 1000, med: 700, fast: 500 }[cur?.spd ?? 'med'] ?? 700);
  const timed = cur?.advTm !== undefined;
  const file = useRef<HTMLInputElement>(null);
  const set = (patch: Partial<NonNullable<typeof cur>>) => setTransition(c, (old) => ({ ...(old ?? { type: 'none' }), ...patch, rawXml: undefined }));
  const sound = cur?.sound;
  const current = !sound ? '' : 'stop' in sound ? 'stop' : 'file';
  return (
    <div className="sl-timing-cols">
      <div className="sl-timing">
        <label className="sl-numfield">
          <span>{t('Sonido')}</span>
          <select
            value={current}
            aria-label={t('Sonido')}
            onChange={(e) => {
              if (e.target.value === 'pick') file.current?.click();
              else setTransitionSound(c, e.target.value === 'stop' ? { stop: true } : undefined);
            }}
          >
            <option value="">{t('(sin sonido)')}</option>
            <option value="stop">{t('Detener el sonido anterior')}</option>
            {sound && 'src' in sound && <option value="file">{sound.name ?? t('Sonido')}</option>}
            <option value="pick">{t('Otro sonido…')}</option>
          </select>
        </label>
        <input
          ref={file}
          type="file"
          accept="audio/*"
          hidden
          data-testid="transition-sound"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pickTransitionSound(c, f);
            e.target.value = '';
          }}
        />
        <NumField label={t('Duración')} value={dur / SECOND} disabled={!has} onCommit={(v) => set({ dur: Math.round(v * SECOND), spd: cur?.spd ?? 'slow' })} min={0.01} max={60} step={0.25} />
        <label className="sl-check">
          <input type="checkbox" checked={!!sound && 'src' in sound && !!sound.loop} disabled={!sound || !('src' in sound)} onChange={(e) => sound && 'src' in sound && setTransitionSound(c, { ...sound, loop: e.target.checked })} />
          {t('Repetir hasta el siguiente sonido')}
        </label>
      </div>
      <div className="sl-timing">
        <label className="sl-check">
          <input type="checkbox" checked={cur?.advClick !== false} onChange={(e) => set({ advClick: e.target.checked })} />
          {t('Al hacer clic con el mouse')}
        </label>
        <label className="sl-check">
          <input type="checkbox" checked={timed} onChange={(e) => set({ advTm: e.target.checked ? 5000 : undefined })} />
          {t('Después de')}
        </label>
        <NumField label={t('Tiempo')} value={(cur?.advTm ?? 0) / SECOND} disabled={!timed} onCommit={(v) => set({ advTm: Math.round(v * SECOND) })} max={86400} step={1} />
      </div>
    </div>
  );
}

// ------------------------------------------------------------------------------------------ animations

const CLASSES: { cls: PresetInfo['cls']; label: string; shape?: boolean }[] = [
  { cls: 'entr', label: 'Entrada' },
  { cls: 'emph', label: 'Énfasis' },
  { cls: 'exit', label: 'Salida' },
  { cls: 'path', label: 'Trayectorias de la animación', shape: false },
  { cls: 'path', label: 'Trayectorias con forma', shape: true },
];

const DRAW_MODES = [
  { mode: 'polygon', label: 'Dibujar líneas' },
  { mode: 'curve', label: 'Dibujar curva' },
  { mode: 'scribble', label: 'Dibujar a mano alzada' },
] as const;

export function AnimGallery({ ui, mode }: { ui: SlidesUI; mode: 'apply' | 'add' }) {
  const c = useUi(ui);
  const sel = selectedEffect(c);
  return (
    <Gallery label={mode === 'apply' ? t('Animación') : t('Agregar animación')} icon="sparkles" wide>
      {(close) => (
        <div className="sl-effects sl-effects--anim" role="menu" aria-label={t('Animaciones')}>
          {CLASSES.map((k) => (
            <div key={k.label} className="sl-effects__group" role="group" aria-label={t(k.label)}>
              <div className="sl-swatchtitle">{t(k.label)}</div>
              {PRESETS.filter((p) => p.cls === k.cls && (k.shape === undefined || !!p.shape === k.shape)).map((p) => (
                <button
                  key={`${p.cls}${p.id}`}
                  type="button"
                  role="menuitem"
                  title={t(p.label)}
                  aria-checked={mode === 'apply' && sel?.cls === p.cls && sel.preset === p.id}
                  onClick={() => {
                    (mode === 'apply' ? applyEffect : addEffect)(c, p);
                    close();
                    c.containerFocus?.();
                  }}
                >
                  <span className="sl-effects__name">{t(p.label)}</span>
                </button>
              ))}
              {k.cls === 'path' &&
                k.shape === false &&
                DRAW_MODES.map((d) => (
                  <button
                    key={d.mode}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      close();
                      if (c.selection.length !== 1) return void c.say('Seleccione un solo objeto para dibujar su trayectoria.');
                      c.setTool({ kind: 'freeform', mode: d.mode, motion: c.selection[0]! });
                      c.containerFocus?.();
                    }}
                  >
                    <span className="sl-effects__name">{t(d.label)}</span>
                  </button>
                ))}
            </div>
          ))}
        </div>
      )}
    </Gallery>
  );
}

const UNITS = [
  ['all', 'Todo a la vez'],
  ['wd', 'Por palabra'],
  ['lt', 'Por letra'],
] as const;

export function AnimOptions({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const sel = selectedEffect(c);
  const info = sel && presetInfo(sel.cls, sel.preset);
  const el = sel ? c.element(sel.target) : undefined;
  const hasText = el?.kind === 'shape' && !!el.text && docText(el.text.doc).trim().length > 0;
  const unit = sel ? (/type="(wd|lt)"/.exec(effectXml(sel).iterate)?.[1] ?? 'all') : 'all';
  const check = (label: string, on: boolean, run: () => void, close: () => void) => (
    <button
      key={label}
      type="button"
      role="menuitemradio"
      aria-checked={on}
      onClick={() => {
        run();
        close();
      }}
    >
      <span className="sl-effects__name">{t(label)}</span>
    </button>
  );
  return (
    <Gallery label={t('Opciones de efectos')} icon="settings">
      {(close) => (
        <div className="sl-effects" role="menu" aria-label={t('Opciones de efectos')}>
          {!info?.subtypes && !hasText && <div className="sl-swatchtitle">{sel ? t('Esta animación no tiene opciones.') : t('Seleccione una animación en el panel.')}</div>}
          {info?.subtypes?.map((s) => check(s.label, sel!.subtype === s.id, () => setOption(c, s.id), close))}
          {hasText && (
            <>
              <div className="sl-swatchtitle">{t('Secuencia')}</div>
              {check('Como un objeto', !sel!.para, () => setByParagraph(c, false), close)}
              {check('Por párrafo', !!sel!.para, () => setByParagraph(c, true), close)}
              <div className="sl-swatchtitle">{t('Animar el texto')}</div>
              {UNITS.map(([id, label]) => check(label, unit === id, () => editEffect(c, (e) => ({ ...e, iterate: iterateXml(id) })), close))}
            </>
          )}
        </div>
      )}
    </Gallery>
  );
}

const TRIGGERS: { id: AnimEffect['trigger']; label: string }[] = [
  { id: 'onClick', label: 'Al hacer clic' },
  { id: 'withPrev', label: 'Con la anterior' },
  { id: 'afterPrev', label: 'Después de la anterior' },
];

const REPEATS: [string, string][] = [
  ['', '(ninguna)'],
  ['2000', '2'],
  ['3000', '3'],
  ['4000', '4'],
  ['5000', '5'],
  ['10000', '10'],
  ['indefinite', 'Hasta el final de la diapositiva'],
];

/** What an object is called in the lists: its text, else its name. */
const elementName = (el: SlideElement): string => (el.kind === 'shape' && el.text && docText(el.text.doc).trim().slice(0, 28)) || (el as { name?: string }).name || el.kind;

export function AnimTiming({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const sel = selectedEffect(c);
  const attr = (name: string) => (sel ? attrOfEffect(sel, name) : undefined);
  const toggle = (label: string, on: boolean, patch: (e: AnimEffect, on: boolean) => AnimEffect) => (
    <label className="sl-check">
      <input type="checkbox" checked={on} disabled={!sel} onChange={(ev) => editEffect(c, (e) => patch(e, ev.target.checked))} />
      {t(label)}
    </label>
  );
  return (
    <div className="sl-timing-cols">
      <div className="sl-timing">
        <label className="sl-numfield">
          <span>{t('Inicio')}</span>
          <select value={sel?.trigger ?? 'onClick'} disabled={!sel} aria-label={t('Inicio')} onChange={(e) => sel && patchEffect(c, sel.id, { trigger: e.target.value as AnimEffect['trigger'] }, 'Cambiar el inicio')}>
            {TRIGGERS.map((x) => (
              <option key={x.id} value={x.id}>{t(x.label)}</option>
            ))}
          </select>
        </label>
        <NumField label={t('Duración')} value={(sel?.dur ?? 500) / SECOND} disabled={!sel || (sel.dur ?? 500) <= 1} onCommit={(v) => editEffect(c, (e) => withDuration(e, Math.round(v * SECOND)))} min={0.01} max={60} step={0.25} />
        <NumField label={t('Retraso')} value={(sel?.delay ?? 0) / SECOND} disabled={!sel} onCommit={(v) => sel && patchEffect(c, sel.id, { delay: Math.round(v * SECOND) })} max={60} step={0.25} />
      </div>
      <div className="sl-timing">
        <label className="sl-numfield">
          <span>{t('Repetir')}</span>
          <select value={attr('repeatCount') ?? ''} disabled={!sel} aria-label={t('Repetir')} onChange={(ev) => editEffect(c, (e) => withAttr(e, 'repeatCount', ev.target.value || undefined))}>
            {REPEATS.map(([v, label]) => (
              <option key={v} value={v}>{t(label)}</option>
            ))}
          </select>
        </label>
        <label className="sl-numfield">
          <span>{t('Desencadenador')}</span>
          <select value={sel?.triggerShape ?? ''} disabled={!sel} aria-label={t('Desencadenador')} onChange={(ev) => editEffect(c, (e) => ({ ...e, triggerShape: ev.target.value || undefined, trigger: ev.target.value && !e.triggerShape && !e.para ? 'onClick' : e.trigger }), 'Cambiar el desencadenador')}>
            <option value="">{t('Secuencia de clics')}</option>
            {c.slide.shapes.map((el) => (
              <option key={el.id} value={el.id}>{t('Clic en {a}', { a: elementName(el) })}</option>
            ))}
          </select>
        </label>
        {toggle('Autorreversa', attr('autoRev') === '1', (e, on) => withAttr(e, 'autoRev', on ? '1' : undefined))}
      </div>
      <div className="sl-timing">
        {toggle('Comienzo suave', !!Number(attr('accel') ?? 0), (e, on) => withAttr(e, 'accel', on ? '50000' : undefined))}
        {toggle('Finalización suave', !!Number(attr('decel') ?? 0), (e, on) => withAttr(e, 'decel', on ? '50000' : undefined))}
        {toggle('Rebobinar al terminar', attr('fill') === 'remove', (e, on) => withAttr(e, 'fill', on ? 'remove' : 'hold'))}
      </div>
    </div>
  );
}

/** The list of animations of the slide, in play order: the clicks first, then what each trigger shape starts. */
export function AnimPane({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const list = effectsOf(c.slide);
  const [drag, setDrag] = useState<string | null>(null);
  const nameOf = (id: string) => {
    const el = c.element(id);
    return el ? elementName(el) : t('(objeto eliminado)');
  };
  const triggered = triggerGroups(c.slide);
  const sequences: { key: string; items: AnimEffect[] }[] = [{ key: '', items: list.filter((e) => !e.triggerShape) }];
  for (const [shape, groups] of triggered) sequences.push({ key: shape, items: groups.flat() });
  // where each effect starts and ends within its click, for the time bars
  const bars = new Map<string, { start: number; dur: number }>();
  let longest = 1;
  for (const g of [...clickGroups(c.slide), ...[...triggered.values()].flat()])
    for (const { e, start } of timeline(g)) {
      const dur = totalDuration(e);
      bars.set(e.id, { start, dur });
      longest = Math.max(longest, start + dur);
    }
  return (
    <aside className="sl-pane sl-animpane nv-panel" aria-label={t('Panel de animación')}>
      <header>
        <b>{t('Panel de animación')}</b>
        <button type="button" aria-label={t('Cerrar el panel')} onClick={() => ((c.pane = 'none'), c.touch())}>×</button>
      </header>
      {!list.length && <p className="sl-pane__empty">{t('Esta diapositiva no tiene animaciones. Seleccione un objeto y elija un efecto en la pestaña Animaciones.')}</p>}
      {sequences.map((seq) => {
        let clicks = 0;
        const label = seq.key ? t('Desencadenador: {a}', { a: nameOf(seq.key) }) : t('Animaciones de la diapositiva');
        return (
          <div key={seq.key}>
            {seq.key && <div className="sl-animlist__trigger">{label}</div>}
            <ol className="sl-animlist" role="listbox" aria-label={label}>
              {seq.items.map((e) => {
                if (e.trigger === 'onClick') clicks++;
                const info = presetInfo(e.cls, e.preset);
                const bar = bars.get(e.id);
                return (
                  <li
                    key={e.id}
                    role="option"
                    aria-selected={c.selEffect === e.id}
                    className={c.selEffect === e.id ? 'is-sel' : ''}
                    draggable
                    onDragStart={() => setDrag(e.id)}
                    onDragOver={(ev) => drag && ev.preventDefault()}
                    onDrop={() => {
                      if (drag) moveEffectTo(c, drag, list.findIndex((x) => x.id === e.id));
                      setDrag(null);
                    }}
                    onClick={() => ((c.selEffect = e.id), c.select([e.target]))}
                  >
                    <span className="sl-animlist__n" title={t(TRIGGERS.find((x) => x.id === e.trigger)!.label)}>{e.trigger === 'onClick' ? clicks : e.trigger === 'withPrev' ? '＋' : '▸'}</span>
                    <span className={`sl-animlist__cls sl-animlist__cls--${e.cls}`} aria-hidden="true">{e.cls === 'entr' ? '★' : e.cls === 'exit' ? '✕' : e.cls === 'path' ? '↝' : e.cls === 'mediacall' ? '▶' : '◆'}</span>
                    <span className="sl-animlist__name">
                      {nameOf(e.target)}
                      {e.para ? ` · ${t('párrafo {a}', { a: e.para[0] + 1 })}` : ''}
                      <small>{info ? t(info.label) : e.cls === 'mediacall' ? t('Multimedia') : t('Efecto')}</small>
                      {bar && <span className={`sl-animlist__bar sl-animlist__bar--${e.cls}`} aria-hidden="true" style={{ marginLeft: `${(bar.start / longest) * 100}%`, width: `${Math.max(2, (bar.dur / longest) * 100)}%` }} />}
                    </span>
                    <button type="button" aria-label={t('Quitar animación')} onClick={(ev) => (ev.stopPropagation(), removeEffect(c, e.id))}>×</button>
                  </li>
                );
              })}
            </ol>
          </div>
        );
      })}
      <footer>
        <button type="button" disabled={!list.length} onClick={() => ui.present('current', { preview: 'animation' })}>
          <Icon name="play" /> {t('Reproducir')}
        </button>
        <button type="button" disabled={!c.selEffect} onClick={() => c.selEffect && moveEffect(c, c.selEffect, -1)}>
          <Icon name="chevronUp" /> {t('Subir')}
        </button>
        <button type="button" disabled={!c.selEffect} onClick={() => c.selEffect && moveEffect(c, c.selEffect, 1)}>
          <Icon name="chevronDown" /> {t('Bajar')}
        </button>
      </footer>
    </aside>
  );
}
