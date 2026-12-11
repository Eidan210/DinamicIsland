// =============================================================================
//  renderer/modules/hey-michi.js — indicador de Hey Michi en la isla
// -----------------------------------------------------------------------------
//  Solo pinta lo que manda main/hey-michi.js por 'hey:state': un punto en la
//  muesca que dice si el micrófono está esperando «Hey Michi», si te está
//  oyendo o si Michi está pensando. Si en Casa se activó «Responder también en
//  voz alta», lee la respuesta con las voces de Windows (no sale del equipo).
// =============================================================================

const notch = window.notch;
let lastSpoken = '';

function speak(text) {
  const synth = window.speechSynthesis;
  if (!synth || !text) return;
  synth.cancel();
  const utterance = new SpeechSynthesisUtterance(text.slice(0, 400));
  utterance.lang = 'es-ES';
  const voice = synth.getVoices().find(v => v.lang?.toLowerCase().startsWith('es') && v.localService !== false);
  if (voice) utterance.voice = voice;
  synth.speak(utterance);
}

export function applyHeyMichiState(state) {
  const dot = document.getElementById('status-hey');
  if (!dot || !state) return;
  const visible = state.enabled && state.premium;
  dot.dataset.state = visible ? (state.state || 'off') : 'off';
  if (state.state === 'reply' && state.speak && state.reply && state.reply !== lastSpoken) {
    lastSpoken = state.reply;
    speak(state.reply);
  }
  if (state.state !== 'reply') lastSpoken = '';
}

export function initHeyMichi() {
  if (!notch?.heyMichi) return;
  notch.heyMichi.onState(applyHeyMichiState);
  void notch.heyMichi.status().then(applyHeyMichiState).catch(() => {});
}
