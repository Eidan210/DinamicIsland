'use strict';

// Descarga de los modelos de voz: solo queda la carpeta final si llegó entera y con su huella.

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const speech = require('../main/speech-models');

function fixture(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'michi-voz-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const source = path.join(dir, 'origen', 'modelo-x');
  fs.mkdirSync(path.join(source, 'test_wavs'), { recursive: true });
  fs.writeFileSync(path.join(source, 'encoder.onnx'), 'x'.repeat(5000));
  fs.writeFileSync(path.join(source, 'tokens.txt'), 'a 1');
  fs.writeFileSync(path.join(source, 'README.md'), 'licencia');
  fs.writeFileSync(path.join(source, 'encoder.fp32.onnx'), 'pesado');
  fs.writeFileSync(path.join(source, 'test_wavs', '0.wav'), 'audio');
  const archive = path.join(dir, 'modelo-x.tar.bz2');
  execFileSync(speech.tarCommand(), ['-cjf', archive, '-C', path.join(dir, 'origen'), 'modelo-x']);
  const data = fs.readFileSync(archive);
  const model = { folder: 'modelo-x', url: 'https://github.com/x', sha256: crypto.createHash('sha256').update(data).digest('hex'),
    bytes: data.length, unpackedBytes: 6000, files: [['encoder.onnx', 4000], ['tokens.txt', 1]] };
  const download = async (_url, file, { onProgress }) => { fs.writeFileSync(file, data); onProgress(data.length / 2); onProgress(data.length); return model.sha256; };
  return { base: path.join(dir, 'models'), model, download };
}

test('instala el modelo completo, sin los archivos que no se usan', async (t) => {
  const { base, model, download } = fixture(t);
  const steps = [];
  const folder = await speech.install(model, base, { download, onProgress: step => steps.push(`${step.phase} ${step.percent}`) });
  assert.equal(folder, path.join(base, 'modelo-x'));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['README.md', 'encoder.onnx', 'tokens.txt']);
  assert.deepEqual(fs.readdirSync(base), ['modelo-x'], 'no quedan restos de la descarga');
  assert.deepEqual(steps, ['download 50', 'download 100', 'extract 100']);
  await speech.install(model, base, { download: () => assert.fail('ya estaba: no se descarga otra vez') });
});

test('con otra huella, sin red o incompleto no deja nada a medias', async (t) => {
  const { base, model, download } = fixture(t);
  await assert.rejects(speech.install({ ...model, sha256: 'otra' }, base, { download }), /dañado/);
  await assert.rejects(speech.install(model, base, { download: async () => { throw new Error('La descarga se cortó.'); } }), /se cortó/);
  await assert.rejects(speech.install({ ...model, files: [['decoder.onnx', 10]] }, base, { download }), /no trae el modelo/);
  assert.deepEqual(fs.readdirSync(base), []);
  await assert.rejects(speech.install({ ...model, unpackedBytes: 1e18 }, base, { download }), /GB libres/);
});

test('solo descarga por HTTPS y desde GitHub', async () => {
  for (const url of ['http://github.com/a', 'https://github.com.malo.co/a', 'https://huggingface.co/a']) {
    await assert.rejects(speech._internal.fetchTo(url, path.join(os.tmpdir(), 'nada')), /no permitida/);
  }
  for (const model of Object.values(speech.MODELS)) {
    assert.match(model.url, /^https:\/\/github\.com\/k2-fsa\/sherpa-onnx\/releases\//);
    assert.match(model.sha256, /^[0-9a-f]{64}$/);
  }
});

test('idiomas del dictado preciso', () => {
  for (const code of ['es', 'es-CO', 'EN', 'auto', '', undefined]) assert.equal(speech.speaksLanguage(code), true, String(code));
  for (const code of ['ja', 'zh-Hans', 'ko']) assert.equal(speech.speaksLanguage(code), false, code);
});
