// =============================================================================
//  main/privacy.js — Punto naranja (micrófono) y verde (cámara), como en el teléfono
// -----------------------------------------------------------------------------
//  El WinHelper avisa cuando otra app empieza o deja de usar el micrófono o la cámara:
//    {"type":"privacy","mic":true,"cam":false,"micApps":["Discord"],"camApps":[]}
//  Aquí solo se guarda y se pasa a la isla. Si el helper se cae, el punto se apaga.
// =============================================================================

'use strict';

const { sendToRenderer } = require('./bridge');
const { onHelperMessage, onHelperStatus } = require('./helper');

const privacy = { mic: false, cam: false, micApps: [], camApps: [] };
const clean = (list) => (Array.isArray(list) ? list.filter((x) => typeof x === 'string').map((x) => x.slice(0, 60)).slice(0, 6) : []);

function send() { sendToRenderer('privacy:state', { ...privacy }); }

onHelperMessage('privacy', (message) => {
  privacy.mic = message.mic === true;
  privacy.cam = message.cam === true;
  privacy.micApps = clean(message.micApps);
  privacy.camApps = clean(message.camApps);
  send();
});

onHelperStatus((status) => {
  if (status !== 'ok' && status !== 'starting' && (privacy.mic || privacy.cam)) {
    Object.assign(privacy, { mic: false, cam: false, micApps: [], camApps: [] });
    send();
  }
});

function getPrivacy() { return { ...privacy }; }

module.exports = { getPrivacy };
