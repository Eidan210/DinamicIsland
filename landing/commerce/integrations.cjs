'use strict';

const { createHash, createHmac, timingSafeEqual } = require('node:crypto');
const { issueLicense } = require('../../main/license-core');

const transactionIdPattern = /^[A-Za-z0-9_-]{8,100}$/;
const orderReferencePattern = /^MICHI-[a-f0-9]{36}$/;
const hash = value => createHash('sha256').update(value).digest('hex');
const money = cents => new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP' }).format(cents / 100);
const methods = { CARD: 'Tarjeta', PSE: 'PSE', NEQUI: 'Nequi', BANCOLOMBIA_TRANSFER: 'Transferencia Bancolombia',
  BANCOLOMBIA_COLLECT: 'Corresponsal Bancolombia', DAVIPLATA: 'DaviPlata', BANCOLOMBIA_BNPL: 'Compra y Paga Después' };

function paymentSummary(payment) {
  if (!payment) return null;
  return { id: payment.id, method: methods[payment.method] || payment.method || 'Wompi' };
}

function sameToken(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string') return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function accessToken(secret, reference) {
  return createHmac('sha256', secret).update('michi-order:' + reference).digest('base64url');
}

function checkoutUrl(config, order) {
  const product = JSON.parse(order.snapshot).offer;
  const expires = new Date(order.expires).toISOString();
  const redirect = new URL('/pago/' + order.reference, config.origin);
  const url = new URL('https://checkout.wompi.co/p/');
  url.search = new URLSearchParams({
    'public-key': config.wompi.publicKey, currency: product.currency,
    'amount-in-cents': String(product.amount), reference: order.reference, 'redirect-url': redirect.href,
    'expiration-time': expires,
    'signature:integrity': hash(order.reference + product.amount + product.currency + expires + config.wompi.integrity),
  });
  if (product.vat) url.searchParams.set('tax-in-cents:vat', String(product.vat));
  return url.href;
}

function signedEvent(gateway, payload, header) {
  const { event, environment, data, timestamp, signature } = payload || {};
  if (environment !== gateway.environment || !Number.isSafeInteger(timestamp) || timestamp < 1
    || !data || typeof event !== 'string' || !Array.isArray(signature?.properties)
    || signature.properties.length < 1 || signature.properties.length > 15) return null;
  const checksum = typeof signature.checksum === 'string' ? signature.checksum.toLowerCase() : '';
  const incoming = typeof header === 'string' ? header.toLowerCase() : '';
  if ((incoming && checksum && !sameToken(incoming, checksum)) || !/^[a-f0-9]{64}$/.test(incoming || checksum)) return null;

  const values = [];
  for (const property of signature.properties) {
    if (typeof property !== 'string' || !/^[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*){0,4}$/i.test(property)) return null;
    let value = data;
    for (const segment of property.split('.')) {
      value = value && typeof value === 'object' && Object.hasOwn(value, segment) ? value[segment] : undefined;
    }
    if (!['string', 'number', 'boolean'].includes(typeof value)) return null;
    values.push(String(value));
  }
  const calculated = hash(values.join('') + timestamp + gateway.events);
  if (!sameToken(incoming || checksum, calculated)) return null;
  if (event !== 'transaction.updated') return { ignore: true };
  const id = data.transaction?.id;
  if (!signature.properties.includes('transaction.id') || !transactionIdPattern.test(id || '')) return null;
  return { id, checksum: calculated };
}

