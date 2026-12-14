import { esc } from '@suitenova/writer-core';
import { CATALOG, PRESETS, type CatalogEntry, type PresetInfo } from './animcatalog';
import { behavioursOf, effectDuration, parsePath, pathString, scaleDurations, type Behaviour, type PathSegment } from './animfx';
import type { AnimEffect, Slide, SlideElement, Timing, MediaEl } from './types';

/*
 * Animations. The model keeps a flat list of effects (what happens to which object, how it starts, how long it takes), each one with
 * the behaviour XML PowerPoint uses for it (from the file, or from the catalogue of its effects). The time tree of PresentationML
 * (`p:timing`) is generated from that list with the node structure PowerPoint writes.
 */

export { CATALOG, PRESETS, type PresetInfo };
export * from './animfx';

/** A motion path drawn by the user: PowerPoint's preset 0 of the path class. */
export const CUSTOM_PATH: PresetInfo = { cls: 'path', id: 0, label: 'Trayectoria personalizada', subtype: 0 };
const CUSTOM_PATH_ENTRY: CatalogEntry = [
  'accel="50000" decel="50000" fill="hold"',
  '<p:animMotion origin="layout" path="M 0 0 L 0.25 0 E" pathEditMode="relative"><p:cBhvr><p:cTn dur="2000" fill="hold"/><p:tgtEl><p:spTgt spid="§"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>',
];

export const presetInfo = (cls: string, id: number): PresetInfo | undefined => (cls === 'path' && id === 0 ? CUSTOM_PATH : PRESETS.find((p) => p.cls === cls && p.id === id));

export function catalogEntry(cls: string, preset: number, subtype?: number): CatalogEntry | undefined {
  if (cls === 'path' && preset === 0) return CUSTOM_PATH_ENTRY;
  const info = presetInfo(cls, preset);
  if (!info) return undefined;
  return CATALOG[`${cls}:${preset}:${subtype ?? info.subtype}`] ?? CATALOG[`${cls}:${preset}:${info.subtype}`] ?? CATALOG[`${cls}:${preset}:0`];
}

/** The behaviour XML of an effect (`§` stands for the target shape), its time-node attributes and its text iteration. */
export function effectXml(e: AnimEffect): { xml: string; attrs: string; iterate: string } {
  const entry = catalogEntry(e.cls, e.preset, e.subtype) ?? catalogEntry('entr', 10)!;
  return { xml: e.xml ?? entry[1], attrs: e.attrs ?? entry[0], iterate: e.iterate ?? entry[2] ?? '' };
}

const parsed = new Map<string, Behaviour[]>();
/** The behaviours of an effect, parsed once per distinct XML. */
export function behavioursFor(e: AnimEffect): Behaviour[] {
  const { xml } = effectXml(e);
  let list = parsed.get(xml);
  if (!list) {
    if (parsed.size > 2000) parsed.clear();
    parsed.set(xml, (list = behavioursOf(xml)));
  }
  return list;
}

const newId = () => `an${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** What an effect of the catalogue is, to add it or to change an effect into it. */
export function presetPatch(preset: PresetInfo, subtype = preset.subtype): Pick<AnimEffect, 'cls' | 'preset' | 'subtype' | 'xml' | 'attrs' | 'iterate' | 'dur'> {
  const [attrs, xml, iterate] = catalogEntry(preset.cls, preset.id, subtype)!;
  return { cls: preset.cls, preset: preset.id, subtype, xml, attrs, iterate, dur: effectDuration(behavioursOf(xml)) };
}

export function newEffect(target: string, preset: PresetInfo, over: Partial<AnimEffect> = {}): AnimEffect {
  return { id: newId(), target, trigger: 'onClick', ...presetPatch(preset, over.subtype), ...over };
}

export const customPathEffect = (target: string, segments: PathSegment[]): AnimEffect => withMotionPath(newEffect(target, CUSTOM_PATH), segments);

/** Effects whose text comes in by words or letters carry this; an empty string takes it away. */
export const iterateXml = (unit: 'wd' | 'lt' | 'all'): string => (unit === 'all' ? '' : `<p:iterate type="${unit}"><p:tmPct val="10000"/></p:iterate>`);

/** A copy of an effect with a new identity, for another object. */
export const copyEffect = (e: AnimEffect, target: string): AnimEffect => ({ ...e, id: newId(), target });

/** The effect lasting `ms` (every behaviour in proportion). */
export function withDuration(e: AnimEffect, ms: number): AnimEffect {
  const { xml } = effectXml(e);
  const now = effectDuration(behavioursOf(xml));
  if (now <= 1) return e;
  const next = scaleDurations(xml, Math.max(10, ms) / now);
  return { ...e, xml: next, dur: effectDuration(behavioursOf(next)) };
}

export const attrOfEffect = (e: AnimEffect, name: string): string | undefined => new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(effectXml(e).attrs)?.[1];

/** The effect with one attribute of its time node set, or removed (repeatCount, autoRev, accel, decel, fill). */
export function withAttr(e: AnimEffect, name: string, value: string | undefined): AnimEffect {
  const rest = effectXml(e).attrs.replace(new RegExp(`(^|\\s)${name}="[^"]*"`), '').trim();
  return { ...e, attrs: value === undefined ? rest : `${rest} ${name}="${value}"`.trim() };
}

