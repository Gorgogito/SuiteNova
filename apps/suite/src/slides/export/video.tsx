import { t } from '@suitenova/core-ui';
import type { Deck, Slide } from '@suitenova/slides-core';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { clickGroups, timeline } from '../present/engine';
import { playEffect } from '../present/fx';
import { colorsOf, LayerSlide } from '../present/Present';
import { playTransition } from '../present/transitions';
import type { AssetUrls } from '../render/assets';
import { writeMp4, type Mp4Sample } from './mp4';
import { domToImage, whenDrawn } from './raster';
import { planVideo, type Sound, type VideoOptions, type VideoPlan } from './timeline';

/*
 * The presentation as an MP4: the show is staged out of sight and stopped at every frame, so that animations and transitions are
 * the same ones seen when presenting and the video does not depend on how fast the computer is.
 */

const FPS = 30;
const RATE = 48000;
const VIDEO_SCALE = 90000;

export interface VideoRequest extends VideoOptions {
  width: number;
  signal?: AbortSignal;
  progress?: (done: number, total: number, what: 'audio' | 'video') => void;
}

export const canMakeVideo = (): boolean => typeof VideoEncoder === 'function' && typeof AudioEncoder === 'function';

const tick = () => new Promise<void>((ok) => setTimeout(ok, 0));
const aborted = (signal?: AbortSignal) => {
  if (signal?.aborted) throw new DOMException('aborted', 'AbortError');
};

// ------------------------------------------------------------------------------------------------ sound

/** The sound of every audio and video file of the deck that the engine can read. */
async function decodeSounds(deck: Deck): Promise<Map<string, AudioBuffer>> {
  const ids = new Set<string>();
  const walk = (slide: Slide) => {
    if (slide.transition?.sound && 'src' in slide.transition.sound) ids.add(slide.transition.sound.src);
    const visit = (els: Slide['shapes']) => {
      for (const e of els) {
        if (e.kind === 'media') ids.add(e.src);
        else if (e.kind === 'group') visit(e.children);
      }
    };
    visit(slide.shapes);
  };
  deck.slides.forEach(walk);
  const out = new Map<string, AudioBuffer>();
  const ctx = new OfflineAudioContext(2, 1, RATE);
  for (const id of ids) {
    const a = deck.assets[id];
    if (!a) continue;
    try {
      out.set(id, await ctx.decodeAudioData(a.data.slice().buffer));
    } catch {
      // a video without sound, or a format the engine cannot read
    }
  }
  return out;
}

async function mix(sounds: Sound[], buffers: Map<string, AudioBuffer>, duration: number): Promise<AudioBuffer | undefined> {
  const audible = sounds.filter((s) => buffers.has(s.asset) && s.volume > 0 && s.stop > s.start);
  if (!audible.length) return undefined;
  const ctx = new OfflineAudioContext(2, Math.ceil((duration / 1000) * RATE), RATE);
  for (const s of audible) {
    const source = ctx.createBufferSource();
    const buffer = buffers.get(s.asset)!;
    source.buffer = buffer;
    const from = s.from / 1000;
    const to = s.to !== undefined ? s.to / 1000 : buffer.duration;
    if (s.loop) {
      source.loop = true;
      source.loopStart = from;
      source.loopEnd = to;
    }
    const gain = ctx.createGain();
    gain.gain.value = s.volume;
    source.connect(gain).connect(ctx.destination);
    source.start(s.start / 1000, from);
    source.stop(Math.min(s.stop, s.loop ? s.stop : s.start + (to - from) * 1000) / 1000);
  }
  return ctx.startRendering();
}

async function encodeAudio(mixed: AudioBuffer): Promise<{ config: Uint8Array; samples: Mp4Sample[] }> {
  const samples: Mp4Sample[] = [];
  // AAC-LC, 48 kHz, stereo, in case the encoder does not say
  let config: Uint8Array = new Uint8Array([0x11, 0x90]);
  let failed: Error | undefined;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig?.description;
      if (d) config = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const duration = 1024;
      samples.push({ data, time: samples.length * duration, duration, key: true });
    },
    error: (e) => (failed = e),
  });
  encoder.configure({ codec: 'mp4a.40.2', sampleRate: RATE, numberOfChannels: 2, bitrate: 128000 });
  const left = mixed.getChannelData(0);
  const right = mixed.getChannelData(1);
  const step = 1024 * 16;
  for (let at = 0; at < mixed.length; at += step) {
    const n = Math.min(step, mixed.length - at);
    const planar = new Float32Array(n * 2);
    planar.set(left.subarray(at, at + n), 0);
    planar.set(right.subarray(at, at + n), n);
    const data = new AudioData({ format: 'f32-planar', sampleRate: RATE, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((at / RATE) * 1e6), data: planar });
    encoder.encode(data);
    data.close();
  }
  await encoder.flush();
  encoder.close();
  if (failed) throw failed;
  return { config, samples };
}

