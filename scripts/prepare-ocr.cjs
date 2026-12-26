'use strict';

// Prepara el lector preciso de «Copiar texto»: los dos modelos PaddleOCR v6
// (detección y reconocimiento) que publica RapidOCR en PyPI, con versión y
// SHA-256 fijos, más sus licencias. Se copian a out/installer-ocr y el
// instalador los lleva a resources/ocr.

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');

const root = path.resolve(__dirname, '..');
const version = '3.10.1';
const name = `rapidocr-${version}-py3-none-any.whl`;
const url = `https://files.pythonhosted.org/packages/95/6b/9867b4316ef83931a631470c9a79145a4f1206866085363b012b7bf58c75/${name}`;
const digest = '2ee479ab844a802aaffb22b8dd3ae05b5a5f73094578cfdd533c16bf8431a31d';
const archive = path.join(root, 'out', name);
const destination = path.join(root, 'out', 'installer-ocr');

// Lo que se saca del paquete y su SHA-256 (comprobado en el paquete oficial)
const FILES = {
  'rapidocr/models/PP-OCRv6_det_small.onnx': ['PP-OCRv6_det_small.onnx', '090f04abcd9d9a7498bc4ebf677e4cb9bdce1fe4197ddb7e529f1ef44e1ff94f'],
  'rapidocr/models/PP-OCRv6_rec_small.onnx': ['PP-OCRv6_rec_small.onnx', '6f327246b50388f3c176ae304bd95767ea6dc0c9ae92153ef8cbe210b3c14884'],
  [`rapidocr-${version}.dist-info/licenses/LICENSE`]: ['LICENSE-RapidOCR.txt', null],
  [`rapidocr-${version}.dist-info/licenses/MODEL_LICENSES.md`]: ['MODEL_LICENSES-RapidOCR.md', null],
};

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

function unzip(zip, entries, to) {
  // Windows trae tar.exe, que también abre .zip; en otros sistemas, unzip
  if (process.platform === 'win32') execFileSync('tar.exe', ['-xf', zip, '-C', to, ...entries]);
  else execFileSync('unzip', ['-o', '-q', zip, ...entries, '-d', to]);
}

async function main() {
  fs.mkdirSync(path.dirname(archive), { recursive: true });
  if (!fs.existsSync(archive) || await sha256(archive) !== digest) {
    const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
    if (!response.ok) throw new Error(`No se pudo descargar RapidOCR (${response.status}).`);
    const temporary = `${archive}.${process.pid}.tmp`;
    try {
      await pipeline(response.body, fs.createWriteStream(temporary));
      if (await sha256(temporary) !== digest) throw new Error('La descarga de RapidOCR no coincide con el SHA-256 oficial.');
      fs.renameSync(temporary, archive);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }

  const scratch = path.join(root, 'out', `ocr-extract-${process.pid}`);
  fs.rmSync(scratch, { recursive: true, force: true });
  fs.mkdirSync(scratch, { recursive: true });
  try {
    unzip(archive, Object.keys(FILES), scratch);
    fs.mkdirSync(destination, { recursive: true });
    for (const [entry, [target, sum]] of Object.entries(FILES)) {
      const from = path.join(scratch, ...entry.split('/'));
      if (sum && await sha256(from) !== sum) throw new Error(`${target} no coincide con el SHA-256 esperado.`);
      fs.copyFileSync(from, path.join(destination, target));
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  // ONNX Runtime (MIT) no trae su licencia en el paquete de npm: va la de su versión 1.31.1 en GitHub
  fs.copyFileSync(path.join(root, 'installer', 'onnxruntime-LICENSE.txt'), path.join(destination, 'LICENSE-onnxruntime.txt'));
  fs.copyFileSync(path.join(root, 'installer', 'onnxruntime-ThirdPartyNotices.txt'), path.join(destination, 'ThirdPartyNotices-onnxruntime.txt'));
  console.log(`Lector preciso preparado (PaddleOCR v6 de RapidOCR ${version}).`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
