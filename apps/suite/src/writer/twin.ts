// «Nueva ventana»: una segunda ventana con el editor completo sobre el mismo documento. La primera manda: cuenta las
// versiones y, si la otra escribe sobre una versión vieja, le vuelve a enviar el documento entero. Las ventanas se hablan
// por un BroadcastChannel; los cambios del texto viajan como pasos de ProseMirror y el resto (estilos, comentarios,
// encabezados…) entero cuando cambia.
import type { Node as PMNode } from 'prosemirror-model';
import type { Transaction } from 'prosemirror-state';
import { Step } from 'prosemirror-transform';
import { writerSchema, type WriterDoc } from '@suitenova/writer-core';
import type { WriterCtl } from './doc';

/** A document without its body, with the header and footer texts as plain data. */
type Shared = Omit<WriterDoc, 'body' | 'parts'> & { parts: Record<string, unknown> };
interface Names {
  fileName: string | null;
  filePath: string | null;
  dirty: boolean;
  password: string | null;
}

export type TwinMessage =
  | { type: 'hello'; from: string }
  | { type: 'state'; from: 'main'; rev: number; body: unknown; shared: Shared; names: Names }
  | { type: 'steps'; from: string; base: number; rev: number; steps: unknown[]; size: number }
  | { type: 'shared'; from: string; shared: Shared; names: Names }
  | { type: 'save'; from: string; saveAs: boolean }
  | { type: 'resync'; from: string }
  | { type: 'closed'; from: 'main' };

export const twinChannel = (id: string) => `nova-writer-twin-${id}`;

const sharedOf = (ctl: WriterCtl): Shared => {
  const { body: _body, parts, ...rest } = ctl.toWriterDoc();
  return { ...rest, parts: Object.fromEntries(Object.entries(parts).map(([k, v]) => [k, v.toJSON()])) };
};
const docOf = (shared: Shared, body: PMNode): WriterDoc => ({ ...shared, body, parts: Object.fromEntries(Object.entries(shared.parts).map(([k, v]) => [k, writerSchema.nodeFromJSON(v)])) });
const namesOf = (ctl: WriterCtl): Names => ({ fileName: ctl.fileName, filePath: ctl.filePath, dirty: ctl.dirty, password: ctl.password });
const signatureOf = (shared: Shared, names: Names) => JSON.stringify([shared, names], (_k, v) => (v instanceof Uint8Array ? `${v.length}:${v.slice(0, 64).join(',')}` : v));

/** Apply what the other window did: it is not tracked again, not undone from here and not sent back. */
function applySteps(ctl: WriterCtl, steps: unknown[], size: number): boolean {
  const view = ctl.mainView;
  if (!view) return false;
  try {
    const tr = view.state.tr;
    for (const json of steps) tr.step(Step.fromJSON(writerSchema, json as never));
    tr.setMeta('nw-twin', true).setMeta('nw-no-track', true).setMeta('nw-allow', true).setMeta('addToHistory', false);
    view.dispatch(tr);
    return view.state.doc.content.size === size;
  } catch {
    return false;
  }
}

const localSteps = (trs: readonly Transaction[]): unknown[] => (trs.some((tr) => tr.getMeta('nw-twin') || tr.getMeta('nw-load')) ? [] : trs.flatMap((tr) => tr.steps.map((s) => s.toJSON())));