/** Times the effect plays; `Infinity` is until the slide ends. */
export function repeatOf(e: AnimEffect): number {
  const v = attrOfEffect(e, 'repeatCount');
  return v === undefined ? 1 : v === 'indefinite' ? Infinity : Number(v) / 1000;
}

/** How long the effect keeps the sequence busy, with its repeats. */
export function totalDuration(e: AnimEffect): number {
  const reps = repeatOf(e);
  return (e.dur ?? 500) * (Number.isFinite(reps) ? reps : 1) * (attrOfEffect(e, 'autoRev') === '1' ? 2 : 1);
}

/** The motion path of a path effect, as segments. */
export function motionPath(e: AnimEffect): PathSegment[] | undefined {
  const m = /<p:animMotion\b[^>]*?\spath="([^"]*)"/.exec(effectXml(e).xml);
  return m ? parsePath(m[1]!) : undefined;
}

export function withMotionPath(e: AnimEffect, segments: PathSegment[]): AnimEffect {
  const xml = effectXml(e).xml.replace(/<p:animMotion\b[^>]*>/, (tag) => tag.replace(/\spath="[^"]*"/, ` path="${pathString(segments)}"`).replace(/\sptsTypes="[^"]*"/, ''));
  return { ...e, xml };
}

export function withTiming(slide: Slide, effects: AnimEffect[]): Slide {
  // editing the animations discards the original time tree: it is written again from the effects
  return { ...slide, timing: { effects, rawXml: undefined } };
}

/** The numeric shape ids the writer will assign (same rule as the package writer: keep srcId, else take the next free). */
export function shapeIdMap(slide: Slide): Map<string, number> {
  const used = new Set<number>();
  const map = new Map<string, number>();
  let next = 2;
  const visit = (els: SlideElement[]) => {
    for (const e of els) {
      let id = e.srcId;
      if (id === undefined || used.has(id) || id < 2) id = next;
      used.add(id);
      next = Math.max(next, id + 1);
      map.set(e.id, id);
      if (e.kind === 'group') visit(e.children);
    }
  };
  visit(slide.shapes);
  return map;
}

const NS_P = 'xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';

let ctn = 0;
const cond = (delay: number | string) => `<p:cond delay="${delay}"/>`;

/** The groups of one sequence: one per click, each with the sub-groups that start one after another. */
function clickTree(effects: AnimEffect[]): { delay: number; items: AnimEffect[] }[][] {
  const groups: { delay: number; items: AnimEffect[] }[][] = [];
  let groupEnd = 0;
  for (const e of effects) {
    const end = (e.delay ?? 0) + totalDuration(e);
    if (e.trigger === 'onClick' || !groups.length) {
      groups.push([{ delay: 0, items: [e] }]);
      groupEnd = end;
      continue;
    }
    const g = groups[groups.length - 1]!;
    if (e.trigger === 'afterPrev') {
      g.push({ delay: Math.round(groupEnd), items: [e] });
      groupEnd += end;
    } else {
      const sub = g[g.length - 1]!;
      sub.items.push(e);
      groupEnd = Math.max(groupEnd, sub.delay + end);
    }
  }
  return groups;
}

interface Build {
  spid: number;
  grpId: number;
  byParagraph: boolean;
}

