(() => {
  'use strict';

  if (!['http:', 'https:'].includes(location.protocol)) return;

  const byId = id => document.getElementById(id);
  const setText = (id, value) => { byId(id).textContent = value; };
  const referencePattern = /^MICHI-[a-f0-9]{36}$/;
  const ticketPattern = /^PQR-[a-f0-9]{36}$/;
  const transactionPattern = /^[A-Za-z0-9_-]{8,100}$/;
  const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

  function money(cents) {
    return new Intl.NumberFormat('es-CO', {
      style: 'currency', currency: 'COP', currencyDisplay: 'narrowSymbol',
      minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
      maximumFractionDigits: 2,
    }).format(cents / 100);
  }

  function dateTime(value) {
    return new Intl.DateTimeFormat('es-CO', {
      dateStyle: 'long', timeStyle: 'short', timeZone: 'America/Bogota',
    }).format(new Date(value)) + ' (Colombia)';
  }

  async function api(path, payload) {
    const options = {
      credentials: 'same-origin', cache: 'no-store', headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(12_000),
    };
    if (payload) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(payload);
    }
    let response;
    try { response = await fetch(path, options); }
    catch { throw new Error('Se perdió la conexión. Puedes volver a intentarlo.'); }
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (response.ok && data) return data;
    const error = new Error(data?.error || 'No se pudo completar la consulta. Inténtalo de nuevo.');
    error.status = response.status;
    throw error;
  }

  function showResult(element, message, isError = false) {
    element.textContent = message;
    element.dataset.error = String(isError);
    element.hidden = false;
  }

  async function renderOffer() {
    const state = await api('/api/store').catch(() => null);
    if (!state?.offer || !state.seller) return;
    const { offer, seller, mode } = state;
    const buy = byId('premium-buy');
    const dialog = byId('premium-checkout');
    const form = byId('premium-checkout-form');
    const submit = byId('checkout-submit');
    const alert = byId('checkout-error');
    const sandbox = mode === 'sandbox';
    const fields = form.elements;

    setText('premium-name', offer.name);
    setText('premium-description', offer.description);
    setText('premium-price', money(offer.amount));
    setText('premium-billing', 'COP · Pago único');
    setText('premium-detail', 'Precio total con impuestos incluidos.');
    // Con la venta abierta manda el precio real del servidor: fuera el precio de lanzamiento en euros.
    for (const id of ['premium-launch', 'premium-was']) byId(id)?.setAttribute('hidden', '');
    const comparePrice = byId('compare-premium-price');
    if (comparePrice) comparePrice.textContent = money(offer.amount) + ' COP · pago único';
    setText('premium-status', sandbox ? 'Entorno de pruebas de Wompi' : offer.delivery);
    const list = byId('premium-features');
    list.replaceChildren(...offer.features.map(feature => {
      const item = document.createElement('li');
      item.textContent = feature;
      return item;
    }));

    setText('checkout-product', offer.name);
    setText('checkout-edition', 'Versión ' + offer.version + ' · Pago único' + (sandbox ? ' · Pruebas' : ''));
    setText('checkout-description', offer.description);
    setText('checkout-total', money(offer.amount));
    setText('checkout-seller', seller.name + ' · ' + seller.taxId);
    setText('checkout-tax', 'IVA ' + money(offer.vat) + ' COP');
    setText('checkout-requirements', offer.requirements);
    setText('checkout-validity', dateTime(offer.availableUntil));
    setText('checkout-delivery', offer.delivery);
    setText('checkout-license', offer.license);
    byId('checkout-export').addEventListener('click', () => {
      const terms = new URL('/legal.html#terminos', location.origin);
      const policy = new URL('/legal.html#privacidad', location.origin);
      const file = [
        'Resumen de compra · ' + offer.name + (sandbox ? ' · Pruebas' : ''),
        'Vendedor: ' + seller.name + ' · ' + seller.taxId,
        seller.address + ' · ' + seller.phone + ' · ' + seller.email,
        'Versión: ' + offer.version, offer.description, ...offer.features.map(feature => '• ' + feature),
        'Cantidad: 1. Precio unitario y total: ' + money(offer.amount) + ' COP. Pago único.',
        'IVA incluido: ' + money(offer.vat) + ' COP. Envío digital: $0 COP.',
        'Oferta vigente hasta ' + dateTime(offer.availableUntil),
        'Requisitos: ' + offer.requirements, 'Licencia: ' + offer.license, 'Entrega: ' + offer.delivery,
        'Términos de venta (' + state.policyVersion + '): ' + terms.href, 'Privacidad: ' + policy.href,
      ].join('\n');
      const objectUrl = URL.createObjectURL(new Blob([file], { type: 'text/plain;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = 'resumen-compra-michi-premium.txt';
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
    });

    let requestId;
    let submittedEmail;
    buy.hidden = false;
    buy.addEventListener('click', () => {
      fields.terms.checked = false;
      fields.privacy.checked = false;
      alert.hidden = true;
      dialog.showModal();
    });
    dialog.querySelectorAll('[data-close-checkout]').forEach(control => control.addEventListener('click', () => dialog.close()));
    dialog.addEventListener('cancel', event => {
      if (submit.disabled) event.preventDefault();
    });
    dialog.addEventListener('close', () => buy.focus({ preventScroll: true }));

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled || !form.reportValidity()) return;
      const email = fields.email.value.trim().toLowerCase();
      if (email !== submittedEmail) {
        submittedEmail = email;
        requestId = crypto.randomUUID();
      }
      alert.hidden = true;
      submit.disabled = true;
      submit.textContent = 'Preparando tu pedido…';
      for (const button of dialog.querySelectorAll('[data-close-checkout]')) button.disabled = true;
      let navigating = false;
      try {
        const result = await api('/api/orders', {
          email, acceptedTerms: fields.terms.checked, authorizedData: fields.privacy.checked,
          offer: offer.revision, requestId,
        });
        const url = new URL(result.checkoutUrl);
        if (url.origin !== 'https://checkout.wompi.co' || url.pathname !== '/p/' || url.username || url.password) {
          throw new Error('No se pudo abrir la página de pago.');
        }
        location.assign(url.href);
        navigating = true;
      } catch (error) {
        showResult(alert, error.status === 409 ? 'Vuelve a cargar la página y revisa el total para comenzar una compra.' : error.message, true);
      } finally {
        if (!navigating) {
          submit.disabled = false;
          submit.textContent = 'Continuar a Wompi';
          for (const button of dialog.querySelectorAll('[data-close-checkout]')) button.disabled = false;
        }
      }
    });
  }

  async function renderLegal() {
    const form = byId('support-request');
    const tracking = byId('track-request');
    const result = byId('support-result');
    const trackingResult = byId('track-result');
    const initialTicket = new URL(location.href).searchParams.get('radicado');
    const states = { received: 'Recibido', in_review: 'En revisión', resolved: 'Resuelto' };

    async function checkTicket(ticket) {
      if (!ticketPattern.test(ticket)) {
        showResult(trackingResult, 'Escribe el radicado completo, comenzando por PQR-.', true);
        return;
      }
      try {
        const entry = await api('/api/requests/' + ticket);
        showResult(trackingResult, entry.ticket + ' · ' + states[entry.status] + '. Última actualización el ' + dateTime(entry.updated) + '.');
      } catch (error) { showResult(trackingResult, error.message, true); }
    }

    tracking.addEventListener('submit', async event => {
      event.preventDefault();
      const button = event.submitter;
      if (button) button.disabled = true;
      await checkTicket(tracking.elements.ticket.value.trim());
      if (button) button.disabled = false;
    });
    if (ticketPattern.test(initialTicket || '')) {
      tracking.hidden = false;
      tracking.elements.ticket.value = initialTicket;
      void checkTicket(initialTicket);
    }

    const state = await api('/api/store').catch(() => null);
    const seller = state?.seller;
    if (seller) {
      document.querySelectorAll('[data-seller]').forEach(element => { element.textContent = seller[element.dataset.seller]; });
      document.querySelectorAll('[data-seller-email]').forEach(element => {
        const address = seller[element.dataset.sellerEmail];
        element.textContent = address;
        element.href = 'mailto:' + encodeURIComponent(address);
      });
      setText('legal-retention', seller.retention);
      byId('legal-retention').hidden = false;
      byId('seller-unavailable').hidden = true;
      byId('legal-seller').hidden = false;
    }
    if (!state?.support) return;
    byId('support-unavailable').hidden = true;
    form.hidden = false;
    tracking.hidden = false;
    const fields = form.elements;
    const button = form.querySelector('button[type="submit"]');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (button.disabled || !form.reportValidity()) return;
      button.disabled = true;
      result.hidden = true;
      try {
        const entry = await api('/api/requests', {
          email: fields.email.value, kind: fields.kind.value, message: fields.message.value,
          authorizedData: fields.privacy.checked, policyVersion: state.policyVersion,
        });
        showResult(result, 'Solicitud radicada como ' + entry.ticket + ' el ' + dateTime(entry.created) + '. Guarda este número.');
        tracking.elements.ticket.value = entry.ticket;
        form.reset();
      } catch (error) { showResult(result, error.message, true); }
      finally { button.disabled = false; }
    });
  }

  function renderRedeem() {
    const form = byId('redeem-form');
    const input = byId('redeem-code');
    const button = byId('redeem-submit');
    const result = byId('redeem-result');
    form.addEventListener('submit', async event => {
      event.preventDefault();
      const code = input.value.trim();
      if (code.replace(/[^0-9a-z]/gi, '').length < 12) { showResult(result, 'Escribe el código completo, como aparece en el correo.', true); input.focus(); return; }
      button.disabled = true;
      showResult(result, 'Comprobando tu código…');
      try {
        const { receiptUrl } = await api('/api/codes/redeem', { code });
        showResult(result, 'Código válido. Abriendo tu descarga…');
        if (/^\/pago\/MICHI-[a-f0-9]{36}$/.test(receiptUrl)) location.assign(receiptUrl);
      } catch (error) {
        showResult(result, error.message, true);
        button.disabled = false;
      }
    });
  }

  function renderReceipt() {
    const url = new URL(location.href);
    const reference = url.pathname.startsWith('/pago/') ? url.pathname.slice('/pago/'.length) : '';
    const transaction = url.searchParams.get('id');
    let token = new URLSearchParams(url.hash.slice(1)).get('access');
    if (url.hash) history.replaceState(history.state, '', url.pathname + url.search);
    const message = byId('result-message');
    if (!referencePattern.test(reference)) {
      setText('order-status', 'Abre el enlace de tu pedido');
      showResult(message, 'Puedes abrir el enlace del comprobante que enviamos al correo de compra.', true);
      return;
    }

    const route = '/api/orders/' + reference;
    const refresh = byId('order-refresh');
    const download = byId('order-download');
    const print = byId('order-print');
    const lines = byId('receipt-lines');
    const statuses = {
      PENDING: ['Pago en espera', 'La descarga aparecerá cuando Wompi confirme el pago.'],
      APPROVED: ['Pago confirmado', 'Tu instalador está listo. Guarda el comprobante para futuras consultas.'],
      DECLINED: ['Pago rechazado', 'Revisa el estado del pago en Wompi. Puedes pedir ayuda con la referencia del pedido.'],
      VOIDED: ['Pago anulado', 'Puedes consultar el movimiento con tu emisor o contactar al comercio.'],
      ERROR: ['Pago con error', 'Puedes consultar el pago con la referencia del pedido en el canal de atención.'],
    };
    let timer;
    let polls = 0;
    let knownOrder;
    const hasTransaction = transactionPattern.test(transaction || '');

    function showOrder(order, note) {
      knownOrder = order;
      const item = order.product.kind === 'item';
      const code = order.product.kind === 'code';
      let [title, detail] = statuses[order.status];
      if (code && order.status === 'APPROVED') {
        title = 'Premium listo para ti';
        detail = 'Descarga el instalador Premium, o pega la clave en Casa › Premium si ya tienes Michi gratis.';
      }
      if (code && order.status === 'VOIDED') [title, detail] = ['Código revocado', 'Este código ya no está activo. Escríbenos con la referencia si crees que es un error.'];
      if (item && order.status === 'PENDING') detail = 'Tu artículo se activará solo en Michi cuando Wompi confirme el pago.';
      if (item && order.status === 'APPROVED') detail = 'Tu artículo ya está en Michi › Casa › Tienda. Guarda el comprobante para futuras consultas.';
      setText('order-status', title);
      const sandbox = order.mode === 'sandbox' ? 'Entorno de pruebas de Wompi. ' : '';
      showResult(message, sandbox + (note || detail), Boolean(note));
      setText('order-reference', order.reference);
      setText('order-seller', order.seller ? order.seller.name + ' · ' + order.seller.taxId : 'Michi');
      setText('order-product', order.product.name + (order.product.version ? ' · ' + order.product.version : ''));
      setText('order-date', dateTime(order.paidAt || order.created));
      setText('order-total', code ? 'Sin costo · código de acceso' : money(order.product.amount) + ' COP · Pago único');
      setText('order-tax', money(order.product.vat) + ' COP');
      byId('order-tax').hidden = byId('order-tax').previousElementSibling.hidden = code;
      byId('order-terms').hidden = byId('order-terms').previousElementSibling.hidden = code;
      if (code) document.querySelector('#order-page h1').textContent = 'Tu Michi Premium';
      setText('order-payment', order.payment?.method || '');
      byId('order-payment').hidden = byId('order-payment-label').hidden = !order.payment?.method;
      setText('order-delivery', order.product.delivery);
      setText('order-terms', order.terms);
      // La licencia se pega en Michi › Casa › Premium (sirve en hasta 3 equipos).
      setText('order-license', order.license || '');
      byId('order-license').hidden = byId('order-license-label').hidden = !(order.status === 'APPROVED' && order.license);
      lines.hidden = false;
      download.hidden = order.status !== 'APPROVED' || order.download !== route + '/download';
      if (download.hidden) download.removeAttribute('href');
      else download.href = order.download;
      print.hidden = order.status !== 'APPROVED';
      // Un pedido en espera se puede pagar desde aquí (Wompi solo acepta su propio checkout).
      const pay = byId('order-pay');
      const checkout = typeof order.checkout === 'string' && order.checkout.startsWith('https://checkout.wompi.co/p/') ? order.checkout : '';
      pay.hidden = order.status !== 'PENDING' || !checkout;
      if (pay.hidden) pay.removeAttribute('href');
      else pay.href = checkout;
      refresh.hidden = order.status !== 'PENDING';
      if (order.status === 'PENDING' && polls < 15) {
        timer = setTimeout(() => { polls++; void update(false); }, 6000);
      }
    }

    async function update(checkGateway) {
      if (refresh.disabled) return;
      clearTimeout(timer);
      refresh.disabled = true;
      try {
        if (token) {
          if (!tokenPattern.test(token)) throw new Error('El enlace de acceso no es válido.');
          await api(route + '/access', { token });
          token = null;
        }
        const current = await api(route);
        if (checkGateway && hasTransaction && current.status !== 'APPROVED') {
          try {
            const confirmed = await api(route + '/reconcile', { id: transaction });
            showOrder(confirmed);
          } catch (error) { showOrder(current, error.message); }
        } else showOrder(current);
      } catch (error) {
        setText('order-status', knownOrder ? 'Estado temporalmente indisponible' : 'Consulta de pedido');
        showResult(message, error.message, true);
        refresh.hidden = error.status === 404;
        download.hidden = true;
        download.removeAttribute('href');
        print.hidden = true;
        byId('order-pay').hidden = true;
      } finally { refresh.disabled = false; }
    }

    refresh.addEventListener('click', () => { polls = 0; void update(true); });
    print.addEventListener('click', () => window.print());
    void update(true);
  }

  if (byId('premium-card')) void renderOffer();
  if (byId('support-request')) void renderLegal();
  if (byId('order-page')) renderReceipt();
  if (byId('redeem-page')) renderRedeem();
})();
