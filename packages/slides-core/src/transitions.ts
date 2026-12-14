import { esc } from '@suitenova/writer-core';
import type { Transition } from './types';

/*
 * The transitions of PowerPoint: what each one is called, the element PowerPoint writes for it (measured by giving a slide every
 * `PpEntryEffect` over COM) and its options.
 */

export type TransitionAttrs = Partial<Pick<Transition, 'dir' | 'orient' | 'spokes' | 'thruBlk' | 'pattern' | 'isContent' | 'isInverted' | 'hasBounce' | 'invX' | 'prst' | 'option'>>;

export interface TransitionOption {
  label: string;
  attrs: TransitionAttrs;
}

export interface TransitionKind {
  id: string;
  label: string;
  group: 'subtle' | 'exciting' | 'dynamic';
  /** the element inside `p:transition` */
  type: string;
  /** the attributes that tell this kind from others of the same element */
  base?: TransitionAttrs;
  options?: TransitionOption[];
  /** how long PowerPoint's ribbon makes it, in milliseconds */
  ms: number;
}

const o = (label: string, attrs: TransitionAttrs): TransitionOption => ({ label, attrs });
/** Movement towards the left is «from the right», the default. */
const FROM4 = [o('Desde la derecha', { dir: 'l' }), o('Desde abajo', { dir: 'u' }), o('Desde la izquierda', { dir: 'r' }), o('Desde arriba', { dir: 'd' })];
const FROM8 = [...FROM4, o('Desde abajo a la derecha', { dir: 'lu' }), o('Desde abajo a la izquierda', { dir: 'ru' }), o('Desde arriba a la derecha', { dir: 'ld' }), o('Desde arriba a la izquierda', { dir: 'rd' })];
const SIDES = [o('Desde la derecha', { dir: 'l' }), o('Desde la izquierda', { dir: 'r' })];
const HV = [o('Horizontal', { dir: 'horz' }), o('Vertical', { dir: 'vert' })];
const INOUT = [o('Acercar', { dir: 'in' }), o('Alejar', { dir: 'out' })];
const MIRROR = [o('Desde la izquierda', { invX: false }), o('Desde la derecha', { invX: true })];
const MIRROR_BACK = [o('Desde la izquierda', { invX: true }), o('Desde la derecha', { invX: false })];

const k = (group: TransitionKind['group'], id: string, label: string, type: string, ms: number, rest: Partial<TransitionKind> = {}): TransitionKind => ({ id, label, group, type, ms, ...rest });
const prst = (id: string, label: string, ms: number, options?: TransitionOption[]) => k('exciting', id, label, 'prstTrans', ms, { base: { prst: id }, ...(options ? { options } : {}) });

