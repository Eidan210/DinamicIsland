'use strict';
// Recibe del proceso principal las líneas ya limpias y las pinta como texto (nunca HTML).
window.setCaptions = (payload) => {
  const box = document.getElementById('captions');
  const lines = Array.isArray(payload?.lines) ? payload.lines.slice(-2) : [];
  box.replaceChildren(...lines.map((line, index) => {
    const row = document.createElement('div');
    row.className = index < lines.length - 1 ? 'line old' : 'line';
    row.textContent = String(line?.text || '');
    if (line?.original && payload.showOriginal) {
      const original = document.createElement('small');
      original.textContent = String(line.original);
      row.append(original);
    }
    return row;
  }));
};
