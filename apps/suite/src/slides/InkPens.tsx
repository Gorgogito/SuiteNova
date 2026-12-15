import { t } from '@suitenova/core-ui';
import { HL_SIZES, INK_COLORS, PEN_SIZES } from './ink';
import { useUi } from './ribbonParts';
import type { SlidesUI } from './commands';

/** Colour and tip size of the pen in use (of the pen when another tool is on). */
export function InkPens({ ui }: { ui: SlidesUI }) {
  const c = useUi(ui);
  const kind = c.tool.kind === 'ink' && c.tool.mode === 'hl' ? 'hl' : 'pen';
  const pen = c.pens[kind];
  const set = (patch: Partial<typeof pen>) => {
    c.pens = { ...c.pens, [kind]: { ...c.pens[kind], ...patch } };
    // picking a colour or a size takes the pen
    c.setTool({ kind: 'ink', mode: kind });
  };
  return (
    <div className="sl-pens" data-testid="ink-pens">
      <div className="sl-pencolors" role="radiogroup" aria-label={t('Color de la pluma')}>
        {INK_COLORS.map((k) => (
          <button key={k.value} type="button" role="radio" aria-checked={pen.color === k.value} aria-label={t(k.name)} title={t(k.name)} style={{ background: k.value }} onClick={() => set({ color: k.value })} />
        ))}
      </div>
      <label className="sl-pensize">
        {t('Grosor')}
        <select value={pen.size} onChange={(e) => set({ size: Number(e.target.value) })}>
          {(kind === 'hl' ? HL_SIZES : PEN_SIZES).map((s) => (
            <option key={s} value={s}>
              {s} mm
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
