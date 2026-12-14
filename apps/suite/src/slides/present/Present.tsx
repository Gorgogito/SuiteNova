import { t } from '@suitenova/core-ui';
import { chainFor, clrCss, colorContext, type Deck, type Hyperlink, type Slide } from '@suitenova/slides-core';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SlidesCtl } from '../ctl';
import { SlideCanvas } from '../render/SlideCanvas';
import { clickGroups, initiallyHidden, Show, timeline, triggerGroups, type ShowMessage, type ShowSettings } from './engine';
import { playEffect, setVisible, settleEffect, targetsOf, type ColorOf } from './fx';
import { playTransition, transitionMs } from './transitions';
import { withoutNarration } from '../narration';
import { erase, PEN_COLORS, strokeShape, type Stroke } from './ink';
import { applyRecording, openMicrophone, Recording } from './record';
import { SlideGrid } from './SlideGrid';

export interface PresentRequest {
  from: 'start' | 'current';
  presenter?: boolean;
  rehearse?: boolean;
  /** record narration, times and clicks while presenting */
  record?: boolean;
  /** run on a window that is not the editor (the audience side of a two-window show) */
  session?: string;
  /** play only the transition into the current slide, or only its animations, and close */
  preview?: 'transition' | 'animation';
  /** name of the custom show to present */
  show?: string;
}

export const channelName = (id: string) => `nova-slides-${id}`;

export function settingsOf(deck: Deck, rehearse?: boolean, showName?: string): ShowSettings {
  const s = deck.show;
  const name = showName ?? (s.range && 'show' in s.range ? s.range.show : undefined);
  const custom = name ? s.customShows?.find((c) => c.name === name) : undefined;
  return { loop: s.loop || s.mode === 'kiosk', mode: s.mode, useTimings: rehearse ? false : s.useTimings !== false, range: s.range && 'from' in s.range ? s.range : undefined, customShow: custom?.slideIds };
}

type Tool = 'arrow' | 'pen' | 'highlighter' | 'laser' | 'eraser' | 'zoom';
const ZOOM = 2.5;

function useShow(show: Show): number {
  const [, set] = useState(0);
  useEffect(() => show.subscribe(() => set((n) => n + 1)), [show]);
  return 0;
}

const fmtTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Full-screen presentation (the audience side). */
export function Present({ ctl, request, onClose }: { ctl: SlidesCtl; request: PresentRequest; onClose: () => void }) {
  // the show works on a copy: without animation the objects are simply there, and what is being recorded again is not played
  const deck = useMemo(() => {
    let d = ctl.realDeck;
    if (request.record || (d.show.showNarration === false && !request.preview)) d = { ...d, slides: d.slides.map((s) => ({ ...s, ...withoutNarration(s) })) };
    if (d.show.showAnimation === false && !request.preview) d = { ...d, slides: d.slides.map((s) => (s.timing ? { ...s, timing: undefined } : s)) };
    return d;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const settings = useMemo(() => settingsOf(deck, request.rehearse || request.record, request.show), [deck, request.rehearse, request.record, request.show]);
  const kiosk = settings.mode === 'kiosk' && !request.preview;
  const show = useMemo(() => new Show(deck, settings, request.preview === 'transition' ? Math.max(0, ctl.index - 1) : request.from === 'current' ? ctl.index : 0), []); // eslint-disable-line react-hooks/exhaustive-deps
  useShow(show);
  const root = useRef<HTMLDivElement>(null);
  const layerA = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [tool, setTool] = useState<Tool>('arrow');
  const [ink, setInk] = useState<Map<number, Stroke[]>>(new Map());
  const [live, setLive] = useState<Stroke | null>(null);
  const [laser, setLaser] = useState<{ x: number; y: number } | null>(null);
  const [bar, setBar] = useState(true);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [jump, setJump] = useState('');
  const rehearsal = !!request.rehearse;
  const [penColor, setPenColor] = useState(PEN_COLORS[0]!.value);
  const [zoom, setZoom] = useState<{ x: number; y: number } | null>(null);
  const [grid, setGrid] = useState(false);
  const [held, setHeld] = useState(false);
  const heldRef = useRef(false);
  /** the questions asked before leaving: keep the times, the recording, the ink */
  const [ending, setEnding] = useState(false);
  const endingRef = useRef(false);
  const [keepInk, setKeepInk] = useState(false);
  const inkRef = useRef(new Map<number, Stroke[]>());
  inkRef.current = ink;
  const recording = useRef<Recording | null>(null);
  const [recState, setRecState] = useState<'off' | 'ready' | 'on'>(request.record ? 'ready' : 'off');
  const [recNote, setRecNote] = useState('');
  /** where the show was before the last jump */
  const lastSeen = useRef<number | null>(null);
  /** when the slide on screen finished its transition */
  const shownAt = useRef(0);
  const barTimer = useRef<number | null>(null);
  const busy = useRef(false);
  const chan = useRef<BroadcastChannel | null>(null);

  // ---- state of the slide on screen: a layer per slide so that a transition can show both
  const [layers, setLayers] = useState<{ pos: number; key: number }[]>([{ pos: show.state.pos, key: 0 }]);
  const keyRef = useRef(0);
  // -1 until the first slide has started
  const shownPos = useRef(-1);
  const shownBuild = useRef(0);
  /** the step a new layer is drawn at (-1: nothing played yet) */
  const settled = useRef(-1);
  /** clicks already made on each shape that starts animations */
  const triggered = useRef(new Map<string, number>());

  const slideAt = (pos: number): Slide => deck.slides[show.order[pos]!]!;

  // ---- fit to the screen, fullscreen
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    el.focus();
    const measure = () => setScale(Math.min(window.innerWidth / deck.size.w, window.innerHeight / deck.size.h));
    measure();
    window.addEventListener('resize', measure);
    if (!request.preview && settings.mode !== 'browsed') void el.requestFullscreen?.().catch(() => undefined);
    const onFs = () => {
      if (!document.fullscreenElement && !endingRef.current) endRef.current();
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => {
      window.removeEventListener('resize', measure);
      document.removeEventListener('fullscreenchange', onFs);
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    };
  }, [deck.size.w, deck.size.h, request.session]);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // ---- preview from the ribbon: runs by itself and closes
  useEffect(() => {
    if (!request.preview) return;
    let stop = false;
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
    (async () => {
      await wait(700);
      if (request.preview === 'transition') {
        if (show.slideIndex !== ctl.index) show.advanceSlide();
        await wait(transitionMs(slideAt(show.state.pos).transition ?? { type: 'none' }) + 1200);
      } else {
        let guard = 0;
        while (!stop && show.state.build < show.clicks && guard++ < 200) {
          show.next();
          await wait(1100);
        }
        await wait(900);
      }
      if (!stop) onCloseRef.current();
    })();
    return () => {
      stop = true;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- links
  const follow = useCallback(
    (h: Hyperlink) => {
      if (h.url) window.open(h.url, '_blank', 'noopener');
      else if (h.slide === 'next') show.next();
      else if (h.slide === 'prev') show.prev();
      else if (h.slide === 'first') show.goPos(0);
      else if (h.slide === 'last') show.goPos(show.order.length - 1);
      else if (h.slide === 'end') end();
      else if (h.slide) {
        const i = deck.slides.findIndex((s) => s.id === h.slide);
        if (i >= 0) show.goToSlide(i);
      }
    },
    [deck, show], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const end = useCallback(() => {
    if (endingRef.current) return;
    show.recordTime();
    recording.current?.finish();
    recording.current?.mic?.stop();
    if (advTimer.current) clearTimeout(advTimer.current);
    chan.current?.postMessage({ type: 'bye' } satisfies ShowMessage);
    const inked = [...inkRef.current.values()].some((s) => s.length);
    if (!request.preview && ((rehearsal && show.times.size) || recording.current?.takes.size || inked)) {
      endingRef.current = true;
      setEnding(true);
      return;
    }
    onCloseRef.current();
  }, [show, rehearsal, request.preview]);
  const endRef = useRef(end);
  endRef.current = end;

  // ---- react to the show state: slide changes (transition), builds (animations)
  const state = show.state;
  useEffect(() => {
    const cur = show.state;
    const slide = slideAt(cur.pos);
    const groups = clickGroups(slide);
    const rootEl = layerA.current;
    const run = async () => {
      if (cur.pos !== shownPos.current) {
        // a new slide: mount it over the old one and play the transition
        const key = ++keyRef.current;
        const oldPos = shownPos.current;
        shownPos.current = cur.pos;
        shownBuild.current = cur.build;
        // coming back to a slide shows it as it was left, without replaying
        settled.current = cur.build > 0 ? cur.build : -1;
        triggered.current.clear();
        busy.current = true;
        recording.current?.begin(show.order[cur.pos]!, oldPos >= 0 && slide.transition && slide.transition.type !== 'none' ? transitionMs(slide.transition) : 0);
        if (oldPos >= 0 && oldPos !== cur.pos) lastSeen.current = show.order[oldPos]!;
        setZoom(null);
        playSound(slide.transition);
        setLayers(oldPos < 0 ? [{ pos: cur.pos, key }] : [{ pos: oldPos, key: key - 1 }, { pos: cur.pos, key }]);
        // React may take a few frames to mount both layers: wait for them before animating
        const holder = root.current;
        const want = oldPos < 0 ? 1 : 2;
        let nodes = holder?.querySelectorAll<HTMLElement>('.sl-layer');
        for (let frame = 0; frame < 30 && (frame < 2 || (nodes?.length ?? 0) < want); frame++) {
          await new Promise((r) => requestAnimationFrame(r));
          nodes = holder?.querySelectorAll<HTMLElement>('.sl-layer');
        }
        if (nodes && nodes.length >= 2) {
          const [o, n] = [nodes[0]!, nodes[nodes.length - 1]!];
          await playTransition(o, n, slide.transition, { before: slideAt(oldPos), after: slide });
        }
        setLayers([{ pos: cur.pos, key }]);
        await new Promise((r) => requestAnimationFrame(r));
        busy.current = false;
        shownAt.current = performance.now();
        // the automatic effects at the start of the slide
        if (settled.current < 0) await playGroup(layerRoot(), slide, groups[0] ?? []);
        scheduleAdvance(slide);
      } else if (cur.build > shownBuild.current) {
        const from = shownBuild.current + 1;
        shownBuild.current = cur.build;
        recording.current?.click();
        for (let b = from; b <= cur.build; b++) await playGroup(layerRoot(), slide, groups[b] ?? []);
        scheduleAdvance(slide);
      } else if (cur.build < shownBuild.current) {
        // going back: draw the slide again at that step
        const key = ++keyRef.current;
        shownBuild.current = cur.build;
        settled.current = cur.build;
        triggered.current.clear();
        setLayers([{ pos: cur.pos, key }]);
      }
    };
    void run();
    void rootEl;
  }, [state.pos, state.build]); // eslint-disable-line react-hooks/exhaustive-deps

  const layerRoot = (): HTMLElement => {
    const nodes = root.current?.querySelectorAll<HTMLElement>('.sl-layer');
    return nodes ? nodes[nodes.length - 1]! : (root.current as HTMLElement);
  };

  // ---- the sound of a transition: it plays with it and goes on until another starts or one says to stop
  const sound = useRef<HTMLAudioElement | null>(null);
  const playSound = (tr: Slide['transition']) => {
    if (!tr?.sound) return;
    sound.current?.pause();
    sound.current = null;
    if ('stop' in tr.sound) return;
    const audio = new Audio(ctl.urls.url(tr.sound.src));
    audio.loop = !!tr.sound.loop;
    sound.current = audio;
    void audio.play().catch(() => undefined);
  };
  useEffect(() => () => sound.current?.pause(), []);

  const playGroup = async (rootEl: HTMLElement, slide: Slide, group: ReturnType<typeof clickGroups>[number]) => {
    if (!group.length) return;
    const tl = timeline(group);
    const colors = colorsOf(deck, slide);
    await Promise.all(tl.map(({ e, start, dur }) => playEffect(rootEl, e, start, dur, colors)));
  };

  // ---- automatic advance (rehearsed or set timings)
  const advTimer = useRef<number | null>(null);
  const scheduleAdvance = (slide: Slide) => {
    if (advTimer.current) clearTimeout(advTimer.current);
    advTimer.current = null;
    const tr = slide.transition;
    if (!settings.useTimings || tr?.advTm === undefined || heldRef.current) return;
    const gate = () => {
      if (heldRef.current) return;
      if (busy.current) advTimer.current = window.setTimeout(gate, 200);
      else if (!show.next()) endRef.current();
    };
    // the slide's time counts from when it appeared: clicks nobody makes come at their recorded moment, or one after another
    const elapsed = performance.now() - shownAt.current;
    const pending = show.state.build < show.clicks;
    const recorded = slide.clickTimes?.[show.state.build];
    const wait = pending ? (recorded !== undefined ? recorded - elapsed : Math.min(1000, tr.advTm - elapsed)) : tr.advTm - elapsed;
    advTimer.current = window.setTimeout(gate, Math.max(0, wait));
  };
  const hold = () => {
    heldRef.current = !heldRef.current;
    setHeld(heldRef.current);
    if (heldRef.current) {
      if (advTimer.current) clearTimeout(advTimer.current);
    } else scheduleAdvance(slideAt(show.state.pos));
  };
  useEffect(
    () => () => {
      if (advTimer.current) clearTimeout(advTimer.current);
    },
    [],
  );

  // ---- two-window shows
  useEffect(() => {
    if (!request.session) return;
    const ch = new BroadcastChannel(channelName(request.session));
    chan.current = ch;
    ch.onmessage = (ev: MessageEvent<ShowMessage>) => {
      const m = ev.data;
      if (m.type === 'hello' && m.from === 'presenter') ch.postMessage({ type: 'deck', deck, settings, startPos: show.state.pos } satisfies ShowMessage);
      else if (m.type === 'cmd') {
        if (m.cmd === 'next') next();
        else if (m.cmd === 'prev') show.prev();
        else if (m.cmd === 'first') show.goPos(0);
        else if (m.cmd === 'last') show.goPos(show.order.length - 1);
        else if (m.cmd === 'goto') show.goPos(Number(m.arg));
        else if (m.cmd === 'blank') show.blank((m.arg as 'black' | 'white') ?? 'black');
        else if (m.cmd === 'end') endRef.current();
        else if (m.cmd === 'stroke') setInk((all) => new Map(all).set(show.slideIndex, [...(all.get(show.slideIndex) ?? []), m.arg as unknown as Stroke]));
        else if (m.cmd === 'erase') setInk((all) => new Map(all).set(show.slideIndex, erase(all.get(show.slideIndex) ?? [], ...(m.arg as unknown as [number, number]))));
        else if (m.cmd === 'clearInk') setInk((all) => new Map(all).set(show.slideIndex, []));
        else if (m.cmd === 'laser') setRemoteLaser(m.arg as unknown as { x: number; y: number } | null);
        else if (m.cmd === 'trigger') fire(String(m.arg));
      }
    };
    ch.postMessage({ type: 'deck', deck, settings, startPos: show.state.pos } satisfies ShowMessage);
    return () => {
      ch.close();
      chan.current = null;
    };
  }, [request.session]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    show.tick();
    chan.current?.postMessage({ type: 'state', state: show.state } satisfies ShowMessage);
  }, [state.pos, state.build, state.blank]);
  useEffect(() => {
    const id = window.setInterval(() => {
      show.tick();
      chan.current?.postMessage({ type: 'state', state: show.state } satisfies ShowMessage);
      setClock((c) => c + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [show]);
  const [, setClock] = useState(0);

  const [remoteLaser, setRemoteLaser] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    chan.current?.postMessage({ type: 'ink', ink: ink.get(show.slideIndex) ?? [] } satisfies ShowMessage);
  }, [ink, state.pos]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = useCallback(() => {
    if (busy.current || recState === 'ready') return;
    if (!show.next()) endRef.current();
  }, [show, recState]);
  const back = () => recState !== 'ready' && show.prev();

  /** Plays the next animation that clicking this object starts; false if it starts none. */
  function fire(id: string): boolean {
    const slide = slideAt(show.state.pos);
    const list = triggerGroups(slide).get(id);
    if (!list?.length) return false;
    const at = triggered.current.get(id) ?? 0;
    triggered.current.set(id, at + 1);
    void playGroup(layerRoot(), slide, list[at % list.length]!);
    return true;
  }

  const startRecording = async () => {
    let mic;
    try {
      mic = await openMicrophone();
    } catch {
      setRecNote(t('No se pudo usar el micrófono: se graban solo los tiempos.'));
    }
    recording.current = new Recording(mic);
    recording.current.begin(show.slideIndex, 0);
    setRecState('on');
    root.current?.focus();
  };
  useEffect(() => () => recording.current?.mic?.stop(), []);

  // ---- keyboard, mouse, pen
  const goNumber = () => {
    const n = Number(jump);
    setJump('');
    if (n >= 1 && n <= deck.slides.length) show.goToSlide(n - 1);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (ending) return void (e.key === 'Escape' && onCloseRef.current());
    if (grid) return void (['Escape', 'g', 'G', '-'].includes(e.key) && setGrid(false));
    if (kiosk) return void (e.key === 'Escape' && end());
    if (/^\d$/.test(e.key)) return void setJump(jump + e.key);
    if (e.key === 'Enter' && jump) return void (e.preventDefault(), goNumber());
    const k = e.key;
    if (k === 'Escape') {
      if (menu) setMenu(null);
      else if (zoom) setZoom(null);
      else if (tool !== 'arrow') setTool('arrow');
      else end();
    } else if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter', 'n', 'N'].includes(k)) (e.preventDefault(), next());
    else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace', 'p', 'P'].includes(k) && !(e.ctrlKey && (k === 'p' || k === 'P'))) (e.preventDefault(), back());
    else if (k === 'g' || k === 'G' || k === '-') setGrid(true);
    else if (k === '+') setZoom((z) => (z ? null : { x: deck.size.w / 2, y: deck.size.h / 2 }));
    else if (k === 's' || k === 'S') hold();
    else if (k === 'Home') show.goPos(0);
    else if (k === 'End') show.goPos(show.order.length - 1);
    else if (k === 'b' || k === 'B' || k === '.') show.blank('black');
    else if (k === 'w' || k === 'W' || k === ',') show.blank('white');
    else if (e.ctrlKey && (k === 'p' || k === 'P')) (e.preventDefault(), setTool('pen'));
    else if (e.ctrlKey && (k === 'i' || k === 'I')) (e.preventDefault(), setTool('highlighter'));
    else if (e.ctrlKey && (k === 'l' || k === 'L')) (e.preventDefault(), setTool('laser'));
    else if (e.ctrlKey && (k === 'a' || k === 'A')) (e.preventDefault(), setTool('arrow'));
    else if (e.ctrlKey && (k === 'e' || k === 'E')) (e.preventDefault(), setTool('eraser'));
    else if (k === 'e' || k === 'E') setInk((m) => new Map(m).set(show.slideIndex, []));
  };
  const toSlide = (e: { clientX: number; clientY: number }) => {
    const r = layerRoot().getBoundingClientRect();
    return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
  };
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || ending || grid || recState === 'ready') return;
    if ((e.target as HTMLElement).closest('.sl-showbar, .sl-showmenu, a, video, audio, .sl-rehearse, .sl-allslides')) return;
    if (tool === 'zoom') {
      setZoom(zoom ? null : toSlide(e));
      setTool('arrow');
      return;
    }
    if (tool === 'eraser') {
      const p = toSlide(e);
      setInk((m) => new Map(m).set(show.slideIndex, erase(m.get(show.slideIndex) ?? [], p.x, p.y)));
      return;
    }
    if (tool === 'pen' || tool === 'highlighter') {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const p = toSlide(e);
      setLive({ pts: [p.x, p.y], color: tool === 'pen' ? penColor : '#ffe34d', w: tool === 'pen' ? 3 : 18, hl: tool === 'highlighter' });
      return;
    }
    // a click on a shape that starts animations plays the next of them instead of advancing
    for (let node = (e.target as HTMLElement).closest<HTMLElement>('[data-id]'); node && tool !== 'laser'; node = node.parentElement?.closest<HTMLElement>('[data-id]') ?? null) {
      if (fire(node.dataset.id!)) return;
    }
    const link = (e.target as HTMLElement).closest<HTMLElement>('[data-link]');
    if (link) {
      follow(JSON.parse(link.dataset.link!) as Hyperlink);
      return;
    }
    if (tool === 'laser' || kiosk) return;
    // the slide may not accept clicks to advance when it is timed (browsed mode shows a bar instead)
    if (settings.useTimings && slideAt(show.state.pos).transition?.advClick === false) return;
    next();
  };
  const onMove = (e: React.PointerEvent) => {
    setBar(true);
    if (barTimer.current) clearTimeout(barTimer.current);
    barTimer.current = window.setTimeout(() => setBar(false), 2500);
    if (tool === 'laser') setLaser(toSlide(e));
    if (tool === 'eraser' && e.buttons === 1) {
      const p = toSlide(e);
      setInk((m) => new Map(m).set(show.slideIndex, erase(m.get(show.slideIndex) ?? [], p.x, p.y)));
    }
    if (live) {
      const p = toSlide(e);
      setLive({ ...live, pts: [...live.pts, p.x, p.y] });
    }
  };
  const onUp = () => {
    if (live) {
      setInk((m) => new Map(m).set(show.slideIndex, [...(m.get(show.slideIndex) ?? []), live]));
      setLive(null);
    }
  };

  // ---- what is kept on leaving
  const inked = [...ink.values()].some((s) => s.length);
  const withInk = (d: Deck): Deck => ({ ...d, slides: d.slides.map((s, i) => (ink.get(i)?.length ? { ...s, shapes: [...s.shapes, ...ink.get(i)!.map(strokeShape)] } : s)) });
  const leave = (keep: boolean) => {
    const takes = recording.current?.takes;
    const timed = keep && rehearsal ? show.recorded : [];
    const recorded = keep && !!takes?.size;
    if (recorded || timed.length || keepInk) {
      const label = recorded ? 'Guardar la grabación' : timed.length ? 'Guardar los tiempos del ensayo' : 'Conservar las anotaciones de lápiz';
      ctl.apply(label, (d) => {
        let out = d;
        if (recorded) out = applyRecording(out, takes!, recording.current!.mic?.sampleRate);
        if (timed.length)
          out = {
            ...out,
            show: { ...out.show, useTimings: true },
            slides: out.slides.map((s, i) => {
              const r = timed.find((x) => x.index === i);
              return r ? { ...s, rehearsed: r.ms, clickTimes: undefined, transition: { ...(s.transition ?? { type: 'none' }), advTm: Math.round(r.ms / 100) * 100, rawXml: undefined } } : s;
            }),
          };
        return keepInk ? withInk(out) : out;
      });
    }
    onCloseRef.current();
  };

  const cur = layers[layers.length - 1]!;
  const blank = state.blank;
  const strokes = [...(ink.get(show.slideIndex) ?? []), ...(live ? [live] : [])];
  const slidesAhead = show.order.length;

  return (
    <div
      ref={root}
      className="sl-present"
      tabIndex={0}
      role="dialog"
      aria-label={t('Presentación en pantalla completa')}
      onKeyDown={onKey}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY });
      }}
      style={{ cursor: tool === 'arrow' && !bar ? 'none' : tool === 'laser' ? 'none' : 'default' }}
    >
      <div style={{ width: deck.size.w * scale, height: deck.size.h * scale, position: 'relative', overflow: 'hidden' }} data-testid="show-stage">
        <div data-testid="show-zoom" style={{ position: 'absolute', inset: 0, ...(zoom ? { transform: `scale(${ZOOM})`, transformOrigin: `${(zoom.x / deck.size.w) * 100}% ${(zoom.y / deck.size.h) * 100}%` } : {}), transition: 'transform .25s' }}>
        {layers.map((l) => (
          <div key={l.key} className="sl-layer" data-pos={l.pos} style={{ position: 'absolute', inset: 0 }}>
            <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0', width: deck.size.w, height: deck.size.h }}>
              <LayerSlide deck={deck} slide={slideAt(l.pos)} index={show.order[l.pos]!} urls={ctl.urls} build={l.key === cur.key && l.pos === shownPos.current ? settled.current : -1} prompts={ctl.showPromptsInShow} onLink={follow} />
              <svg className="sl-ink" width={deck.size.w} height={deck.size.h} style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
                {l.key === cur.key &&
                  strokes.map((s, i) => (
                    <polyline key={i} points={s.pts.reduce<string[]>((a, v, k) => (k % 2 ? ((a[a.length - 1] += `,${v}`), a) : (a.push(String(v)), a)), []).join(' ')} fill="none" stroke={s.color} strokeWidth={s.w} strokeLinecap="round" strokeLinejoin="round" opacity={s.hl ? 0.45 : 1} />
                  ))}
                {tool === 'laser' && laser && <circle cx={laser.x} cy={laser.y} r={10} fill="rgba(255,0,0,.55)" stroke="#f00" />}
                {l.key === cur.key && remoteLaser && <circle cx={remoteLaser.x} cy={remoteLaser.y} r={10} fill="rgba(255,0,0,.55)" stroke="#f00" />}
              </svg>
            </div>
          </div>
        ))}
        </div>
        {blank && <div style={{ position: 'absolute', inset: 0, background: blank === 'black' ? '#000' : '#fff' }} data-testid="show-blank" />}
      </div>
      {jump && <div className="sl-jump">{jump}</div>}
      {rehearsal && !ending && <div className="sl-rehearse" role="status">{t('Ensayo: {a} en esta diapositiva · {b} en total', { a: fmtTime(state.slideElapsed), b: fmtTime(state.elapsed) })}</div>}
      {recState === 'ready' && !ending && (
        <div className="sl-rehearse sl-rehearse--end" role="dialog" aria-label={t('Grabar la presentación')}>
          <p>{t('Se grabarán el micrófono, el tiempo en cada diapositiva y los clics. La narración que ya haya en las diapositivas que grabe se reemplaza.')}</p>
          <button type="button" onClick={() => void startRecording()}>{t('Empezar a grabar')}</button>
          <button type="button" onClick={() => onCloseRef.current()}>{t('Cancelar')}</button>
        </div>
      )}
      {recState === 'on' && !ending && (
        <div className="sl-rehearse sl-rec" role="status" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          <span>
            {recording.current!.isPaused ? '❚❚' : '●'} {t('Grabando: {a} en esta diapositiva · {b} en total', { a: fmtTime(recording.current!.times.slide), b: fmtTime(recording.current!.times.total) })}
          </span>
          {recNote && <span>{recNote}</span>}
          <button type="button" onClick={() => (recording.current!.pause(), setClock((c) => c + 1), root.current?.focus())}>{recording.current!.isPaused ? t('Reanudar') : t('Pausar')}</button>
          <button type="button" onClick={end}>{t('Detener')}</button>
        </div>
      )}
      {held && !ending && <div className="sl-jump">{t('Avance automático en pausa (S)')}</div>}
      {ending && (
        <div className="sl-rehearse sl-rehearse--end" role="alertdialog" aria-label={t('Fin de la presentación')} onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
          {recording.current?.takes.size ? <p>{t('¿Guardar la grabación de {n} diapositivas?', { n: recording.current.takes.size })}</p> : rehearsal && show.times.size ? <p>{t('El ensayo duró {a}. ¿Guardar los tiempos de cada diapositiva?', { a: fmtTime(state.elapsed) })}</p> : <p>{t('¿Conservar las anotaciones de lápiz?')}</p>}
          {recording.current?.takes.size || (rehearsal && show.times.size) ? (
            <>
              {inked && (
                <label>
                  <input type="checkbox" checked={keepInk} onChange={(e) => setKeepInk(e.target.checked)} /> {t('Conservar las anotaciones de lápiz')}
                </label>
              )}
              <button type="button" onClick={() => leave(true)}>{recording.current?.takes.size ? t('Guardar la grabación') : t('Guardar los tiempos')}</button>
              <button type="button" onClick={() => leave(false)}>{t('No guardar')}</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => (ctl.apply('Conservar las anotaciones de lápiz', withInk), onCloseRef.current())}>{t('Conservar')}</button>
              <button type="button" onClick={() => onCloseRef.current()}>{t('Descartar')}</button>
            </>
          )}
        </div>
      )}
      {grid && <SlideGrid deck={deck} urls={ctl.urls} current={show.slideIndex} onClose={() => (setGrid(false), root.current?.focus())} onPick={(i) => (setGrid(false), show.goToSlide(i), root.current?.focus())} />}
      <div className={`sl-showbar${bar ? ' is-on' : ''}`} role="toolbar" aria-label={t('Controles de la presentación')}>
        <button type="button" aria-label={t('Anterior')} onClick={back}>◀</button>
        <span>{state.pos + 1} / {slidesAhead}</span>
        <button type="button" aria-label={t('Siguiente')} onClick={next}>▶</button>
        <button type="button" aria-pressed={tool === 'pen'} aria-label={t('Lápiz')} onClick={() => setTool(tool === 'pen' ? 'arrow' : 'pen')}>✎</button>
        <button type="button" aria-pressed={tool === 'highlighter'} aria-label={t('Resaltador')} onClick={() => setTool(tool === 'highlighter' ? 'arrow' : 'highlighter')}>▬</button>
        <button type="button" aria-pressed={tool === 'laser'} aria-label={t('Puntero láser')} onClick={() => setTool(tool === 'laser' ? 'arrow' : 'laser')}>●</button>
        <button type="button" aria-pressed={tool === 'eraser'} aria-label={t('Borrador')} onClick={() => setTool(tool === 'eraser' ? 'arrow' : 'eraser')}>⌫</button>
        {PEN_COLORS.map((c) => (
          <button key={c.value} type="button" className="sl-inkcolor" aria-pressed={penColor === c.value} aria-label={t('Color de la tinta: {c}', { c: t(c.name) })} style={{ background: c.value }} onClick={() => (setPenColor(c.value), setTool('pen'))} />
        ))}
        <button type="button" aria-label={t('Todas las diapositivas')} onClick={() => setGrid(true)}>▦</button>
        <button type="button" aria-pressed={tool === 'zoom' || !!zoom} aria-label={t('Acercar')} onClick={() => (zoom ? setZoom(null) : setTool(tool === 'zoom' ? 'arrow' : 'zoom'))}>⊕</button>
        <button type="button" aria-label={t('Pantalla en negro')} onClick={() => show.blank('black')}>■</button>
        <button type="button" aria-label={t('Terminar la presentación')} onClick={end}>✕</button>
      </div>
      {menu && (
        <div className="sl-showmenu" role="menu" style={{ left: menu.x, top: menu.y }} onPointerDown={(e) => e.stopPropagation()}>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), next())}>{t('Siguiente')}</button>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), back())}>{t('Anterior')}</button>
          <button type="button" role="menuitem" disabled={lastSeen.current === null} onClick={() => (setMenu(null), show.goToSlide(lastSeen.current!))}>{t('Última diapositiva vista')}</button>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), setGrid(true))}>{t('Ver todas las diapositivas')}</button>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), setInk((m) => new Map(m).set(show.slideIndex, [])))}>{t('Borrar toda la tinta')}</button>
          <div className="sl-menutitle">{t('Ir a la diapositiva')}</div>
          <div className="sl-menulist">
            {deck.slides.map((s, i) => (
              <button key={s.id} type="button" role="menuitem" onClick={() => (setMenu(null), show.goToSlide(i))}>{i + 1}. {firstText(s) || t('(sin título)')}</button>
            ))}
          </div>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), show.blank('black'))}>{t('Pantalla en negro')}</button>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), show.blank('white'))}>{t('Pantalla en blanco')}</button>
          <button type="button" role="menuitem" onClick={() => (setMenu(null), end())}>{t('Terminar la presentación')}</button>
        </div>
      )}
    </div>
  );
}

