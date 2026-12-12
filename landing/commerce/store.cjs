'use strict';

const { DatabaseSync } = require('node:sqlite');
const { randomBytes, createHash } = require('node:crypto');

const newReference = prefix => prefix + randomBytes(18).toString('hex');
const statuses = new Set(['PENDING', 'APPROVED', 'DECLINED', 'ERROR', 'VOIDED']);
const ticketStates = ['received', 'in_review', 'resolved'];

// Códigos de acceso a Premium: 12 letras de un alfabeto sin I, L, O ni U, en grupos de 4.
const codeAlphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const codePattern = /^MICHI-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;
function newCode() {
  const bytes = randomBytes(12);
  const letters = Array.from(bytes, byte => codeAlphabet[byte & 31]).join('');
  return 'MICHI-' + letters.slice(0, 4) + '-' + letters.slice(4, 8) + '-' + letters.slice(8);
}
/** Acepta el código como lo escriba la persona: minúsculas, espacios, O por 0, I o L por 1. */
function normalizeCode(value) {
  if (typeof value !== 'string' || value.length > 64) return '';
  const letters = value.toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/^MICHI/, '')
    .replace(/O/g, '0').replace(/[IL]/g, '1');
  if (letters.length !== 12) return '';
  const code = 'MICHI-' + letters.slice(0, 4) + '-' + letters.slice(4, 8) + '-' + letters.slice(8);
  return codePattern.test(code) ? code : '';
}
const codeHash = code => createHash('sha256').update('michi-code:' + code).digest('hex');

