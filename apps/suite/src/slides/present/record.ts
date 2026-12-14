import { newId, newMedia, samplesToWav, updateSlide, type Deck, type MediaEl } from '@suitenova/slides-core';
import { withoutNarration } from '../narration';

/*
 * Recording a whole presentation: while it runs, the time on each slide, the moment of each click and what the microphone hears are
 * noted; at the end each slide gets its narration and its times.
 */

export interface Microphone {
  sampleRate: number;
  /** what was heard since the last call */
  take(): Float32Array[];
  stop(): void;
}

export async function openMicrophone(): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const ac = new AudioContext();
  const source = ac.createMediaStreamSource(stream);
  const proc = ac.createScriptProcessor(4096, 1, 1);
  const mute = ac.createGain();
  mute.gain.value = 0;
  let heard: Float32Array[] = [];
  proc.onaudioprocess = (e) => heard.push(new Float32Array(e.inputBuffer.getChannelData(0)));
  source.connect(proc);
  proc.connect(mute);
  mute.connect(ac.destination);
  let closed = false;
  return {
    sampleRate: ac.sampleRate,
    take: () => {
      const out = heard;
      heard = [];
      return out;
    },
    stop: () => {
      if (closed) return;
      closed = true;
      proc.onaudioprocess = null;
      source.disconnect();
      proc.disconnect();
      stream.getTracks().forEach((x) => x.stop());
      void ac.close();
    },
  };
}

export interface Take {
  /** time on the slide after its transition, ms */
  ms: number;
  /** when each click was made, ms after the transition */
  clicks: number[];
  sound: Float32Array[];
}

export class Recording {
  readonly takes = new Map<number, Take>();
  private current: { index: number; transition: number; at: number; skipped: boolean; take: Take } | undefined;
  private paused = false;
  private last: number;
  private total = 0;

  constructor(
    readonly mic: Microphone | undefined,
    private now: () => number = () => performance.now(),
  ) {
    this.last = now();
  }

  /** Time recorded on the current slide and in all, ms. */
  get times(): { slide: number; total: number } {
    this.advance();
    return { slide: this.current?.at ?? 0, total: this.total };
  }
  get isPaused(): boolean {
    return this.paused;
  }

  private advance(): void {
    const now = this.now();
    if (!this.paused && this.current) {
      this.current.at += now - this.last;
      this.total += now - this.last;
    }
    this.last = now;
  }

  /** Puts what was heard into the current slide; what sounded during its transition is left out. */
  private collect(): void {
    const heard = this.mic?.take() ?? [];
    const c = this.current;
    if (!c || this.paused) return;
    if (!c.skipped && c.at >= c.transition) {
      c.skipped = true;
      let drop = Math.round((c.transition / 1000) * (this.mic?.sampleRate ?? 0));
      for (const part of heard) {
        if (drop >= part.length) drop -= part.length;
        else {
          c.take.sound.push(part.subarray(drop));
          drop = 0;
        }
      }
    } else if (c.skipped) c.take.sound.push(...heard);
  }

  /** A slide appears, with a transition of `transition` ms. Recording it again replaces what it had. */
  begin(index: number, transition: number): void {
    this.finish();
    this.mic?.take();
    this.current = { index, transition, at: 0, skipped: transition <= 0, take: { ms: 0, clicks: [], sound: [] } };
  }

  click(): void {
    this.advance();
    if (this.current && !this.paused) this.current.take.clicks.push(Math.max(0, Math.round(this.current.at - this.current.transition)));
  }

  pause(): void {
    this.advance();
    this.collect();
    this.paused = !this.paused;
    // what was said while paused is thrown away
    this.mic?.take();
  }

  finish(): void {
    this.advance();
    this.collect();
    const c = this.current;
    this.current = undefined;
    if (!c) return;
    c.take.ms = Math.max(0, Math.round(c.at - c.transition));
    // a slide that was only passed through keeps what it had
    if (c.take.ms > 200) this.takes.set(c.index, c.take);
  }
}

/** The deck with what was recorded: narration, time on each slide and the moment of each click. */
export function applyRecording(deck: Deck, takes: Map<number, Take>, sampleRate: number | undefined): Deck {
  let out: Deck = { ...deck, show: { ...deck.show, useTimings: true, showNarration: true } };
  for (const [index, take] of takes) {
    const slide = deck.slides[index];
    if (!slide) continue;
    let el: MediaEl | undefined;
    if (sampleRate && take.sound.length) {
      const id = newId('a');
      const size = 36;
      el = { ...newMedia('audio', id, 'audio/wav', deck.size.w - size - 12, deck.size.h - size - 12, size, size), name: 'Narración', descr: 'Narración de la diapositiva', autoplay: true, hideWhenStopped: true };
      out = { ...out, assets: { ...out.assets, [id]: { id, mime: 'audio/wav', data: samplesToWav(take.sound, sampleRate), name: 'narracion.wav' } } };
    }
    out = updateSlide(out, slide.id, (s) => ({
      ...s,
      ...(el ? withoutNarration(s, el) : {}),
      rehearsed: take.ms,
      clickTimes: take.clicks.length ? take.clicks : undefined,
      transition: { ...(s.transition ?? { type: 'none' }), advTm: take.ms, rawXml: undefined },
    }));
  }
  return out;
}

/** Takes away the narration or the recorded times of some slides. */
export function clearRecording(deck: Deck, ids: string[], what: 'narration' | 'timings'): Deck {
  return ids.reduce(
    (d, id) =>
      updateSlide(d, id, (s) =>
        what === 'narration'
          ? { ...s, ...withoutNarration(s) }
          : { ...s, rehearsed: undefined, clickTimes: undefined, transition: s.transition ? { ...s.transition, advTm: undefined, rawXml: undefined } : undefined },
      ),
    deck,
  );
}
