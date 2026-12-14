// «Ver en paralelo»: el otro documento se abre en su propia ventana (completo, paginado y editable), las dos se colocan
// una junto a otra y el desplazamiento puede ir a la vez.
import { isTauri, openModuleWindow } from '../platform';

export type SideMessage =
  | { type: 'hello' }
  | { type: 'file'; name: string; data: Uint8Array }
  | { type: 'scroll'; at: number }
  | { type: 'sync'; on: boolean }
  | { type: 'closed' };

export interface SideLink {
  sync: boolean;
  setSync(on: boolean): void;
  close(): void;
}

export const sideChannel = (id: string) => `nova-writer-side-${id}`;

/**
 * One end of the pair. `file` is what the first window hands over when the second one asks for it (only in the browser:
 * on the desktop the second window reads the file itself and saves over it).
 */
export function joinSide(id: string, scroller: HTMLElement, opts: { file?: { name: string; data: Uint8Array }; receive?: (name: string, data: Uint8Array) => void; changed: () => void; closed: () => void }): SideLink {
  const channel = new BroadcastChannel(sideChannel(id));
  const post = (m: SideMessage) => channel.postMessage(m);
  // where the other window put this one: that scroll is not sent back to it
  let placed: number | null = null;
  const fraction = () => {
    const room = scroller.scrollHeight - scroller.clientHeight;
    return room > 0 ? scroller.scrollTop / room : 0;
  };
  const onScroll = () => {
    if (placed !== null && Math.abs(scroller.scrollTop - placed) < 2) return;
    placed = null;
    if (link.sync) post({ type: 'scroll', at: fraction() });
  };
  const bye = () => post({ type: 'closed' });
  const link: SideLink = {
    sync: true,
    setSync(on) {
      link.sync = on;
      post({ type: 'sync', on });
      opts.changed();
    },
    close() {
      bye();
      scroller.removeEventListener('scroll', onScroll);
      window.removeEventListener('pagehide', bye);
      channel.close();
    },
  };
  channel.onmessage = (e: MessageEvent<SideMessage>) => {
    const m = e.data;
    if (m.type === 'hello' && opts.file) post({ type: 'file', ...opts.file });
    else if (m.type === 'file') opts.receive?.(m.name, m.data);
    else if (m.type === 'scroll' && link.sync) {
      placed = m.at * (scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTop = placed;
      placed = scroller.scrollTop;
    } else if (m.type === 'sync') {
      link.sync = m.on;
      opts.changed();
    } else if (m.type === 'closed') opts.closed();
  };
  scroller.addEventListener('scroll', onScroll);
  window.addEventListener('pagehide', bye);
  if (opts.receive) post({ type: 'hello' });
  return link;
}

/** Put this window on one half of the screen. In the browser only windows opened by a script can be moved. */
export async function takeHalf(half: 'left' | 'right'): Promise<void> {
  if (!isTauri()) return;
  const { getCurrentWindow, currentMonitor } = await import('@tauri-apps/api/window');
  const { PhysicalPosition, PhysicalSize } = await import('@tauri-apps/api/dpi');
  const win = getCurrentWindow();
  const monitor = await currentMonitor();
  if (!monitor) return;
  if (await win.isMaximized()) await win.toggleMaximize();
  const area = (monitor as unknown as { workArea?: { position: { x: number; y: number }; size: { width: number; height: number } } }).workArea ?? { position: monitor.position, size: monitor.size };
  const width = Math.floor(area.size.width / 2);
  await win.setSize(new PhysicalSize(width, area.size.height));
  await win.setPosition(new PhysicalPosition(area.position.x + (half === 'right' ? width : 0), area.position.y));
}

/** Open the other document in a window of its own, tied to this one by `id`. */
export async function openSide(id: string, title: string, path: string | null): Promise<void> {
  await openModuleWindow('writer', title, path ?? undefined, { side: id });
  await takeHalf('left');
}
