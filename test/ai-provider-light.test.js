const test = require('node:test');
const assert = require('node:assert/strict');

test('la luz sigue al proveedor sin reiniciarse y conserva el color bajo un permiso', async () => {
  const element = () => ({ dataset: {}, style: { values: new Map(), setProperty(key, value) { this.values.set(key, value); } }, querySelector: () => null });
  const lightEl = element(), spillEl = element();
  global.document = {
    documentElement: { dataset: { reduceMotion: 'true' } },
    getElementById: id => id === 'island-light' ? lightEl : id === 'island-spill' ? spillEl : null,
  };
  const light = await import('../renderer/modules/light.js');
  const { state } = await import('../renderer/modules/state.js');
  state.settings = { light: true, lightSpill: true, musicActivity: false };
  state.ai = { sessions: [], pending: [] };
  light.initLight();
  state.ai.sessions = [{ source: 'claude', status: 'working' }];
  const first = light.testLight('agentWorking');
  assert.equal(light.getCurrentLight().color, '#e99560');
  state.ai.sessions = [{ source: 'agy', status: 'working' }];
  assert.equal(light.testLight('agentWorking'), first, 'cambiar el proveedor mantiene el efecto activo');
  assert.equal(light.getCurrentLight().color, '#669dff');
  assert.equal(lightEl.style.values.get('--light-color'), '#669dff');
  assert.equal(spillEl.style.values.get('--agent-color'), '#669dff');
  light.testLight('permission');
  state.ai.sessions = [{ source: 'claude', status: 'working' }];
  light.testLight('agentWorking');
  assert.equal(light.getCurrentLight().name, 'permission');
  assert.equal(light.getCurrentLight().color, '#F59E0B');
  light.stopLightByName('permission');
  assert.equal(light.getCurrentLight().name, 'agentWorking');
  assert.equal(light.getCurrentLight().color, '#e99560');
  light.testLight('music');
  light.stopLightByName('agentWorking');
  assert.equal(light.getCurrentLight().name, 'music');
  light.stopLightByName('music');

  for (const [provider, color] of [['claude', '#e99560'], ['gemini', '#669dff']]) {
    state.chat.provider = provider;
    light.testLight('aiWorking');
    assert.equal(light.getCurrentLight().color, color);
    assert.equal(spillEl.style.values.get('--agent-color'), color);
  }
  light.stopLightByName('aiWorking');
  assert.equal(light.getCurrentLight(), null);
});

test('el contorno queda dentro de la cápsula y admite las esquinas planas de attached', async () => {
  const { roundedOutline } = await import('../renderer/modules/light-outline.js');
  assert.equal(roundedOutline(0, 0, []), '');
  const capsule = roundedOutline(140, 30, Array(4).fill('999px'));
  assert.ok(capsule.startsWith('M 15 1.25 H 125 A 13.75 13.75'));
  assert.ok(capsule.includes('138.75 15'));
  assert.ok(capsule.includes('125 28.75'));
  assert.ok(capsule.endsWith('Z'));
  const attached = roundedOutline(280, 40, ['0px', '0px', '20px', '20px']);
  assert.ok(attached.startsWith('M 1.25 1.25 H 278.75 A 0 0'));
  assert.ok(attached.includes('A 18.75 18.75'));
  assert.doesNotMatch(attached, /NaN|Infinity/);
});

test('notchOutline dibuja un contorno abierto arriba continuo con las orejas cóncavas', async () => {
  const { notchOutline } = await import('../renderer/modules/light-outline.js');
  assert.equal(notchOutline(0, 0, []), '');
  const activity = notchOutline(308, 40, ['0px', '0px', '17px', '17px'], 0.7, 12);
  assert.ok(activity.startsWith('M 0.7 12'));
  assert.ok(activity.includes('A 16.3 16.3 0 0 0'));
  assert.ok(activity.endsWith('V 12'));
  assert.ok(!activity.endsWith('Z'));
  assert.doesNotMatch(activity, /NaN|Infinity/);
});
