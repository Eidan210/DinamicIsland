'use strict';

const { loadConfig, emailPattern, privateFile } = require('./commerce/config.cjs');
const { openStore } = require('./commerce/store.cjs');

const [, , command, key, status, ...reply] = process.argv;
const config = loadConfig();
const store = openStore(config.dbFile);
const day = value => (value ? new Date(value).toISOString().slice(0, 16).replace('T', ' ') : '');
try {
  if (command === 'pedidos') console.table(store.orders());
  else if (command === 'solicitudes') console.table(store.tickets());
  else if (command === 'correos') console.table(store.pendingMail());
  else if (command === 'estado' && key && status) {
    if (!store.updateTicket(key, status, reply.join(' '))) throw new Error('No existe el radicado.');
    console.log('Estado guardado. El servidor entregará el correo de respuesta cuando el proveedor esté configurado.');
  } else if (command === 'codigo' && key) {
    // Premium sin pago: crea un código único y deja su correo en la cola.
    const email = key.trim().toLowerCase();
    if (email.length > 254 || !emailPattern.test(email)) throw new Error('Escribe un correo válido.');
    const { order, code } = store.grantPremium({
      email, offer: config.offer, seller: config.seller, policyVersion: config.policyVersion, note: [status, ...reply].filter(Boolean).join(' '),
      mail: config.mailReady,
    });
    console.log('Código creado para ' + email + ':\n\n    ' + code + '\n\nReferencia: ' + order.reference);
    console.log(config.mailReady
      ? 'El correo sale en la próxima vuelta del servidor (npm run landing).'
      : 'Sin proveedor de correo: no se envía nada. Copia el código ahora; no se guarda y no se puede volver a mostrar.');
    if (!config.licenseKey) console.log('Aviso: falta la clave privada de licencias (npm run license:keys). Sin ella el código no activa Premium.');
    if (!privateFile(config.premiumDir, config.offer.artifact)) console.log('Aviso: falta el instalador Premium en MICHI_PREMIUM_DIR (campo premium.file). Sin él, la descarga no estará disponible.');
  } else if (command === 'codigos') {
    console.table(store.codes().map(entry => ({ referencia: entry.reference, correo: entry.email, creado: day(entry.created),
      enviado: day(entry.emailed), canjeado: day(entry.redeemed), revocado: day(entry.revoked) })));
  } else if (command === 'revocar' && key) {
    if (!store.revokeCode(key)) throw new Error('No hay un código activo con esa referencia.');
    console.log('Código revocado. Premium se apagará en sus equipos cuando venza el permiso actual (máximo 30 días).');
  } else {
    console.error('Acciones: pedidos, solicitudes, correos, estado <radicado> <received|in_review|resolved> ["respuesta"],'
      + '\n          codigo <correo> ["nota"], codigos, revocar <referencia>');
    process.exitCode = 1;
  }
} finally {
  store.close();
}