// ------------------------------------------------------------------------------------------------ pictures

/** Draws the videos of the stage at a moment of their own. */
class Videos {
  private readers = new Map<string, HTMLVideoElement>();
  private canvas = document.createElement('canvas');

  async frame(url: string, seconds: number, loop: boolean): Promise<string | undefined> {
    let v = this.readers.get(url);
    if (!v) {
      v = document.createElement('video');
      v.muted = true;
      v.preload = 'auto';
      v.src = url;
      this.readers.set(url, v);
      await new Promise<void>((ok) => {
        v!.onloadeddata = () => ok();
        v!.onerror = () => ok();
      });
    }
    if (!v.videoWidth) return undefined;
    const length = v.duration || 0;
    const target = length ? (loop ? seconds % length : Math.min(seconds, Math.max(0, length - 0.05))) : 0;
    if (Math.abs(v.currentTime - target) > 0.001) {
      await new Promise<void>((ok) => {
        v!.onseeked = () => ok();
        v!.currentTime = target;
      });
    }
    this.canvas.width = v.videoWidth;
    this.canvas.height = v.videoHeight;
    this.canvas.getContext('2d')!.drawImage(v, 0, 0);
    return this.canvas.toDataURL('image/jpeg', 0.9);
  }
}

interface Running {
  animation: Animation;
  /** the moment of the slide at which its time starts */
  from: number;
}

/**
 * Draws the video. `emit` is called once per frame with the canvas of that moment (the same one while nothing changes).
 */