/** Which build group of its shape each effect belongs to (`p:bldLst`). */
function buildGroups(effects: AnimEffect[], ids: Map<string, number>): { builds: Build[]; grpOf: Map<string, number> } {
  const builds: Build[] = [];
  const grpOf = new Map<string, number>();
  const open = new Map<string, Build>();
  const count = new Map<number, number>();
  for (const e of effects) {
    const spid = ids.get(e.target);
    if (spid === undefined) continue;
    // the paragraphs of one shape that appear with the same effect are one build, and so is the box that comes in just before them
    const key = `${spid}:${e.cls}:${e.preset}`;
    let b = e.para ? open.get(key) : undefined;
    if (b) b.byParagraph = true;
    else {
      b = { spid, grpId: count.get(spid) ?? 0, byParagraph: !!e.para };
      count.set(spid, b.grpId + 1);
      builds.push(b);
      open.set(key, b);
    }
    grpOf.set(e.id, b.grpId);
  }
  return { builds, grpOf };
}

function effectNode(e: AnimEffect, spid: number, grpId: number): string {
  const { xml, attrs, iterate } = effectXml(e);
  const node = e.trigger === 'onClick' ? 'clickEffect' : e.trigger === 'withPrev' ? 'withEffect' : 'afterEffect';
  const tx = e.para ? `<p:txEl><p:pRg st="${e.para[0]}" end="${e.para[1]}"/></p:txEl>` : '';
  const id = ++ctn;
  const body = xml
    .replace(/<p:spTgt spid="§"\s*\/>/g, tx ? `<p:spTgt spid="§">${tx}</p:spTgt>` : '<p:spTgt spid="§"/>')
    .replace(/§/g, String(spid))
    .replace(/<p:cTn(?: id="\d+")?(?=[\s/>])/g, () => `<p:cTn id="${++ctn}"`);
  const own = `presetID="${e.preset}" presetClass="${e.cls}" presetSubtype="${e.subtype ?? 0}"${attrs ? ` ${attrs}` : ''} grpId="${grpId}" nodeType="${node}"`;
  return `<p:par><p:cTn id="${id}" ${own}><p:stCondLst>${cond(e.delay ?? 0)}</p:stCondLst>${iterate}<p:childTnLst>${body}</p:childTnLst></p:cTn></p:par>`;
}

const mediaOf = (els: SlideElement[]): MediaEl[] => els.flatMap((e) => (e.kind === 'media' ? [e] : e.kind === 'group' ? mediaOf(e.children) : []));

/** True if the file has to say something about how this sound or video plays. */
const hasSettings = (m: MediaEl) => !!(m.autoplay || m.loop || m.mute || m.hideWhenStopped || m.fullscreen || m.volume !== undefined);

/** «Starts by itself»: the command that plays it when the slide appears. */
const playCommand = (m: MediaEl): AnimEffect => ({
  id: `play-${m.id}`,
  target: m.id,
  cls: 'mediacall',
  preset: 1,
  subtype: 0,
  trigger: 'afterPrev',
  dur: 1,
  xml: '<p:cmd type="call" cmd="playFrom(0.0)"><p:cBhvr><p:cTn dur="1" fill="hold"/><p:tgtEl><p:spTgt spid="§"/></p:tgtEl></p:cBhvr></p:cmd>',
});

function mediaNodes(media: MediaEl[], ids: Map<string, number>): string {
  return media
    .map((m) => {
      const tag = m.media === 'video' ? 'p:video' : 'p:audio';
      const own = `vol="${Math.round((m.volume ?? 0.8) * 100000)}"${m.mute ? ' mute="1"' : ''}${m.hideWhenStopped ? ' showWhenStopped="0"' : ''}`;
      return `<${tag}${m.media === 'video' && m.fullscreen ? ' fullScrn="1"' : ''}><p:cMediaNode ${own}><p:cTn id="${++ctn}"${m.loop ? ' repeatCount="indefinite"' : ''} fill="hold" display="0"><p:stCondLst>${cond('indefinite')}</p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${ids.get(m.id)}"/></p:tgtEl></p:cMediaNode></${tag}>`;
    })
    .join('');
}

