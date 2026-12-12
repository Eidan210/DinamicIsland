(() => {
  'use strict';

  // Panel local de códigos Premium. Todo el DOM se arma con textContent: la página corre con Trusted Types estrictos.
  const byId = id => document.getElementById(id);
  const fromHash = new URLSearchParams(location.hash.slice(1)).get('llave');
  if (fromHash) {
    try { sessionStorage.setItem('michi-codes-key', fromHash); } catch {}
    history.replaceState(null, '', location.pathname);
  }
  let key = fromHash;
  try { key = key || sessionStorage.getItem('michi-codes-key'); } catch {}

  const when = value => value ? new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Bogota' }).format(new Date(value)) : '';
  const show = (element, message, isError = false) => { element.textContent = message; element.dataset.error = String(isError); element.hidden = !message; };

  async function api(path, payload) {
    const options = { cache: 'no-store', headers: { Accept: 'application/json', Authorization: 'Bearer ' + key } };
    if (payload) { options.method = 'POST'; options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(payload); }
    const response = await fetch(path, options);
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
    if (!response.ok) throw Object.assign(new Error(data?.error || 'No se pudo completar.'), { status: response.status });
    return data;
  }

  const states = {
    valid: ['Válido', 'Listo para canjear en /canjear o en Casa › Premium.'],
    redeemed: ['Válido, ya canjeado', 'Sigue sirviendo en hasta 3 equipos.'],
    revoked: ['Revocado', 'Ya no abre la descarga ni activa equipos.'],
    unknown: ['No existe', 'Revisa que esté bien escrito.'],
  };

  function check(label, ok, good, bad) {
    const item = byId(label);
    item.textContent = ok ? good : bad;
    item.dataset.ok = String(ok);
  }

  async function refresh() {
    const data = await api('/api/admin/codes');
    check('check-license', data.ready.license, 'Licencias listas', 'Falta la clave de licencias');
    check('check-installer', data.ready.installer, 'Instalador Premium listo', 'Falta el instalador Premium');
    check('check-mail', true, data.mail ? 'Correo automático activo' : 'Sin correo: gratis', '');
    byId('codes-checks').hidden = false;
    const list = byId('codes-list');
    list.replaceChildren(...data.codes.map(entry => {
      const item = document.createElement('li');
      const info = document.createElement('div');
      const email = document.createElement('strong');
      email.textContent = entry.email;
      const meta = document.createElement('span');
      const state = entry.revoked ? 'Revocado' : entry.redeemed ? 'Canjeado el ' + when(entry.redeemed) : 'Sin canjear';
      meta.textContent = 'Creado el ' + when(entry.created) + ' · ' + state;
      info.append(email, meta);
      item.append(info);
      item.dataset.state = entry.revoked ? 'revoked' : entry.redeemed ? 'redeemed' : 'valid';
      if (!entry.revoked) {
        const revoke = document.createElement('button');
        revoke.type = 'button';
        revoke.className = 'btn-outline codes-revoke';
        revoke.textContent = 'Revocar';
        revoke.addEventListener('click', async () => {
          if (!confirm('¿Revocar el código de ' + entry.email + '? Dejará de servir.')) return;
          revoke.disabled = true;
          try { await api('/api/admin/codes/revoke', { reference: entry.reference }); await refresh(); }
          catch (error) { revoke.disabled = false; alert(error.message); }
        });
        item.append(revoke);
      }
      return item;
    }));
    byId('codes-empty').hidden = data.codes.length > 0;
  }

  async function verify(code) {
    const verdict = byId('codes-verdict');
    try {
      const result = await api('/api/admin/codes/check', { code });
      const [title, detail] = states[result.state];
      byId('codes-verdict-title').textContent = title;
      byId('codes-verdict-detail').textContent = result.email ? detail + ' Correo: ' + result.email + '.' : detail;
      verdict.dataset.state = result.state;
    } catch (error) {
      byId('codes-verdict-title').textContent = 'Revisa el código';
      byId('codes-verdict-detail').textContent = error.message;
      verdict.dataset.state = 'unknown';
    }
    verdict.hidden = false;
  }

  byId('codes-create').addEventListener('submit', async event => {
    event.preventDefault();
    const result = byId('codes-create-result');
    const button = event.submitter;
    button.disabled = true;
    try {
      const created = await api('/api/admin/codes', { email: byId('codes-email').value, note: byId('codes-note').value });
      byId('codes-new-code').textContent = created.code;
      byId('codes-new').hidden = false;
      show(result, created.emailed ? 'También salió por correo.' : '');
      await refresh();
    } catch (error) { show(result, error.message, true); }
    finally { button.disabled = false; }
  });
  byId('codes-copy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(byId('codes-new-code').textContent); byId('codes-copy').textContent = 'Copiado'; }
    catch { byId('codes-copy').textContent = 'Selecciónalo y cópialo'; }
  });
  byId('codes-test').addEventListener('click', () => {
    byId('codes-check-input').value = byId('codes-new-code').textContent;
    void verify(byId('codes-new-code').textContent);
  });
  byId('codes-check').addEventListener('submit', event => {
    event.preventDefault();
    void verify(byId('codes-check-input').value);
  });

  refresh().then(() => {
    for (const id of ['codes-create-card', 'codes-check-card', 'codes-list-card']) byId(id).hidden = false;
  }).catch(() => { byId('codes-locked').hidden = false; });
})();
