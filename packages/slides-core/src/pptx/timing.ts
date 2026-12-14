import { behavioursOf, effectDuration } from '../animfx';
import type { AnimEffect, MediaEl, SlideElement, Timing } from '../types';

/*
 * Reading `p:timing`. Each effect keeps its own behaviour XML as PowerPoint wrote it, so that editing one animation does not turn the
 * others into something simpler. The tree is walked as text: the pieces have to be written back exactly.
 */

/** The elements named `tag` inside `xml` (outermost first, in document order), matching nested ones. */
export function elements(xml: string, tag: string): { open: string; inner: string; all: string; start: number }[] {
  const out: { open: string; inner: string; all: string; start: number }[] = [];
  const re = new RegExp(`<(/?)${tag}(?=[\\s/>])([^>]*?)(/?)>`, 'g');
  let depth = 0;
  let start = 0;
  let open = '';
  let innerStart = 0;
  for (let m = re.exec(xml); m; m = re.exec(xml)) {
    if (m[1]) {
      if (--depth === 0) out.push({ open, inner: xml.slice(innerStart, m.index), all: xml.slice(start, re.lastIndex), start });
    } else if (m[3]) {
      if (depth === 0) out.push({ open: m[0], inner: '', all: m[0], start: m.index });
    } else if (depth++ === 0) {
      start = m.index;
      open = m[0];
      innerStart = re.lastIndex;
    }
  }
  return out;
}

const attr = (tag: string, name: string): string | undefined => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];

const TRIGGER: Record<string, AnimEffect['trigger']> = { clickEffect: 'onClick', withEffect: 'withPrev', afterEffect: 'afterPrev' };

/** Attributes of an effect's time node that the model writes itself. */
const OWN = new Set(['id', 'presetID', 'presetClass', 'presetSubtype', 'nodeType', 'grpId']);

/** Every effect time node (a `cTn` with `presetClass`) under `xml`, however deep. */
function effectNodes(xml: string): { open: string; inner: string }[] {
  const out: { open: string; inner: string }[] = [];
  for (const node of elements(xml, 'p:cTn')) {
    if (attr(node.open, 'presetClass') !== undefined) out.push(node);
    else out.push(...effectNodes(node.inner));
  }
  return out;
}

function readEffect(node: { open: string; inner: string }, index: number): AnimEffect | undefined {
  const child = elements(node.inner, 'p:childTnLst')[0];
  const body = child?.inner ?? '';
  const target = /<p:spTgt\b[^>]*?\bspid="(\d+)"/.exec(body)?.[1];
  if (!target) return undefined;
  const cls = attr(node.open, 'presetClass') as AnimEffect['cls'];
  const e: AnimEffect = {
    id: `anr${index}`,
    target,
    cls,
    preset: Number(attr(node.open, 'presetID') ?? 0),
    trigger: TRIGGER[attr(node.open, 'nodeType') ?? 'clickEffect'] ?? 'onClick',
    xml: body.replace(new RegExp(`(<p:spTgt\\b[^>]*?\\bspid=")${target}(")`, 'g'), '$1§$2'),
  };
  const subtype = attr(node.open, 'presetSubtype');
  if (subtype !== undefined) e.subtype = Number(subtype);
  const own = [...node.open.matchAll(/\s([\w:]+)="([^"]*)"/g)].filter((m) => !OWN.has(m[1]!)).map((m) => `${m[1]}="${m[2]}"`);
  if (own.length) e.attrs = own.join(' ');
  const para = /<p:pRg\b[^>]*?\bst="(\d+)"[^>]*?\bend="(\d+)"/.exec(body);
  if (para) e.para = [Number(para[1]), Number(para[2])];
  const before = child ? node.inner.slice(0, child.start) : node.inner;
  const delay = attr(/<p:cond\b[^>]*>/.exec(before)?.[0] ?? '', 'delay');
  if (delay !== undefined && delay !== 'indefinite') e.delay = Number(delay);
  const iterate = elements(node.inner, 'p:iterate')[0];
  if (iterate) e.iterate = iterate.all;
  e.dur = effectDuration(behavioursOf(body));
  return e;
}

export function readTiming(raw: string): Timing {
  const effects: AnimEffect[] = [];
  for (const seq of elements(raw, 'p:seq')) {
    const interactive = /nodeType="interactiveSeq"/.test(seq.inner);
    // the shape that starts an interactive sequence is named by its own start condition
    const trigger = interactive ? /<p:cond\b[^>]*evt="onClick"[^>]*>\s*<p:tgtEl>\s*<p:spTgt\b[^>]*?\bspid="(\d+)"/.exec(seq.inner)?.[1] : undefined;
    for (const node of effectNodes(seq.inner)) {
      const e = readEffect(node, effects.length);
      if (e) effects.push(trigger ? { ...e, triggerShape: trigger } : e);
    }
  }
  return { effects, rawXml: raw };
}

/**
 * How each sound and video plays, which the file keeps in the time tree: volume, silence, repetition, hiding and full screen in its
 * media node, and «starts by itself» as a play command that opens the main sequence without waiting for a click.
 */
export function readMediaSettings(shapes: SlideElement[], raw: string): void {
  const media = new Map<string, MediaEl>();
  const visit = (els: SlideElement[]) => {
    for (const e of els) {
      if (e.kind === 'media' && e.srcId !== undefined) media.set(String(e.srcId), e);
      else if (e.kind === 'group') visit(e.children);
    }
  };
  visit(shapes);
  if (!media.size) return;
  const target = (xml: string) => media.get(/<p:spTgt\b[^>]*?\bspid="(\d+)"/.exec(xml)?.[1] ?? '');
  for (const tag of ['p:audio', 'p:video']) {
    for (const node of elements(raw, tag)) {
      const m = target(node.inner);
      const own = elements(node.inner, 'p:cMediaNode')[0];
      if (!m || !own) continue;
      const vol = attr(own.open, 'vol');
      m.volume = vol === undefined ? 0.5 : Number(vol) / 100000;
      if (attr(own.open, 'mute') === '1') m.mute = true;
      if (attr(own.open, 'showWhenStopped') === '0') m.hideWhenStopped = true;
      if (/repeatCount="indefinite"/.test(own.inner)) m.loop = true;
      if (attr(node.open, 'fullScrn') === '1') m.fullscreen = true;
    }
  }
  const main = elements(raw, 'p:seq').find((s) => /nodeType="mainSeq"/.test(s.inner));
  const first = main && effectNodes(main.inner)[0];
  if (first && attr(first.open, 'presetClass') === 'mediacall' && attr(first.open, 'nodeType') !== 'clickEffect' && /cmd="playFrom/.test(first.inner)) {
    const m = target(first.inner);
    if (m) m.autoplay = true;
  }
}