/** The `p:timing` element for a list of effects of one slide. */
export function timingXml(slide: Slide, effects: AnimEffect[]): string {
  const ids = shapeIdMap(slide);
  const media = mediaOf(slide.shapes).filter((m) => ids.has(m.id) && !m.linkUrl);
  const starts = media.filter((m) => m.autoplay && !effects.some((e) => e.cls === 'mediacall' && e.target === m.id)).map(playCommand);
  const live = [...starts, ...effects.filter((e) => ids.has(e.target))];
  if (!live.length && !media.some(hasSettings)) return '';
  const { builds, grpOf } = buildGroups(live, ids);
  // id 1 is the root, 2 the main sequence
  ctn = 2;
  const mainId = 2;
  const sequence = (list: AnimEffect[], interactive: boolean): string =>
    clickTree(list)
      .map((g, i) => {
        // a sequence that does not wait for a click starts when the slide does
        const auto = g[0]!.items[0]!.trigger !== 'onClick';
        const start = interactive ? (i === 0 ? cond(0) : cond('indefinite')) : i === 0 && auto ? `${cond('indefinite')}<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>` : cond('indefinite');
        const id = ++ctn;
        const subs = g.map((sub) => {
          const subId = ++ctn;
          const items = sub.items.map((e) => effectNode(e, ids.get(e.target)!, grpOf.get(e.id)!)).join('');
          return `<p:par><p:cTn id="${subId}" fill="hold"><p:stCondLst>${cond(sub.delay)}</p:stCondLst><p:childTnLst>${items}</p:childTnLst></p:cTn></p:par>`;
        });
        return `<p:par><p:cTn id="${id}" fill="hold"><p:stCondLst>${start}</p:stCondLst><p:childTnLst>${subs.join('')}</p:childTnLst></p:cTn></p:par>`;
      })
      .join('');

  const main = live.filter((e) => !e.triggerShape || !ids.has(e.triggerShape));
  const nav = '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>';
  let seqs = `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${mainId}" dur="indefinite" nodeType="mainSeq">${main.length ? `<p:childTnLst>${sequence(main, false)}</p:childTnLst>` : ''}</p:cTn>${nav}</p:seq>`;

  seqs += mediaNodes(media, ids);

  // one interactive sequence per shape that starts animations when it is clicked
  const triggers = [...new Set(live.filter((e) => e.triggerShape && ids.has(e.triggerShape)).map((e) => e.triggerShape!))];
  for (const t of triggers) {
    const spid = ids.get(t)!;
    const click = `<p:cond evt="onClick" delay="0"><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cond>`;
    const id = ++ctn;
    const body = sequence(live.filter((e) => e.triggerShape === t), true);
    seqs += `<p:seq concurrent="1" nextAc="seek"><p:cTn id="${id}" restart="whenNotActive" fill="hold" evtFilter="cancelBubble" nodeType="interactiveSeq"><p:stCondLst>${click}</p:stCondLst><p:endSync evt="end" delay="0"><p:rtn val="all"/></p:endSync><p:childTnLst>${body}</p:childTnLst></p:cTn><p:nextCondLst>${click}</p:nextCondLst></p:seq>`;
  }

  // only shapes with their own text body take a build entry
  const shapeIds = new Set<number>();
  const visit = (els: SlideElement[]) => {
    for (const el of els) {
      if (el.kind === 'shape') shapeIds.add(ids.get(el.id)!);
      if (el.kind === 'group') visit(el.children);
    }
  };
  visit(slide.shapes);
  const bld = builds.filter((b) => shapeIds.has(b.spid)).map((b) => `<p:bldP spid="${b.spid}" grpId="${b.grpId}"${b.byParagraph ? ' build="p"' : ''} animBg="1"/>`).join('');

  return `<p:timing ${NS_P}><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>${seqs}</p:childTnLst></p:cTn></p:par></p:tnLst>${bld ? `<p:bldLst>${bld}</p:bldLst>` : ''}</p:timing>`;
}

export function timingFor(slide: Slide): string {
  const t: Timing | undefined = slide.timing;
  const media = mediaOf(slide.shapes).filter((m) => !m.linkUrl);
  if (!t) return media.some(hasSettings) ? timingXml(slide, []) : '';
  if (t.rawXml === undefined) return timingXml(slide, t.effects);
  // a sound added since the file was read is not in its time tree: that one is written again
  const ids = shapeIdMap(slide);
  return media.every((m) => !m.autoplay || t.rawXml!.includes(`spid="${ids.get(m.id)}"`)) ? t.rawXml : timingXml(slide, t.effects);
}

export { esc };
