// =============================================================================
//  renderer/modules/recorder.js — Grabador de pantalla (Premium)
// -----------------------------------------------------------------------------
//  Graba la pantalla principal (y el sonido del equipo, si está activado en la
//  Casa) con MediaRecorder y manda los trozos al proceso principal, que los
//  escribe en Vídeos › Michi. Se empieza desde Control rápido o la paleta
//  (Ctrl+K) y se para con la pastilla roja de arriba.
// =============================================================================

import { $, setText } from './utils.js';

const pad = n => String(n).padStart(2, '0');
export function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

const MIMES = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];

export function initRecorder() {
  const plus = window.notch?.plus;
  const pill = $('recorder-pill');
  const toggle = $('qc-record');
  if (!plus?.recorderStart || !pill) return null;
  let session = null; // { id, recorder, stream, startedAt }
  let clock = null;
  let premium = false;

  function paint() {
    const recording = Boolean(session);
    pill.hidden = !recording;
    if (toggle) {
      toggle.hidden = !premium;
      toggle.setAttribute('aria-checked', String(recording));
      setText($('qc-record-state'), recording ? `Grabando · ${formatElapsed(Date.now() - session.startedAt)}` : 'Pantalla principal');
    }
    if (recording) setText($('recorder-time'), formatElapsed(Date.now() - session.startedAt));
  }

  async function start() {
    if (session) return { ok: false };
    const ready = await plus.recorderStart();
    if (!ready?.ok) return ready || { ok: false };
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
    } catch {
      await plus.recorderStop(ready.id, true);
      return { ok: false, error: 'Windows no dejó grabar la pantalla.' };
    }
    const mimeType = MIMES.find(type => MediaRecorder.isTypeSupported(type)) || '';
    const recorder = new MediaRecorder(stream, mimeType ? { mimeType, videoBitsPerSecond: 6_000_000 } : {});
    session = { id: ready.id, recorder, stream, startedAt: Date.now() };
    const writes = [];
    recorder.addEventListener('dataavailable', event => {
      if (!event.data?.size) return;
      const id = ready.id;
      writes.push(event.data.arrayBuffer().then(buffer => plus.recorderChunk(id, buffer)));
    });
    recorder.addEventListener('stop', () => {
      const id = ready.id;
      stream.getTracks().forEach(track => track.stop());
      void Promise.allSettled(writes).then(() => plus.recorderStop(id, false));
      session = null;
      clearInterval(clock);
      clock = null;
      paint();
    });
    // Si paras el uso compartido desde Windows, la grabación termina y se guarda.
    stream.getVideoTracks()[0]?.addEventListener('ended', stop);
    recorder.start(1000);
    clock = setInterval(paint, 1000);
    paint();
    return { ok: true };
  }

  function stop() {
    if (session?.recorder.state === 'recording') session.recorder.stop();
  }

  pill.addEventListener('click', stop);
  toggle?.addEventListener('click', () => { if (session) stop(); else void start(); });
  plus.onRecorderLimit?.(stop);
  plus.onRecorder?.(value => { if (typeof value?.premium === 'boolean') { premium = value.premium; paint(); } });
  void plus.recorder?.().then(value => { premium = value?.premium === true; paint(); }).catch(() => {});
  window.addEventListener('beforeunload', stop);

  return { start, stop, isRecording: () => Boolean(session), available: () => premium };
}
