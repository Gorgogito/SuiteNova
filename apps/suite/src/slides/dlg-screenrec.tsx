import { Button } from '@fluentui/react-components';
import { t } from '@suitenova/core-ui';
import { newId, newMedia } from '@suitenova/slides-core';
import { useEffect, useRef, useState } from 'react';
import type { SlidesUI } from './commands';
import { Modal } from './Dialogs';

const MIMES = ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'];

interface Take {
  data: Uint8Array;
  mime: string;
  url: string;
  w: number;
  h: number;
}

/** Insert > Screen recording: records a screen or window (with its sound and the microphone) and puts the video on the slide. */
export function ScreenRecordDialog({ ui, onClose }: { ui: SlidesUI; onClose: () => void }) {
  const c = ui.ctl;
  const [state, setState] = useState<'idle' | 'recording' | 'done'>('idle');
  const [secs, setSecs] = useState(0);
  const [error, setError] = useState('');
  const [system, setSystem] = useState(true);
  const [mic, setMic] = useState(false);
  const [take, setTake] = useState<Take | null>(null);
  const rec = useRef<{ stop(): void; cancel(): void } | null>(null);

  useEffect(() => () => rec.current?.cancel(), []);
  useEffect(() => () => void (take && URL.revokeObjectURL(take.url)), [take]);
  useEffect(() => {
    if (state !== 'recording') return;
    const id = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [state]);

  const start = async () => {
    setError('');
    let screen: MediaStream | undefined;
    let voice: MediaStream | undefined;
    let audio: AudioContext | undefined;
    const release = () => {
      screen?.getTracks().forEach((x) => x.stop());
      voice?.getTracks().forEach((x) => x.stop());
      void audio?.close();
    };
    try {
      if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') throw new Error(t('Este sistema no permite grabar la pantalla desde el programa.'));
      screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: system });
      if (mic) voice = await navigator.mediaDevices.getUserMedia({ audio: true });
      let sound = screen.getAudioTracks();
      if (voice) {
        // one track is recorded: the screen's sound and the voice are mixed into it
        audio = new AudioContext();
        const out = audio.createMediaStreamDestination();
        for (const s of [screen, voice]) if (s.getAudioTracks().length) audio.createMediaStreamSource(s).connect(out);
        sound = out.stream.getAudioTracks();
      }
      const video = screen.getVideoTracks()[0]!;
      const size = video.getSettings();
      const mime = MIMES.find((m) => MediaRecorder.isTypeSupported(m));
      const recorder = new MediaRecorder(new MediaStream([video, ...sound]), mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => void (e.data.size && chunks.push(e.data));
      recorder.onstop = async () => {
        release();
        rec.current = null;
        const type = (recorder.mimeType || mime || 'video/webm').split(';')[0]!;
        const blob = new Blob(chunks, { type });
        if (!blob.size) return (setState('idle'), setError(t('No se grabó nada.')));
        setTake({ data: new Uint8Array(await blob.arrayBuffer()), mime: type, url: URL.createObjectURL(blob), w: size.width || 1280, h: size.height || 720 });
        setState('done');
      };
      const stop = () => void (recorder.state !== 'inactive' && recorder.stop());
      rec.current = { stop, cancel: () => ((recorder.onstop = null), stop(), release()) };
      // «Stop sharing», in the system's own bar
      video.onended = stop;
      recorder.start(1000);
      setSecs(0);
      setState('recording');
    } catch (e) {
      release();
      const name = (e as DOMException).name;
      setError(name === 'NotAllowedError' ? t('No se eligió qué grabar o no se concedió el permiso.') : (e as Error).message);
    }
  };

  const insert = () => {
    if (!take) return;
    const id = newId('a');
    const ext = take.mime.includes('mp4') ? 'mp4' : 'webm';
    const k = Math.min((c.deck.size.w * 0.8) / take.w, (c.deck.size.h * 0.8) / take.h);
    const w = take.w * k;
    const h = take.h * k;
    const el = { ...newMedia('video', id, take.mime, (c.deck.size.w - w) / 2, (c.deck.size.h - h) / 2, w, h), name: t('Grabación de pantalla'), descr: t('Grabación de pantalla') };
    const slideId = c.slide.id;
    c.apply('Insertar grabación de pantalla', (d) => ({ ...d, assets: { ...d.assets, [id]: { id, mime: take.mime, data: take.data, name: `grabacion.${ext}` } }, slides: d.slides.map((s) => (s.id === slideId ? { ...s, shapes: [...s.shapes, el] } : s)) }));
    c.select([el.id]);
    onClose();
  };
  const cancel = () => (rec.current?.cancel(), onClose());
  const mmss = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  return (
    <Modal
      title={t('Grabación de pantalla')}
      onClose={cancel}
      actions={
        <>
          <Button onClick={cancel}>{t('Cancelar')}</Button>
          <Button appearance="primary" disabled={state !== 'done'} onClick={insert}>
            {t('Insertar')}
          </Button>
        </>
      }
    >
      <div className="sl-form">
        <label className="sl-check">
          <input type="checkbox" checked={system} disabled={state === 'recording'} onChange={(e) => setSystem(e.target.checked)} /> {t('Grabar el sonido del equipo')}
        </label>
        <label className="sl-check">
          <input type="checkbox" checked={mic} disabled={state === 'recording'} onChange={(e) => setMic(e.target.checked)} /> {t('Grabar el micrófono')}
        </label>
        <div className="sl-form__row" style={{ alignItems: 'center' }}>
          {state !== 'recording' ? (
            <Button appearance="primary" onClick={() => void start()}>
              {state === 'done' ? t('Grabar de nuevo') : t('Elegir qué grabar')}
            </Button>
          ) : (
            <Button appearance="primary" onClick={() => rec.current?.stop()}>
              {t('Detener')}
            </Button>
          )}
          <span role="timer" aria-label={t('Tiempo grabado')} style={{ fontVariantNumeric: 'tabular-nums' }}>
            {state === 'recording' ? `● ${mmss}` : ''}
          </span>
        </div>
        {state === 'done' && take && <video controls src={take.url} aria-label={t('Ver la grabación')} style={{ width: '100%', maxHeight: 260 }} />}
        <p role="alert">{error}</p>
        <p className="sl-note">{t('El sistema pregunta qué pantalla, ventana o pestaña grabar. La grabación se guarda como un vídeo en la diapositiva.')}</p>
      </div>
    </Modal>
  );
}