export const TRANSITION_KINDS: TransitionKind[] = [
  k('subtle', 'morph', 'Transformación', 'morph', 2000, { options: [o('Objetos', { option: 'byObject' }), o('Palabras', { option: 'byWord' }), o('Caracteres', { option: 'byChar' })] }),
  k('subtle', 'fade', 'Desvanecer', 'fade', 700, { options: [o('Suavemente', { thruBlk: false }), o('En negro', { thruBlk: true })] }),
  k('subtle', 'push', 'Empujar', 'push', 1000, { options: FROM4 }),
  k('subtle', 'wipe', 'Barrido', 'wipe', 1000, { options: FROM4 }),
  k('subtle', 'split', 'Dividir', 'split', 1500, {
    options: [o('Vertical hacia fuera', { orient: 'vert', dir: 'out' }), o('Vertical hacia dentro', { orient: 'vert', dir: 'in' }), o('Horizontal hacia fuera', { orient: 'horz', dir: 'out' }), o('Horizontal hacia dentro', { orient: 'horz', dir: 'in' })],
  }),
  k('subtle', 'reveal', 'Mostrar', 'reveal', 3400, { options: [o('Suavemente desde la derecha', { dir: 'l', thruBlk: false }), o('Suavemente desde la izquierda', { dir: 'r', thruBlk: false }), o('En negro desde la derecha', { dir: 'l', thruBlk: true }), o('En negro desde la izquierda', { dir: 'r', thruBlk: true })] }),
  k('subtle', 'cut', 'Cortar', 'cut', 100, { options: [o('Directamente', { thruBlk: false }), o('En negro', { thruBlk: true })] }),
  k('subtle', 'randomBar', 'Barras aleatorias', 'randomBar', 1000, { options: HV }),
  k('subtle', 'circle', 'Círculo', 'circle', 1000),
  k('subtle', 'diamond', 'Rombo', 'diamond', 1000),
  k('subtle', 'plus', 'Más', 'plus', 1000),
  k('subtle', 'box', 'Cuadro', 'zoom', 1000, { options: INOUT }),
  k('subtle', 'pull', 'Descubrir', 'pull', 1000, { options: FROM8 }),
  k('subtle', 'cover', 'Cubrir', 'cover', 1000, { options: FROM8 }),
  k('subtle', 'flash', 'Destello', 'flash', 700),
  k('subtle', 'strips', 'Franjas', 'strips', 1000, { options: [o('Hacia arriba a la izquierda', { dir: 'lu' }), o('Hacia arriba a la derecha', { dir: 'ru' }), o('Hacia abajo a la izquierda', { dir: 'ld' }), o('Hacia abajo a la derecha', { dir: 'rd' })] }),
  k('subtle', 'newsflash', 'Noticia de última hora', 'newsflash', 1000),

  prst('fallOver', 'Caída', 1200, MIRROR),
  prst('drape', 'Paño', 1600, MIRROR),
  prst('curtains', 'Cortinas', 6000),
  prst('wind', 'Viento', 2000, MIRROR_BACK),
  prst('prestige', 'Prestigio', 2000),
  prst('fracture', 'Fractura', 2000),
  prst('crush', 'Aplastar', 2000),
  prst('peelOff', 'Despegar', 1250, MIRROR),
  prst('pageCurlSingle', 'Rizo de página', 1250, MIRROR),
  prst('pageCurlDouble', 'Rizo de página doble', 1250, MIRROR),
  prst('airplane', 'Avión', 3250, MIRROR_BACK),
  prst('origami', 'Origami', 3250, MIRROR_BACK),
  k('exciting', 'dissolve', 'Disolver', 'dissolve', 1200),
  k('exciting', 'checker', 'Tablero', 'checker', 2500, { options: [o('Desde la izquierda', { dir: 'horz' }), o('Desde arriba', { dir: 'vert' })] }),
  k('exciting', 'blinds', 'Persianas', 'blinds', 1600, { options: [o('Vertical', { dir: 'vert' }), o('Horizontal', { dir: 'horz' })] }),
  k('exciting', 'clock', 'Reloj', 'wheel', 2000, { options: [1, 2, 3, 4, 8].map((n) => o(n === 1 ? '1 radio' : `${n} radios`, { spokes: n })) }),
  k('exciting', 'wheelReverse', 'Reloj en sentido contrario', 'wheelReverse', 2000, { options: [o('1 radio', { spokes: 1 })] }),
  k('exciting', 'wedge', 'Cuña', 'wedge', 2000),
  k('exciting', 'ripple', 'Ondulación', 'ripple', 1400, { options: [o('Centro', { dir: 'center' }), o('Desde abajo a la derecha', { dir: 'lu' }), o('Desde abajo a la izquierda', { dir: 'ru' }), o('Desde arriba a la derecha', { dir: 'ld' }), o('Desde arriba a la izquierda', { dir: 'rd' })] }),
  k('exciting', 'honeycomb', 'Panal', 'honeycomb', 4400),
  k('exciting', 'glitter', 'Brillo', 'glitter', 3900, {
    options: (['diamond', 'hexagon'] as const).flatMap((pattern) => [['l', 'izquierda'], ['u', 'arriba'], ['r', 'derecha'], ['d', 'abajo']].map(([dir, side]) => o(`${pattern === 'diamond' ? 'Rombos' : 'Hexágonos'} desde ${side === 'izquierda' || side === 'derecha' ? 'la ' : ''}${side}`, { pattern, dir: dir === 'l' ? 'r' : dir === 'r' ? 'l' : dir === 'u' ? 'd' : 'u' }))),
  }),
  k('exciting', 'vortex', 'Vórtice', 'vortex', 4000, { options: FROM4 }),
  k('exciting', 'shred', 'Triturar', 'shred', 2000, { options: [o('Franjas hacia dentro', { pattern: 'strip', dir: 'in' }), o('Franjas hacia fuera', { pattern: 'strip', dir: 'out' }), o('Partículas hacia dentro', { pattern: 'rectangle', dir: 'in' }), o('Partículas hacia fuera', { pattern: 'rectangle', dir: 'out' })] }),
  k('exciting', 'switch', 'Conmutar', 'switch', 1100, { options: SIDES }),
  k('exciting', 'flip', 'Voltear', 'flip', 1200, { options: SIDES }),
  k('exciting', 'gallery', 'Galería', 'gallery', 1600, { options: SIDES }),
  k('exciting', 'cube', 'Cubo', 'prism', 1200, { base: { isContent: false, isInverted: false }, options: FROM4 }),
  k('exciting', 'prismBox', 'Caja', 'prism', 1600, { base: { isContent: false, isInverted: true }, options: FROM4 }),
  k('exciting', 'doors', 'Puertas', 'doors', 1400, { options: HV }),
  k('exciting', 'comb', 'Peine', 'comb', 1000, { options: HV }),
  k('exciting', 'warp', 'Zoom', 'warp', 800, { options: INOUT }),
  k('exciting', 'random', 'Aleatoria', 'random', 1000),

  k('dynamic', 'pan', 'Desplazar', 'pan', 1000, { options: FROM4 }),
  k('dynamic', 'ferris', 'Noria', 'ferris', 2000, { options: SIDES }),
  k('dynamic', 'conveyor', 'Transportador', 'conveyor', 1600, { options: SIDES }),
  k('dynamic', 'rotate', 'Girar', 'prism', 2000, { base: { isContent: true, isInverted: false }, options: FROM4 }),
  k('dynamic', 'window', 'Ventana', 'window', 2000, { options: HV }),
  k('dynamic', 'orbit', 'Órbita', 'prism', 2000, { base: { isContent: true, isInverted: true }, options: FROM4 }),
  k('dynamic', 'flythrough', 'Volar a través', 'flythrough', 2000, {
    options: [o('Acercar', { dir: 'in', hasBounce: false }), o('Alejar', { dir: 'out', hasBounce: false }), o('Acercar con rebote', { dir: 'in', hasBounce: true }), o('Alejar con rebote', { dir: 'out', hasBounce: true })],
  }),
];

