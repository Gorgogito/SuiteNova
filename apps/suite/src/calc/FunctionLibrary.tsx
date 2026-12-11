import { Menu, MenuItem, MenuList, MenuPopover, MenuTrigger } from '@fluentui/react-components';
import { ES_FUNCTIONS, functionRegistry } from '@suitenova/calc-engine';
import { Icon, t } from '@suitenova/core-ui';
import { ChevronDown } from 'lucide-react';
import type { CalcUI } from './commands';
import { FUNCTION_DOCS } from './functionDocs';

/** The groups of the Function Library (Formulas tab): each lists the functions of one or more categories. */
export const LIBRARY: { id: string; label: string; icon: string; cats: string[] }[] = [
  { id: 'financial', label: 'Financieras', icon: 'calculator', cats: ['Financieras'] },
  { id: 'logical', label: 'Lógicas', icon: 'fx', cats: ['Lógicas'] },
  { id: 'text', label: 'Texto', icon: 'fx', cats: ['Texto'] },
  { id: 'date', label: 'Fecha y hora', icon: 'fx', cats: ['Fecha y hora'] },
  { id: 'lookup', label: 'Búsqueda y referencia', icon: 'fx', cats: ['Búsqueda y referencia', 'Matrices dinámicas'] },
  { id: 'math', label: 'Matemáticas y trigonometría', icon: 'sigma', cats: ['Matemáticas'] },
  { id: 'more', label: 'Más funciones', icon: 'fx', cats: ['Estadísticas', 'Información'] },
];

/** Names (canonical English) of the functions of the categories, in the order of the display language. */
export function libraryFunctions(cats: string[], locale: 'es' | 'en'): { name: string; local: string; cat: string }[] {
  // the functions without documentation go to «Más funciones», so none of the engine's is out of reach
  const rest = cats.includes('Estadísticas') ? [...functionRegistry.keys()].filter((n) => !FUNCTION_DOCS[n] && !n.includes('_') && !n.startsWith('_xlfn')) : [];
  return [...Object.entries(FUNCTION_DOCS).map(([name, d]) => [name, d[0]] as const), ...rest.map((n) => [n, 'Otras'] as const)]
    .filter(([, c]) => cats.includes(c) || c === 'Otras')
    .map(([name, cat]) => ({ name, local: locale === 'es' ? (ES_FUNCTIONS[name] ?? name) : name, cat }))
    .sort((a, b) => (a.cat === 'Otras' ? 99 : cats.indexOf(a.cat)) - (b.cat === 'Otras' ? 99 : cats.indexOf(b.cat)) || a.local.localeCompare(b.local));
}

export function FunctionLibrary({ ui }: { ui: CalcUI }) {
  const d = ui.doc;
  return (
    <div className="nv-rows" style={{ flexDirection: 'row', flexWrap: 'wrap', maxWidth: 560 }}>
      {LIBRARY.map((g) => {
        const fns = libraryFunctions(g.cats, d.locale);
        return (
          <Menu key={g.id} positioning="below-start">
            <MenuTrigger disableButtonEnhancement>
              <button type="button" className="nv-btn nv-btn--small nv-btn--menu" data-nv-item={`fn-${g.id}`} aria-label={t(g.label)} title={t(g.label)} aria-haspopup="menu">
                <Icon name={g.icon} size={16} />
                <span className="nv-btn__label">{t(g.label)}</span>
                <ChevronDown size={12} className="nv-btn__chevron" />
              </button>
            </MenuTrigger>
            <MenuPopover style={{ maxHeight: 360, overflow: 'auto' }}>
              <MenuList>
                {fns.map((f) => (
                  <MenuItem key={f.name} onClick={() => d.insertFunction(f.local)}>
                    {f.local}
                  </MenuItem>
                ))}
              </MenuList>
            </MenuPopover>
          </Menu>
        );
      })}
    </div>
  );
}