/** The window the others follow. `save` is what a second window asks for with Ctrl+S. */
export function hostTwins(ctl: WriterCtl, id: string, save: (saveAs: boolean) => void): () => void {
  const channel = new BroadcastChannel(twinChannel(id));
  const post = (m: TwinMessage) => channel.postMessage(m);
  let rev = 0;
  let author = 'main';
  let timer = 0;
  let last = signatureOf(sharedOf(ctl), namesOf(ctl));
  const state = () => post({ type: 'state', from: 'main', rev, body: ctl.mainView!.state.doc.toJSON(), shared: sharedOf(ctl), names: namesOf(ctl) });
  const tap = (trs: readonly Transaction[]) => {
    const view = ctl.mainView!;
    // a change applied for another window is passed on to the rest under its name
    const remote = trs[0]?.getMeta('nw-twin-from') as string | undefined;
    const steps = remote ? trs.flatMap((tr) => tr.steps.map((s) => s.toJSON())) : localSteps(trs);
    if (!steps.length) return;
    post({ type: 'steps', from: remote ?? author, base: rev, rev: rev + 1, steps, size: view.state.doc.content.size });
    rev++;
  };
  const shared = () => {
    const now = sharedOf(ctl);
    const names = namesOf(ctl);
    const sig = signatureOf(now, names);
    if (sig === last) return;
    last = sig;
    post({ type: 'shared', from: 'main', shared: now, names });
  };
  ctl.twinTap = tap;
  const off = ctl.subscribe(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(shared, 300);
  });
  channel.onmessage = (e: MessageEvent<TwinMessage>) => {
    const m = e.data;
    if (m.type === 'hello' || m.type === 'resync') state();
    else if (m.type === 'save') save(m.saveAs);
    else if (m.type === 'shared') {
      ctl.applyShared(docOf(m.shared, ctl.mainView!.state.doc));
      last = signatureOf(sharedOf(ctl), namesOf(ctl));
      post({ ...m, names: namesOf(ctl) });
    } else if (m.type === 'steps') {
      const view = ctl.mainView;
      if (!view || m.base !== rev) return state();
      try {
        const tr = view.state.tr;
        for (const json of m.steps) tr.step(Step.fromJSON(writerSchema, json as never));
        tr.setMeta('nw-twin-from', m.from).setMeta('nw-no-track', true).setMeta('nw-allow', true).setMeta('addToHistory', false);
        view.dispatch(tr);
      } catch {
        state();
      }
    }
  };
  const bye = () => post({ type: 'closed', from: 'main' });
  window.addEventListener('pagehide', bye);
  return () => {
    off();
    window.clearTimeout(timer);
    window.removeEventListener('pagehide', bye);
    ctl.twinTap = null;
    bye();
    channel.close();
  };
}

/**
 * A second window. `ready` runs when the document arrives; `lost` when the first window closes, and from then on this one
 * is a window like any other, with the document and where to save it.
 */
export function followTwin(ctl: WriterCtl, id: string, ready: () => void, lost: (dirty: boolean) => void): { save(saveAs: boolean): void; dispose(): void } {
  const channel = new BroadcastChannel(twinChannel(id));
  const me = Math.random().toString(36).slice(2, 8);
  const post = (m: TwinMessage) => channel.postMessage(m);
  let rev = -1;
  let timer = 0;
  let last = '';
  let dirty = false;
  let alone = false;
  const resync = () => {
    rev = -1;
    post({ type: 'resync', from: me });
  };
  const shared = () => {
    if (alone || rev < 0) return;
    const now = sharedOf(ctl);
    const sig = signatureOf(now, { ...namesOf(ctl), dirty: false });
    if (sig === last) return;
    last = sig;
    post({ type: 'shared', from: me, shared: now, names: namesOf(ctl) });
  };
  const remember = () => (last = signatureOf(sharedOf(ctl), { ...namesOf(ctl), dirty: false }));
  ctl.twinTap = (trs) => {
    const steps = localSteps(trs);
    if (alone || rev < 0 || !steps.length) return;
    post({ type: 'steps', from: me, base: rev, rev: rev + 1, steps, size: ctl.mainView!.state.doc.content.size });
    rev++;
  };
  const off = ctl.subscribe(() => {
    window.clearTimeout(timer);
    timer = window.setTimeout(shared, 300);
  });
  channel.onmessage = (e: MessageEvent<TwinMessage>) => {
    const m = e.data;
    // the other second windows are heard through the first one
    if (m.type === 'hello' || m.type === 'resync' || m.type === 'save') return;
    if (m.type === 'closed') {
      alone = true;
      ctl.dirty = dirty;
      ctl.touch();
      lost(dirty);
      return;
    }
    if (m.from !== 'main' && m.type === 'state') return;
    if (m.type === 'state') {
      ctl.adopt(docOf(m.shared, writerSchema.nodeFromJSON(m.body)), m.names.fileName, m.names.filePath);
      ctl.password = m.names.password;
      dirty = m.names.dirty;
      rev = m.rev;
      remember();
      ready();
    } else if (rev < 0 || m.from === me) {
      return;
    } else if (m.type === 'shared') {
      // what another second window sent reaches here both directly and through the first one: applying it twice is harmless
      ctl.applyShared(docOf(m.shared, ctl.mainView!.state.doc));
      ctl.fileName = m.names.fileName;
      ctl.filePath = m.names.filePath;
      dirty = m.names.dirty;
      remember();
    } else if (m.base !== rev || !applySteps(ctl, m.steps, m.size)) {
      // only the first window numbers the versions: a message from another second window is waited for from it
      if (m.base >= rev) resync();
    } else {
      rev = m.rev;
      dirty = true;
    }
  };
  post({ type: 'hello', from: me });
  return {
    save(saveAs) {
      shared();
      post({ type: 'save', from: me, saveAs });
    },
    dispose() {
      off();
      window.clearTimeout(timer);
      ctl.twinTap = null;
      channel.close();
    },
  };
}