/** What an attribute means when the file does not say it. */
function defaults(type: string): Required<TransitionAttrs> {
  const dir = type === 'split' || type === 'zoom' || type === 'warp' ? 'out' : type === 'flythrough' || type === 'shred' ? 'in' : type === 'ripple' ? 'center' : type === 'blinds' || type === 'checker' || type === 'comb' || type === 'randomBar' || type === 'doors' || type === 'window' ? 'horz' : type === 'strips' ? 'lu' : 'l';
  return { dir, orient: 'horz', spokes: 4, thruBlk: false, pattern: type === 'shred' ? 'strip' : 'diamond', isContent: false, isInverted: false, hasBounce: false, invX: false, prst: '', option: 'byObject' };
}

const matches = (t: Transition, attrs: TransitionAttrs): boolean => {
  const d = defaults(t.type);
  return (Object.keys(attrs) as (keyof TransitionAttrs)[]).every((key) => (t[key] ?? d[key]) === attrs[key]);
};

export const kindOf = (t: Transition | undefined): TransitionKind | undefined => (t ? TRANSITION_KINDS.find((x) => x.type === t.type && matches(t, x.base ?? {})) : undefined);
export const optionOf = (t: Transition | undefined): TransitionOption | undefined => (t ? kindOf(t)?.options?.find((x) => matches(t, x.attrs)) : undefined);

const EMPTY: TransitionAttrs = { dir: undefined, orient: undefined, spokes: undefined, thruBlk: undefined, pattern: undefined, isContent: undefined, isInverted: undefined, hasBounce: undefined, invX: undefined, prst: undefined, option: undefined };

/** PowerPoint does not open a file where these lack their direction, default or not. */
const NEEDS_DIR = new Set(['gallery', 'conveyor', 'ferris', 'switch', 'flip']);

/** Attributes as PowerPoint writes them: the defaults are left out. */
function clean(type: string, attrs: TransitionAttrs): TransitionAttrs {
  const d = defaults(type);
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(attrs)) {
    const keep = key === 'prst' || key === 'option' || (key === 'dir' && NEEDS_DIR.has(type)) || v !== d[key as keyof TransitionAttrs];
    out[key] = keep ? v : undefined;
  }
  return out as TransitionAttrs;
}

/**
 * A transition of that kind (with its option), keeping the timing and sound of the one there was. The original XML goes: it is
 * written again.
 */