export const firstText = (s: Slide): string => {
  for (const e of s.shapes) if (e.kind === 'shape' && e.ph && (e.ph.type === 'title' || e.ph.type === 'ctrTitle')) return JSON.stringify(e.text?.doc ?? '').match(/"text":"([^"]*)"/)?.[1] ?? '';
  return '';
};

/** The colours an effect names, as this slide's theme gives them. */
export const colorsOf = (deck: Deck, slide: Slide): ColorOf => {
  const cc = colorContext(chainFor(deck, slide));
  return (c) => clrCss(c, cc);
};

/**
 * One slide in the show. Its animated objects start hidden (entrances) and are shown by the player; when it is drawn at a given
 * step (after going back) they are put in the state of that step.
 */
export function LayerSlide({ deck, slide, index, urls, build, prompts, onLink, silent, scope = '' }: { deck: Deck; slide: Slide; index: number; urls: SlidesCtl['urls']; build: number; prompts: boolean; onLink: (h: Hyperlink) => void; silent?: boolean; scope?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const hidden = useMemo(() => initiallyHidden(slide, -1), [slide]);
  // only the step the layer was created at: later steps are played
  const settledAt = useRef(build);
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    const groups = clickGroups(slide);
    const effects = [...groups, ...[...triggerGroups(slide).values()].flat()];
    // paragraphs that have not appeared yet are hidden one by one
    const seen = new Set<string>();
    for (const e of effects.flat()) {
      const key = `${e.target}:${e.para?.[0]}`;
      if (!e.para || (e.cls !== 'entr' && e.cls !== 'exit') || seen.has(key)) continue;
      seen.add(key);
      setVisible(targetsOf(root, e), e.cls === 'exit');
    }
    const colors = colorsOf(deck, slide);
    for (let g = 0; g <= settledAt.current; g++) for (const e of groups[g] ?? []) settleEffect(root, e, colors);
    // how each sound and video plays
    const media = (els: Slide['shapes']): void => {
      for (const el of els) {
        if (el.kind === 'group') media(el.children);
        if (el.kind !== 'media') continue;
        const node = root.querySelector<HTMLMediaElement>(`[data-id="${CSS.escape(el.id)}"] :is(video, audio)`);
        if (!node) continue;
        node.volume = Math.max(0, Math.min(1, el.volume ?? 1));
        if (el.mute) node.muted = true;
        const from = (el.trimStart ?? 0) / 1000;
        if (from) node.currentTime = from;
        if (el.trimEnd)
          node.ontimeupdate = () => {
            if (node.currentTime < node.duration - el.trimEnd! / 1000) return;
            if (el.loop) node.currentTime = from;
            else node.pause();
          };
      }
    };
    media(slide.shapes);
    // media that starts by itself
    if (!silent) root.querySelectorAll<HTMLMediaElement>('video[data-autoplay], audio[data-autoplay]').forEach((m) => void m.play().catch(() => undefined));
  }, [deck, slide]);
  return (
    <div ref={ref} style={{ position: 'absolute', left: 0, top: 0 }}>
      {hidden.size > 0 && <style>{[...hidden].map((id) => `${scope} [data-id="${CSS.escape(id)}"]{visibility:hidden}`).join('')}</style>}
      <SlideCanvas deck={deck} slide={slide} urls={urls} slideNumber={index + 1} mode="show" prompts={prompts} onLink={onLink} />
    </div>
  );
}

export { transitionMs };