function openStore(filename, now = Date.now) {
  const db = new DatabaseSync(filename);
  db.exec(`
    PRAGMA busy_timeout = 4000;
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS orders (
      reference TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE, email TEXT NOT NULL,
      offer_version TEXT NOT NULL, snapshot TEXT NOT NULL, policy_version TEXT NOT NULL,
      created INTEGER NOT NULL, expires INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'PENDING',
      paid_at INTEGER
    );
    CREATE TABLE IF NOT EXISTS transactions (
      id TEXT PRIMARY KEY, reference TEXT NOT NULL REFERENCES orders(reference),
      status TEXT NOT NULL, updated INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS transactions_reference ON transactions(reference);
    CREATE TABLE IF NOT EXISTS transaction_methods (
      id TEXT PRIMARY KEY REFERENCES transactions(id), method TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS downloads (
      reference TEXT PRIMARY KEY REFERENCES orders(reference), first_sent INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS wompi_events (
      checksum TEXT PRIMARY KEY, processed INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS requests (
      ticket TEXT PRIMARY KEY, email TEXT NOT NULL, kind TEXT NOT NULL, message TEXT NOT NULL,
      policy_version TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'received'
    );
    CREATE TABLE IF NOT EXISTS activations (
      reference TEXT NOT NULL REFERENCES orders(reference), device TEXT NOT NULL,
      first_seen INTEGER NOT NULL, last_seen INTEGER NOT NULL, released INTEGER,
      PRIMARY KEY (reference, device)
    );
    CREATE TABLE IF NOT EXISTS item_orders (
      reference TEXT PRIMARY KEY REFERENCES orders(reference), owner TEXT NOT NULL, item TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS item_orders_owner ON item_orders(owner);
    CREATE TABLE IF NOT EXISTS codes (
      hash TEXT PRIMARY KEY, reference TEXT NOT NULL UNIQUE REFERENCES orders(reference),
      created INTEGER NOT NULL, redeemed INTEGER, revoked INTEGER
    );
    CREATE TABLE IF NOT EXISTS outbox (
      key TEXT PRIMARY KEY, job TEXT NOT NULL, reference TEXT NOT NULL, details TEXT,
      due INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, sent_at INTEGER
    );
  `);
  const one = (sql, ...parameters) => db.prepare(sql).get(...parameters);
  const all = (sql, ...parameters) => db.prepare(sql).all(...parameters);
  const run = (sql, ...parameters) => db.prepare(sql).run(...parameters);

  function atomic(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const readOrder = reference => one('SELECT * FROM orders WHERE reference = ?', reference);
  const readTicket = ticket => one('SELECT * FROM requests WHERE ticket = ?', ticket);
  const eventSeen = checksum => Boolean(one('SELECT 1 FROM wompi_events WHERE checksum = ?', checksum));
  const approvedPayment = reference => one(`
    SELECT transactions.id, transaction_methods.method FROM transactions
    LEFT JOIN transaction_methods USING (id)
    WHERE transactions.reference = ? AND transactions.status = 'APPROVED'
    ORDER BY transactions.updated ASC, transactions.rowid ASC LIMIT 1`, reference);

  function queue(key, job, reference, details = null) {
    run('INSERT OR IGNORE INTO outbox (key, job, reference, details, due) VALUES (?, ?, ?, ?, ?)',
      key, job, reference, details, now());
  }

  const isItemOrder = reference => Boolean(one('SELECT 1 FROM item_orders WHERE reference = ?', reference));
  /** Artículos de la tienda pagados con la licencia de un pedido Premium. */
  const ownedItems = owner => all(`SELECT DISTINCT item FROM item_orders JOIN orders USING (reference)
    WHERE owner = ? AND status = 'APPROVED' ORDER BY item`, owner).map(row => row.item);
  const deviceActive = (reference, device) => Boolean(one(
    'SELECT 1 FROM activations WHERE reference = ? AND device = ? AND released IS NULL', reference, device));

  function registerOrder({ requestId, email, offerVersion, snapshot, policyVersion }) {
    const created = now();
    return atomic(() => {
      const old = one('SELECT * FROM orders WHERE request_id = ?', requestId);
      if (old) {
        if (old.email !== email || old.offer_version !== offerVersion || old.expires <= created || old.status === 'APPROVED') {
          return { conflict: true };
        }
        return { order: old };
      }
      const reference = newReference('MICHI-');
      run(`INSERT INTO orders (reference, request_id, email, offer_version, snapshot, policy_version, created, expires)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, reference, requestId, email, offerVersion, JSON.stringify(snapshot),
        policyVersion, created, Math.min(created + 30 * 60 * 1000, Date.parse(snapshot.offer.availableUntil)));
      if (snapshot.offer.kind === 'item') {
        run('INSERT INTO item_orders (reference, owner, item) VALUES (?, ?, ?)', reference, snapshot.owner, snapshot.offer.item);
      }
      return { order: readOrder(reference) };
    });
  }

  function applyPayment(transaction, checksum) {
    return atomic(() => {
      if (checksum && eventSeen(checksum)) return { ignored: true };
      const order = readOrder(transaction.reference);
      if (!order) return { ignored: true };
      const product = JSON.parse(order.snapshot).offer;
      if (transaction.currency !== product.currency || transaction.amount_in_cents !== product.amount || !statuses.has(transaction.status)) {
        return { mismatch: true };
      }

      const current = one('SELECT * FROM transactions WHERE id = ?', transaction.id);
      if (current && current.reference !== order.reference) return { mismatch: true };
      const validChange = !current || current.status === 'PENDING' || (current.status === 'APPROVED' && transaction.status === 'VOIDED');
      if (validChange && current?.status !== transaction.status) {
        run(`INSERT INTO transactions (id, reference, status, updated) VALUES (?, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET status = excluded.status, updated = excluded.updated`,
          transaction.id, order.reference, transaction.status, now());
      }
      if (transaction.method) {
        run(`INSERT INTO transaction_methods (id, method) VALUES (?, ?)
             ON CONFLICT(id) DO UPDATE SET method = excluded.method`, transaction.id, transaction.method);
      }
      const approved = approvedPayment(order.reference);
      const latest = one('SELECT status FROM transactions WHERE reference = ? ORDER BY updated DESC, rowid DESC LIMIT 1', order.reference);
      const status = approved ? 'APPROVED' : latest.status;
      run('UPDATE orders SET status = ?, paid_at = ? WHERE reference = ?',
        status, approved ? (order.paid_at || now()) : null, order.reference);
      if (approved && order.status !== 'APPROVED') queue('order-' + approved.id, 'order', order.reference);
      if (checksum) run('INSERT INTO wompi_events (checksum, processed) VALUES (?, ?)', checksum, now());
      return { order: readOrder(order.reference) };
    });
  }

  /**
   * Premium sin pago: un pedido aprobado a nombre de un correo, con un código único.
   * Del código solo se guarda su huella; el texto viaja una vez en el correo y se borra al enviarlo.
   */
  function grantPremium({ email, offer, seller, policyVersion, note = '', mail = true }) {
    const created = now();
    return atomic(() => {
      const reference = newReference('MICHI-');
      const code = newCode();
      const snapshot = {
        offer: { ...offer, kind: 'code', amount: 0, vat: 0, delivery: 'Descarga y clave de Premium habilitadas con tu código de acceso.' },
        seller, note: String(note).slice(0, 200),
      };
      run(`INSERT INTO orders (reference, request_id, email, offer_version, snapshot, policy_version, created, expires, status, paid_at)
           VALUES (?, ?, ?, 'code', ?, ?, ?, ?, 'APPROVED', ?)`, reference, newReference('code-'), email,
        JSON.stringify(snapshot), policyVersion, created, created, created);
      run('INSERT INTO codes (hash, reference, created) VALUES (?, ?, ?)', codeHash(code), reference, created);
      // Sin proveedor de correo, el código no se guarda en ningún lado: solo se muestra una vez.
      if (mail) queue('code-' + reference, 'code', reference, JSON.stringify({ code }));
      return { order: readOrder(reference), code };
    });
  }

  /** El pedido de un código vigente, o null. El primer canje queda registrado. */
  function redeemCode(text) {
    const code = normalizeCode(text);
    if (!code) return null;
    return atomic(() => {
      const entry = one('SELECT * FROM codes WHERE hash = ?', codeHash(code));
      if (!entry || entry.revoked !== null) return null;
      const order = readOrder(entry.reference);
      if (!order || order.status !== 'APPROVED') return null;
      if (entry.redeemed === null) run('UPDATE codes SET redeemed = ? WHERE hash = ?', now(), entry.hash);
      return order;
    });
  }

  /** Consulta un código sin canjearlo: valid, redeemed, revoked o unknown. */
  function checkCode(text) {
    const code = normalizeCode(text);
    const entry = code ? one('SELECT * FROM codes WHERE hash = ?', codeHash(code)) : null;
    if (!entry) return { state: code ? 'unknown' : 'invalid', code };
    const order = readOrder(entry.reference);
    const state = entry.revoked !== null || order?.status !== 'APPROVED' ? 'revoked' : entry.redeemed !== null ? 'redeemed' : 'valid';
    return { state, code, reference: entry.reference, email: order?.email || '', created: entry.created, redeemed: entry.redeemed, revoked: entry.revoked };
  }

  /** Revoca el código de un pedido: deja de servir para descargar, activar o usar la tienda. */
  function revokeCode(reference) {
    return atomic(() => {
      const changed = run('UPDATE codes SET revoked = ? WHERE reference = ? AND revoked IS NULL', now(), reference).changes > 0;
      if (changed) {
        run("UPDATE orders SET status = 'VOIDED' WHERE reference = ?", reference);
        run('UPDATE activations SET released = ? WHERE reference = ? AND released IS NULL', now(), reference);
        run("UPDATE outbox SET sent_at = ?, details = NULL WHERE reference = ? AND job = 'code' AND sent_at IS NULL", now(), reference);
      }
      return changed;
    });
  }

  function registerTicket({ email, kind, message, policyVersion }) {
    const ticket = newReference('PQR-');
    const created = now();
    return atomic(() => {
      run('INSERT INTO requests (ticket, email, kind, message, policy_version, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?)',
        ticket, email, kind, message, policyVersion, created, created);
      queue('ticket-' + ticket, 'ticket', ticket);
      queue('contact-' + ticket, 'operator', ticket);
      return readTicket(ticket);
    });
  }

  function updateTicket(ticket, status, response) {
    if (!ticketStates.includes(status)) throw new Error('Estado esperado: ' + ticketStates.join(', '));
    return atomic(() => {
      const current = readTicket(ticket);
      if (!current) return false;
      const updated = now();
      run('UPDATE requests SET status = ?, updated = ? WHERE ticket = ?', status, updated, ticket);
      queue(newReference('reply-'), 'ticket', ticket, JSON.stringify({ status, response }));
      return true;
    });
  }

  function takeMail() {
    return atomic(() => {
      const entry = one('SELECT * FROM outbox WHERE sent_at IS NULL AND due <= ? ORDER BY due, rowid LIMIT 1', now());
      if (!entry) return null;
      run('UPDATE outbox SET due = ?, attempts = attempts + 1 WHERE key = ?', now() + 120_000, entry.key);
      return { ...entry, attempts: entry.attempts + 1 };
    });
  }

  /** Activa (o renueva) un equipo para la licencia de un pedido pagado. */
  function activateDevice(reference, device, maxDevices) {
    return atomic(() => {
      const order = readOrder(reference);
      if (!order || order.status !== 'APPROVED' || isItemOrder(reference)) return { refused: 'order' };
      const current = one('SELECT * FROM activations WHERE reference = ? AND device = ?', reference, device);
      if (current && current.released === null) {
        run('UPDATE activations SET last_seen = ? WHERE reference = ? AND device = ?', now(), reference, device);
        return { ok: true, order };
      }
      const { count } = one('SELECT COUNT(*) AS count FROM activations WHERE reference = ? AND released IS NULL', reference);
      if (count >= maxDevices) return { refused: 'limit' };
      run(`INSERT INTO activations (reference, device, first_seen, last_seen) VALUES (?, ?, ?, ?)
           ON CONFLICT(reference, device) DO UPDATE SET last_seen = excluded.last_seen, released = NULL`,
        reference, device, now(), now());
      return { ok: true, order };
    });
  }

  function releaseDevice(reference, device) {
    return run('UPDATE activations SET released = ? WHERE reference = ? AND device = ? AND released IS NULL', now(), reference, device).changes > 0;
  }

  return {
    activateDevice, releaseDevice, isItemOrder, ownedItems, deviceActive,
    activations: reference => all('SELECT device, first_seen, last_seen, released FROM activations WHERE reference = ? ORDER BY first_seen', reference),
    readOrder, readTicket, registerOrder, applyPayment, eventSeen, registerTicket, updateTicket, takeMail, approvedPayment,
    markDownload: reference => run('INSERT OR IGNORE INTO downloads (reference, first_sent) VALUES (?, ?)', reference, now()),
    // El correo de un código lleva el código en claro: al enviarlo, se borra de la cola.
    mailSent: key => run("UPDATE outbox SET sent_at = ?, details = CASE WHEN job = 'code' THEN NULL ELSE details END WHERE key = ?", now(), key),
    grantPremium, redeemCode, revokeCode, checkCode,
    codes: () => all(`SELECT codes.reference, email, codes.created, redeemed, revoked, outbox.sent_at AS emailed
      FROM codes JOIN orders USING (reference) LEFT JOIN outbox ON outbox.key = 'code-' || codes.reference
      ORDER BY codes.created DESC LIMIT 100`),
    mailFailed: (key, attempts) => run('UPDATE outbox SET due = ? WHERE key = ?', now() + Math.min(60, 2 ** attempts) * 60_000, key),
    orders: () => all(`SELECT orders.reference, email, status, created, paid_at, first_sent
      FROM orders LEFT JOIN downloads USING (reference) ORDER BY created DESC LIMIT 100`),
    tickets: () => all('SELECT ticket, email, kind, message, status, created, updated FROM requests ORDER BY created DESC LIMIT 100'),
    pendingMail: () => all('SELECT job, reference, attempts, due FROM outbox WHERE sent_at IS NULL ORDER BY due LIMIT 100'),
    close: () => db.close(),
  };
}

module.exports = { openStore, normalizeCode, codePattern };
