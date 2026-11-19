// Only Windows' reported battery data is presented; missing estimates stay blank.
export function formatBatteryDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const minutes = Math.max(1, Math.round(seconds / 60));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h${minutes % 60 ? ` ${minutes % 60} min` : ''}` : `${minutes} min`;
}

export function batteryPresentation(battery = {}) {
  if (battery.available === false || !Number.isFinite(battery.level)) {
    return { available: false, kind: 'unknown', fraction: 0, percent: null, charging: false, caption: 'Batería', note: 'Sin datos de Windows', estimate: '—', estimateLabel: 'ESTIMACIÓN', detail: 'Windows no ha informado el nivel de batería.', accessible: 'Batería: sin datos de Windows' };
  }
  const fraction = Math.max(0, Math.min(1, battery.level));
  const percent = Math.round(fraction * 100);
  const charging = battery.charging === true;
  const full = charging && percent >= 100;
  const kind = full ? 'full' : charging ? 'charging' : fraction <= .1 ? 'critical' : fraction <= .2 ? 'low' : 'ok';
  const estimate = full ? null : formatBatteryDuration(charging ? battery.chargingTime : battery.dischargingTime);
  const caption = full ? 'En corriente' : charging ? 'Cargando' : kind === 'critical' ? 'Carga crítica' : kind === 'low' ? 'Batería baja' : 'Batería';
  const note = full ? 'Carga completa' : estimate ? `${charging ? 'Llena en' : 'Quedan'} ${estimate}` : charging ? 'Conectada a la red' : 'Con batería';
  return {
    available: true, kind, fraction, percent, charging, caption, note,
    estimate: full ? 'Completa' : estimate || '—', estimateLabel: full ? 'ALIMENTACIÓN' : charging ? 'HASTA EL 100 %' : 'AUTONOMÍA',
    detail: full ? 'El equipo está conectado a la corriente.' : estimate ? 'Tiempo estimado por Windows. Puede variar con el uso.' : 'Windows aún no informa el tiempo restante.',
    accessible: `Batería: ${percent} %. ${caption}. ${note}${estimate ? '. Tiempo estimado por Windows.' : '.'}`,
  };
}