export function makeTransition(kind: TransitionKind, option?: TransitionOption, before?: Transition): Transition {
  const chosen = option ?? kind.options?.[0];
  const sameKind = !!before && kindOf(before)?.id === kind.id;
  return {
    ...before,
    ...EMPTY,
    ...clean(kind.type, { ...kind.base, ...chosen?.attrs }),
    type: kind.type,
    dur: sameKind ? (before!.dur ?? kind.ms) : kind.ms,
    spd: 'slow',
    rawXml: undefined,
  };
}

// ------------------------------------------------------------------------------------------------ XML

const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main';
const P15 = 'http://schemas.microsoft.com/office/powerpoint/2012/main';
const P159 = 'http://schemas.microsoft.com/office/powerpoint/2015/09/main';
const P14_TYPES = new Set(['vortex', 'switch', 'flip', 'ripple', 'honeycomb', 'prism', 'doors', 'window', 'ferris', 'gallery', 'conveyor', 'pan', 'glitter', 'warp', 'flythrough', 'flash', 'shred', 'reveal', 'wheelReverse']);

/** The element names a transition can be. */
export const TRANSITION_TYPES = [...new Set(TRANSITION_KINDS.map((x) => x.type))];

function child(t: Transition): { xml: string; ns: '' | 'p14' | 'p15' | 'p159' } {
  const flag = (name: string, v: boolean | undefined) => (v ? ` ${name}="1"` : '');
  const attrs = `${t.prst ? ` prst="${esc(t.prst)}"` : ''}${t.option ? ` option="${t.option}"` : ''}${t.dir ? ` dir="${t.dir}"` : ''}${t.orient ? ` orient="${t.orient}"` : ''}${t.spokes !== undefined ? ` spokes="${t.spokes}"` : ''}${flag('thruBlk', t.thruBlk)}${t.pattern ? ` pattern="${t.pattern}"` : ''}${flag('isContent', t.isContent)}${flag('isInverted', t.isInverted)}${flag('hasBounce', t.hasBounce)}${flag('invX', t.invX)}`;
  const ns = t.type === 'prstTrans' ? 'p15' : t.type === 'morph' ? 'p159' : P14_TYPES.has(t.type) ? 'p14' : '';
  return { xml: `<${ns || 'p'}:${t.type}${attrs}/>`, ns };
}

/**
 * The XML of a transition as PowerPoint writes it: newer kinds and exact durations inside an alternate content with a fade for older
 * programs. `soundRid` is the relationship of its sound in the slide being written.
 */
export function transitionXml(t: Transition, soundRid?: string): string {
  // the original goes back as it was, unless it names a sound whose relationship is now another
  if (t.rawXml && !(t.sound && 'src' in t.sound)) return t.rawXml;
  if (t.type === 'none' && !t.sound && t.advTm === undefined && t.advClick !== false) return '';
  const a = `${t.spd ? ` spd="${t.spd}"` : ''}${t.advClick === false ? ' advClick="0"' : ''}${t.advTm !== undefined ? ` advTm="${t.advTm}"` : ''}`;
  let sound = '';
  if (t.sound && 'stop' in t.sound) sound = '<p:sndAc><p:endSnd/></p:sndAc>';
  else if (t.sound && soundRid) sound = `<p:sndAc><p:stSnd${t.sound.loop ? ' loop="1"' : ''}><p:snd r:embed="${soundRid}" name="${esc(t.sound.name ?? 'sonido.wav')}"/></p:stSnd></p:sndAc>`;
  const c = t.type === 'none' ? { xml: '', ns: '' as const } : child(t);
  const plain = (inner: string, more = '') => `<p:transition${a}${more}>${inner}</p:transition>`;
  if (!c.ns && t.dur === undefined) return plain(c.xml + sound);
  const need = c.ns || 'p14';
  const decl = need === 'p159' ? ` xmlns:p159="${P159}"` : need === 'p15' ? ` xmlns:p15="${P15}"` : ` xmlns:p14="${P14}"`;
  const dur = t.dur !== undefined ? ` xmlns:p14="${P14}" p14:dur="${t.dur}"` : '';
  // the namespace of p14 is declared once: on the choice when it is the one required, else on the element
  const choice = plain(c.xml + sound, need === 'p14' && t.dur !== undefined ? ` p14:dur="${t.dur}"` : dur);
  const fallback = plain((c.ns ? '<p:fade/>' : c.xml) + sound);
  return `<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Choice${decl} Requires="${need}">${choice}</mc:Choice><mc:Fallback>${fallback}</mc:Fallback></mc:AlternateContent>`;
}
