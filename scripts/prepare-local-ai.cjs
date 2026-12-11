'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');

const root = path.resolve(__dirname, '..');
const version = 'b12758';
// Paquete Vulkan: usa la tarjeta gráfica (NVIDIA, AMD o Intel) y, si no hay una
// compatible, las mismas bibliotecas de procesador que el paquete solo CPU.
const name = `llama-${version}-bin-win-vulkan-x64.zip`;
const digest = '45902f11e019fa8fc1acc9a815cc230a1a590fd2f64109124550bbb969585123';
const archive = path.join(root, 'out', name);
const destination = path.join(root, 'out', 'installer-local-ai');

async function sha256(file) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

async function main() {
  fs.mkdirSync(path.dirname(archive), { recursive: true });
  if (!fs.existsSync(archive) || await sha256(archive) !== digest) {
    const response = await fetch(`https://github.com/ggml-org/llama.cpp/releases/download/${version}/${name}`, {
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) throw new Error(`No se pudo descargar llama.cpp (${response.status}).`);
    const temporary = `${archive}.${process.pid}.tmp`;
    try {
      await pipeline(response.body, fs.createWriteStream(temporary));
      if (await sha256(temporary) !== digest) throw new Error('La descarga de llama.cpp no coincide con el SHA-256 oficial.');
      fs.renameSync(temporary, archive);
    } finally {
      fs.rmSync(temporary, { force: true });
    }
  }

  const files = execFileSync('tar.exe', ['-tf', archive], { encoding: 'utf8' }).split(/\r?\n/)
    .filter(file => /^(?:ggml(?:-base|-vulkan|-cpu-[\w-]+)?\.dll|libomp\.dll|llama(?:-common|-server-impl)?\.dll|mtmd\.dll|llama-server\.exe|LICENSE-LLVM-OpenMP)$/.test(file));
  if (!files.includes('llama-server.exe')) throw new Error('El paquete oficial no contiene llama-server.exe.');
  fs.mkdirSync(destination, { recursive: true });
  execFileSync('tar.exe', ['-xf', archive, '-C', destination, ...files]);
  fs.copyFileSync(path.join(root, 'installer', 'llama-cpp-LICENSE.txt'), path.join(destination, 'LICENSE-llama.cpp.txt'));
  console.log(`Motor de IA local preparado (${version}).`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
