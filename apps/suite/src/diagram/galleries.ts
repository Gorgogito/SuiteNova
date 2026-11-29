import { importVssx, type StencilMaster } from '@suitenova/diagram-core';

/*
 * The stencil files of Visio the person has opened. Their shapes are kept on this computer, so that they are there the
 * next time; they are never sent anywhere nor put inside the drawings until one of them is used.
 */

export interface Gallery {
  id: string;
  /** The name of the file, without its extension. */
  name: string;
  masters: StencilMaster[];
  added: number;
}

const DB = 'nova-diagram-galleries';
const STORE = 'galleries';
export const MAX_FILE = 60 * 1024 * 1024;

let list: Gallery[] = [];
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

export const galleries = (): Gallery[] => list;
export const masterOfGallery = (gallery: string, master: string): StencilMaster | undefined => list.find((g) => g.id === gallery)?.masters.find((m) => m.id === master);

export function watchGalleries(fn: () => void): () => void {
  listeners.add(fn);
  void load();
  return () => {
    listeners.delete(fn);
  };
}

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction(STORE, mode);
      const asked = work(tx.objectStore(STORE));
      tx.oncomplete = () => {
        db.close();
        resolve(asked ? asked.result : undefined);
      };
      tx.onerror = tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

const stored = typeof indexedDB !== 'undefined';
const sorted = (l: Gallery[]) => [...l].sort((a, b) => a.added - b.added);

/** Reads what was kept (once). */
export function load(): Promise<void> {
  loading ??= (async () => {
    if (!stored) return;
    try {
      const kept = ((await run('readonly', (s) => s.getAll() as IDBRequest<Gallery[]>)) ?? []).filter((g) => g && Array.isArray(g.masters));
      // what was opened meanwhile stays
      list = sorted([...kept.filter((g) => !list.some((x) => x.id === g.id)), ...list]);
      tell();
    } catch {
      /* nothing kept can be read: the galleries last as long as the window */
    }
  })();
  return loading;
}

export interface Opened {
  gallery: Gallery;
  warnings: string[];
  /** Whether it will be there next time. */
  kept: boolean;
}

/** Opens a .vssx file as a gallery; one opened again takes the place of the former. */
export async function openGallery(fileName: string, data: Uint8Array, now = Date.now()): Promise<Opened> {
  if (/\.vss$/i.test(fileName)) throw new Error('Las galerías .vss antiguas no se pueden abrir: en Visio, guárdala como .vssx.');
  if (data.length > MAX_FILE) throw new Error('La galería pesa más de 60 MB.');
  await load();
  const r = await importVssx(data);
  const name = fileName.replace(/\.vss[xm]$/i, '').slice(0, 120) || 'Galería';
  const old = list.find((g) => g.name.toLowerCase() === name.toLowerCase());
  const gallery: Gallery = { id: old?.id ?? `g${now.toString(36)}`, name, masters: r.masters, added: old?.added ?? now };
  list = sorted([...list.filter((g) => g.id !== gallery.id), gallery]);
  tell();
  let kept = false;
  if (stored) {
    try {
      await run('readwrite', (s) => void s.put(gallery));
      kept = true;
    } catch {
      /* no room: it stays until the window closes */
    }
  }
  return { gallery, warnings: r.warnings, kept };
}

export async function removeGallery(id: string): Promise<void> {
  list = list.filter((g) => g.id !== id);
  tell();
  if (!stored) return;
  try {
    await run('readwrite', (s) => void s.delete(id));
  } catch {
    /* it will come back next time */
  }
}

/** For tests: forgets everything. */
export function forgetGalleries(): void {
  list = [];
  loading = null;
}