async function renderFrames(deck: Deck, urls: AssetUrls, plan: VideoPlan, width: number, emit: (canvas: HTMLCanvasElement, frame: number) => Promise<void>, signal?: AbortSignal): Promise<void> {
  const { w, h } = deck.size;
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-99999px;top:0;width:${w}px;height:${h}px;`;
  const stage = document.createElement('div');
  stage.style.cssText = `position:relative;width:${w}px;height:${h}px;overflow:hidden;background:#000;`;
  host.append(stage);
  document.body.append(host);
  const root = createRoot(stage);
  const videos = new Videos();
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width / 2) * 2;
  canvas.height = Math.round((width * h) / w / 2) * 2;
  const g = canvas.getContext('2d')!;
  const running = new Set<Running>();
  const total = Math.max(1, Math.round((plan.duration / 1000) * FPS));
  let layers: { key: number; index: number }[] = [];
  let frame = 0;
  let dirty = true;

  const mount = () =>
    flushSync(() =>
      root.render(
        <>
          {layers.map((l) => (
            <div key={l.key} className="sl-layer" data-vlayer={l.key} style={{ position: 'absolute', inset: 0 }}>
              <LayerSlide deck={deck} slide={deck.slides[l.index]!} index={l.index} urls={urls} build={-1} prompts={false} onLink={() => undefined} silent scope={`[data-vlayer="${l.key}"]`} />
            </div>
          ))}
        </>,
      ),
    );

  /** Takes over the animations the players have just made: they only move when told. */
  const adopt = (from: number) => {
    const known = new Set([...running].map((r) => r.animation));
    for (const animation of stage.getAnimations({ subtree: true })) {
      if (known.has(animation)) continue;
      animation.pause();
      running.add({ animation, from });
    }
  };

  /** Ends the animations that are over at `time`, so that what they leave behind stays. */
  const settle = async (time: number) => {
    let ended = false;
    for (const r of running) {
      const end = Number(r.animation.effect?.getComputedTiming().endTime ?? 0);
      if (!Number.isFinite(end) || time - r.from < end) continue;
      r.animation.finish();
      running.delete(r);
      ended = true;
    }
    if (ended) {
      await tick();
      dirty = true;
    }
  };

  try {
    let key = 0;
    for (const s of plan.slides) {
      aborted(signal);
      const slide = deck.slides[s.index]!;
      const previous = layers[layers.length - 1];
      layers = [...(previous && s.transition ? [previous] : []), { key: ++key, index: s.index }];
      running.clear();
      mount();
      await whenDrawn(stage);
      dirty = true;
      const nodes = stage.querySelectorAll<HTMLElement>(':scope > .sl-layer');
      const current = nodes[nodes.length - 1]!;
      let over: Promise<void> | undefined;
      if (nodes.length > 1) {
        over = playTransition(nodes[0]!, current, slide.transition, { before: deck.slides[previous!.index]!, after: slide });
        adopt(0);
      }
      const groups = clickGroups(slide);
      const colors = colorsOf(deck, slide);
      let next = 0;
      const videoEls = () => [...current.querySelectorAll('video')];
      const hasVideo = videoEls().length > 0;
      const last = Math.round(((s.start + s.duration) / 1000) * FPS);
      for (; frame < last; frame++) {
        const time = (frame * 1000) / FPS - s.start;
        await settle(time);
        // the transition is over: the old slide goes away
        if (over && time >= s.transition) {
          await over;
          over = undefined;
          layers = layers.slice(-1);
          mount();
          dirty = true;
        }
        while (!over && next < s.groups.length && s.groups[next]! <= time) {
          for (const x of timeline(groups[next] ?? [])) if (x.e.cls !== 'mediacall') void playEffect(current, x.e, x.start, x.dur, colors);
          adopt(s.groups[next]!);
          next++;
          dirty = true;
        }
        for (const r of running) r.animation.currentTime = Math.max(0, time - r.from);
        if (dirty || running.size || hasVideo) {
          const pictures = new Map<HTMLVideoElement, string>();
          for (const v of stage.querySelectorAll('video')) {
            const picture = await videos.frame(v.src, Math.max(0, time - s.transition) / 1000, v.loop);
            if (picture) pictures.set(v, picture);
          }
          const image = await domToImage(stage, w, h, pictures);
          g.fillStyle = '#000';
          g.fillRect(0, 0, canvas.width, canvas.height);
          g.drawImage(image, 0, 0, canvas.width, canvas.height);
          dirty = false;
        }
        await emit(canvas, frame);
        if (frame >= total) break;
      }
      if (over) {
        for (const r of running) r.animation.finish();
        await over;
        layers = layers.slice(-1);
        mount();
      }
    }
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function makeVideo(deck: Deck, urls: AssetUrls, o: VideoRequest): Promise<Uint8Array> {
  if (!canMakeVideo()) throw new Error(t('Este equipo no puede crear vídeo.'));
  o.progress?.(0, 1, 'audio');
  const buffers = await decodeSounds(deck);
  const plan = planVideo(deck, o, (id) => (buffers.get(id)?.duration ?? 0) * 1000);
  if (!plan.slides.length) throw new Error(t('No hay diapositivas visibles.'));
  const mixed = await mix(plan.sounds, buffers, plan.duration);
  const audio = mixed ? { sampleRate: RATE, channels: 2, ...(await encodeAudio(mixed)) } : undefined;
  aborted(o.signal);

  const width = Math.round(o.width / 2) * 2;
  const height = Math.round((o.width * deck.size.h) / deck.size.w / 2) * 2;
  const samples: Mp4Sample[] = [];
  let config: Uint8Array | undefined;
  let failed: Error | undefined;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig?.description;
      if (d) config = new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, time: Math.round((chunk.timestamp * FPS) / 1e6) * (VIDEO_SCALE / FPS), duration: VIDEO_SCALE / FPS, key: chunk.type === 'key' });
    },
    error: (e) => (failed = e),
  });
  encoder.configure({ codec: 'avc1.640033', width, height, framerate: FPS, bitrate: Math.round(width * height * FPS * 0.12), avc: { format: 'avc' } });
  const total = Math.max(1, Math.round((plan.duration / 1000) * FPS));
  try {
    await renderFrames(
      deck,
      urls,
      plan,
      width,
      async (canvas, n) => {
        aborted(o.signal);
        if (failed) throw failed;
        const picture = new VideoFrame(canvas, { timestamp: Math.round((n * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
        encoder.encode(picture, { keyFrame: n % (FPS * 2) === 0 });
        picture.close();
        while (encoder.encodeQueueSize > 8) await tick();
        if (n % 15 === 0) {
          o.progress?.(n, total, 'video');
          await tick();
        }
      },
      o.signal,
    );
    await encoder.flush();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (failed) throw failed;
  if (!config || !samples.length) throw new Error(t('No se pudo crear el vídeo.'));
  return writeMp4({ width, height, timescale: VIDEO_SCALE, config, samples }, audio);
}
