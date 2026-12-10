'use strict';

const { loadConfig } = require('./commerce/config.cjs');
const { openStore } = require('./commerce/store.cjs');

const [, , command, key, status, ...reply] = process.argv;
const config = loadConfig();
const store = openStore(config.dbFile);
try {
  if (command === 'pedidos') console.table(store.orders());
  else if (command === 'solicitudes') console.table(store.tickets());
  else if (command === 'correos') console.table(store.pendingMail());
  else if (command === 'estado' && key && status) {
    if (!store.updateTicket(key, status, reply.join(' '))) throw new Error('No existe el radicado.');
    console.log('Estado guardado. El servidor entregará el correo de respuesta cuando el proveedor esté configurado.');
  } else {
    console.error('Acciones: pedidos, solicitudes, correos, estado <radicado> <received|in_review|resolved> ["respuesta"]');
    process.exitCode = 1;
  }
} finally {
  store.close();
}
