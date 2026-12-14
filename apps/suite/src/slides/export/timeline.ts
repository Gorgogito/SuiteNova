import type { Deck, MediaEl, Slide, SlideElement } from '@suitenova/slides-core';
import { clickGroups, slideOrder, timeline } from '../present/engine';
import { transitionMs } from '../present/transitions';

/*
 * What happens at each moment of a video of the presentation: how long each slide lasts, when each click of its animations is made
 * on its own, and which sounds play from when to when.
 */

export interface VideoOptions {
  /** how long a slide without its own time lasts */
  seconds: number;
  /** use the times recorded or rehearsed */
  useTimings: boolean;
}

export interface Sound {
  asset: string;
  /** when it starts and when it is cut, ms from the start of the video */
  start: number;
  stop: number;
  /** what is skipped at the beginning of the file, and where it ends, ms */
  from: number;
  to?: number;
  loop: boolean;
  volume: number;
}

export interface VideoSlide {
  /** index in the deck */
  index: number;
  /** when the slide starts (its transition included), ms */
  start: number;
  transition: number;
  duration: number;
  /** when each click group starts, ms from the start of the slide; group 0 has what starts by itself */
  groups: number[];
}

export interface VideoPlan {
  slides: VideoSlide[];
  sounds: Sound[];
  duration: number;
}

/** A pause before a click that nobody makes. */
const PAUSE = 1000;

const media = (shapes: SlideElement[]): MediaEl[] => shapes.flatMap((e) => (e.kind === 'media' ? [e] : e.kind === 'group' ? media(e.children) : []));

/** `lengthOf` gives the length of a sound or video file in ms (0 if it has no sound). */
export function planVideo(deck: Deck, o: VideoOptions, lengthOf: (asset: string) => number): VideoPlan {
  const slides: VideoSlide[] = [];
  const sounds: Sound[] = [];
  let at = 0;
  let playing: Sound | undefined;
  slideOrder(deck).forEach((index, pos) => {
    const s: Slide = deck.slides[index]!;
    const tr = s.transition;
    // the first slide appears as it is
    const transition = pos > 0 && tr && tr.type !== 'none' ? transitionMs(tr) : 0;
    const timed = o.useTimings ? tr?.advTm : undefined;
    const groups: number[] = [];
    let end = transition;
    clickGroups(s).forEach((group, i) => {
      const recorded = i > 0 && o.useTimings ? s.clickTimes?.[i - 1] : undefined;
      const start = i === 0 ? transition : recorded !== undefined ? Math.max(end, transition + recorded) : end + PAUSE;
      groups.push(start);
      const length = timeline(group).reduce((n, x) => Math.max(n, x.start + x.dur), 0);
      end = Math.max(end, start + length);
    });

    // media that starts by itself or with an animation
    const own: Sound[] = [];
    for (const m of media(s.shapes)) {
      if (m.linkUrl) continue;
      const calls = clickGroups(s).flatMap((group, i) => timeline(group).filter((x) => x.e.cls === 'mediacall' && x.e.target === m.id).map((x) => groups[i]! + x.start));
      const start = calls[0] ?? (m.autoplay ? transition : undefined);
      if (start === undefined) continue;
      const file = lengthOf(m.src);
      const to = m.trimEnd !== undefined && file ? Math.max(0, file - m.trimEnd) : undefined;
      const from = m.trimStart ?? 0;
      own.push({ asset: m.src, start: at + start, stop: 0, from, to, loop: !!m.loop, volume: m.mute ? 0 : (m.volume ?? 1) });
      // a slide without a time of its own waits for what it plays
      if (timed === undefined && !m.loop) end = Math.max(end, start + Math.max(0, (to ?? file) - from));
    }

    let duration: number;
    if (timed !== undefined) duration = Math.max(transition + timed, end);
    else duration = Math.max(transition + o.seconds * 1000, end > transition ? end + PAUSE : 0);

    for (const snd of own) sounds.push({ ...snd, stop: at + duration });
    if (tr?.sound) {
      if (playing) playing.stop = at;
      playing = undefined;
      if ('src' in tr.sound) {
        playing = { asset: tr.sound.src, start: at, stop: 0, from: 0, loop: !!tr.sound.loop, volume: 1 };
        sounds.push(playing);
      }
    }
    slides.push({ index, start: at, transition, duration, groups });
    at += duration;
  });
  // a sound of a transition goes on until another one or the end
  if (playing) playing.stop = at;
  for (const snd of sounds) if (!snd.stop) snd.stop = at;
  return { slides, sounds, duration: at };
}