async function queryTransaction(config, id, fetchRequest = fetch) {
  if (!transactionIdPattern.test(id || '')) return null;
  const response = await fetchRequest(new URL('transactions/' + encodeURIComponent(id), config.wompi.base), {
    redirect: 'error', signal: AbortSignal.timeout(8_000),
    headers: { Authorization: 'Bearer ' + config.wompi.privateKey, Accept: 'application/json' },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('No se pudo verificar la transacción en Wompi.');
  const { data } = await response.json();
  if (!data || data.id !== id || typeof data.reference !== 'string') throw new Error('Wompi devolvió una transacción inválida.');
  const method = typeof data.payment_method_type === 'string' && /^[A-Z][A-Z0-9_]{1,39}$/.test(data.payment_method_type)
    ? data.payment_method_type : null;
  return { id, reference: data.reference, currency: data.currency, amount_in_cents: data.amount_in_cents, status: data.status, method };
}

function orderDetails(config, order) {
  const snapshot = JSON.parse(order.snapshot);
  const url = new URL('/pago/' + order.reference, config.origin);
  url.hash = 'access=' + accessToken(config.secret, order.reference);
  return { ...snapshot, url: url.href };
}

function codeMail(config, db, job) {
  const order = db.readOrder(job.reference);
  const code = job.details ? JSON.parse(job.details).code : '';
  if (!order || order.status !== 'APPROVED' || !code) return null;
  const { offer, url } = orderDetails(config, order);
  const redeem = new URL('/canjear', config.origin).href;
  const safe = value => String(value).replace(/[&<>"']/g, char => '&#' + char.charCodeAt(0) + ';');
  const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Arial,sans-serif";
  const html = '<!doctype html><html lang="es"><body style="margin:0;padding:32px 16px;background:#f5f5f7;' + font + ';color:#1d1d1f">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center">'
    + '<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:22px;padding:36px 32px" cellpadding="0" cellspacing="0"><tr><td>'
    + '<p style="margin:0;color:#b04a29;font-weight:600;font-size:15px">' + safe(offer.name) + '</p>'
    + '<h1 style="margin:6px 0 10px;font-size:28px;line-height:1.15;letter-spacing:-.02em">Tu código está listo.</h1>'
    + '<p style="margin:0 0 22px;color:#6e6e73;font-size:15px;line-height:1.5">Úsalo para descargar el instalador Premium o para activar Premium en Michi gratis.</p>'
    + '<p style="margin:0 0 24px;padding:18px;border-radius:14px;background:#f5f5f7;text-align:center;font:600 22px/1.2 ui-monospace,Menlo,Consolas,monospace;letter-spacing:.08em">' + safe(code) + '</p>'
    + '<p style="margin:0 0 26px;text-align:center"><a href="' + safe(redeem) + '" style="display:inline-block;padding:12px 26px;border-radius:999px;background:#1d1d1f;color:#fff;text-decoration:none;font-weight:600;font-size:15px">Canjear y descargar</a></p>'
    + '<p style="margin:0 0 6px;font-size:14px;line-height:1.5"><strong>¿Ya tienes Michi gratis?</strong> Abre Casa › Premium, pega el código y toca Activar.</p>'
    + '<p style="margin:0 0 22px;font-size:14px;line-height:1.5;color:#6e6e73">Sirve en hasta 3 equipos. No lo compartas: quien lo tenga puede activar Premium.</p>'
    + '<p style="margin:0;padding-top:18px;border-top:1px solid #e5e5ea;font-size:12px;line-height:1.5;color:#86868b">'
    + '<a href="' + safe(url) + '" style="color:#86868b">Enlace privado a tu descarga</a> · Referencia ' + safe(order.reference) + '</p>'
    + '</td></tr></table></td></tr></table></body></html>';
  return {
    to: order.email, subject: 'Tu código de ' + offer.name, html,
    text: [
      'Hola,', '',
      'Este es tu código único de ' + offer.name + ':', '', '    ' + code, '',
      'Dos formas de usarlo:',
      '1. Descarga el instalador Premium: abre ' + redeem + ' y escribe el código.',
      '2. Si ya tienes Michi gratis: abre Casa › Premium, pega el código y toca Activar.', '',
      'Sirve en hasta 3 equipos. No lo compartas: quien lo tenga puede activar Premium.',
      'Enlace privado directo a tu descarga: ' + url,
      ...(config.licenseKey ? ['', 'Clave de licencia (también sirve en Casa › Premium):',
        issueLicense({ reference: order.reference, email: order.email, paidAt: order.paid_at }, config.licenseKey)] : []),
      '', 'Referencia: ' + order.reference,
    ].join('\n'),
  };
}

function mailContent(config, db, job) {
  if (job.job === 'code') return codeMail(config, db, job);
  if (job.job === 'order') {
    const order = db.readOrder(job.reference);
    if (!order || order.status !== 'APPROVED') return null;
    const { offer, seller, url } = orderDetails(config, order);
    const payment = paymentSummary(db.approvedPayment(order.reference));
    if (offer.kind === 'item') return {
      to: order.email, subject: 'Compra confirmada · ' + offer.name + ' · ' + order.reference,
      text: [
        'Pedido ' + order.reference, 'Vendedor: ' + seller.name + ' · ' + seller.taxId,
        'Fecha del pedido: ' + new Date(order.created).toISOString(),
        'Confirmación del pago: ' + new Date(order.paid_at).toISOString(),
        'Artículo de la tienda de Michi: ' + offer.name, offer.description,
        'Cantidad: 1. Pago único. Total: ' + money(offer.amount) + ' COP. IVA incluido: ' + money(offer.vat) + ' COP.',
        payment ? 'Pago: ' + payment.method + ' vía Wompi · Transacción ' + payment.id : 'Pasarela: Wompi',
        'Uso: ' + offer.license, 'Entrega: ' + offer.delivery,
        'Comprobante privado: ' + url,
        'Atención: ' + seller.email + ' · ' + seller.phone,
        'Condiciones aceptadas: ' + order.policy_version + ' · ' + config.origin + '/legal.html#terminos',
      ].filter(Boolean).join('\n'),
    };
    return {
      to: order.email, subject: 'Pedido confirmado · ' + order.reference,
      text: [
        'Pedido ' + order.reference, 'Vendedor: ' + seller.name + ' · ' + seller.taxId,
        'Fecha del pedido: ' + new Date(order.created).toISOString(),
        'Confirmación del pago: ' + new Date(order.paid_at).toISOString(),
        'Producto: ' + offer.name + ' · versión ' + offer.version, offer.description,
        'Cantidad: 1. Pago único. Total: ' + money(offer.amount) + ' COP. IVA incluido: ' + money(offer.vat) + ' COP.',
        payment ? 'Pago: ' + payment.method + ' vía Wompi · Transacción ' + payment.id : 'Pasarela: Wompi',
        'Envío digital: $0 COP.',
        'Licencia: ' + offer.license, 'Entrega: ' + offer.delivery,
        'Comprobante y descarga privada: ' + url,
        ...(config.licenseKey ? ['Clave de licencia (pégala en Michi › Casa › Premium; sirve en hasta 3 equipos):',
          issueLicense({ reference: order.reference, email: order.email, paidAt: order.paid_at }, config.licenseKey)] : []),
        'Atención: ' + seller.email + ' · ' + seller.phone,
        'Condiciones aceptadas: ' + order.policy_version + ' · ' + config.origin + '/legal.html#terminos',
      ].join('\n'),
    };
  }

  const ticket = db.readTicket(job.reference);
  if (!ticket || !config.seller) return null;
  const url = new URL('/legal.html', config.origin);
  url.searchParams.set('radicado', ticket.ticket);
  url.hash = 'atencion';
  if (job.job === 'operator') return {
    to: config.seller.email, subject: 'Nueva solicitud · ' + ticket.ticket,
    text: 'Nueva solicitud ' + ticket.ticket + '. Consulta el contenido en el panel local con npm run landing:admin -- solicitudes.',
  };
  const update = job.details ? JSON.parse(job.details) : null;
  return {
    to: ticket.email, subject: (update ? 'Actualización' : 'Radicado recibido') + ' · ' + ticket.ticket,
    text: [
      'Radicado: ' + ticket.ticket, 'Recepción: ' + new Date(ticket.created).toISOString(),
      update?.response || '',
      'Consulta el estado en ' + url.href, 'Atención: ' + config.seller.email,
    ].filter(Boolean).join('\n'),
  };
}

function createMailer(config, db, fetchRequest = fetch, reportError = console.warn) {
  let running = false;
  return async function deliver() {
    if (!config.mailReady || running) return;
    running = true;
    try {
      for (let sent = 0; sent < 5; sent++) {
        const job = db.takeMail();
        if (!job) return;
        try {
          const content = mailContent(config, db, job);
          if (content) {
            const response = await fetchRequest('https://api.resend.com/emails', {
              method: 'POST', signal: AbortSignal.timeout(8_000), redirect: 'error',
              headers: {
                Authorization: 'Bearer ' + config.mail.key, 'Content-Type': 'application/json', 'Idempotency-Key': job.key,
              },
              body: JSON.stringify({ from: config.mail.from, ...content, to: [content.to] }),
            });
            if (!response.ok) throw new Error('Respuesta de correo: ' + response.status);
          }
          db.mailSent(job.key);
        } catch {
          db.mailFailed(job.key, job.attempts);
          reportError('[landing] Un correo sigue pendiente. Consulta el estado con landing:admin.');
        }
      }
    } finally { running = false; }
  };
}

module.exports = { mailContent, accessToken, sameToken, checkoutUrl, signedEvent, queryTransaction, createMailer, paymentSummary, orderReferencePattern, transactionIdPattern };
