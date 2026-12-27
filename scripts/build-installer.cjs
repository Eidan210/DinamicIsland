'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const { createReadStream, createWriteStream } = fs;
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pipeline } = require('node:stream/promises');
const { build, version } = require('../package.json');
const { wpfResources } = require('./recursos-wpf.cjs');

const root = path.resolve(__dirname, '..');
const premium = process.argv.includes('--premium');
const engine = path.join(root, 'out', premium ? 'installer-engine-premium' : 'installer-engine');
const release = premium ? path.join(root, 'out', 'installer-release', 'premium') : path.join(root, 'out', 'installer-release');
const sources = path.join(root, 'installer');
const artifactTemplate = premium ? 'Michi-Premium-Setup-${version}-${arch}.${ext}' : build.win.artifactName;
const artifact = artifactTemplate.replace('${version}', version).replace('${arch}', 'x64').replace('${ext}', 'exe');
const framework = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319');

const resources = path.join(sources, 'recursos');

/** Lo que ocupa una carpeta con todo lo que lleva dentro. */
function folderSize(folder) {
  if (!fs.existsSync(folder)) return 0;
  return fs.readdirSync(folder, { withFileTypes: true, recursive: true })
    .filter(entry => entry.isFile())
    .reduce((total, entry) => total + fs.statSync(path.join(entry.parentPath ?? entry.path, entry.name)).size, 0);
}

function compileStub(payloadSize) {
  const output = path.join(engine, 'MichiSetupStub.exe');
  const versionFile = path.join(engine, 'SetupAssemblyInfo.g.cs');
  fs.writeFileSync(versionFile, `using System.Reflection;\n[assembly: AssemblyFileVersion("${version.split('-')[0]}.0")]\n[assembly: AssemblyInformationalVersion("${version}")]\n`
    // con estos dos tamaños el porcentaje avanza parejo mientras Windows instala
    + `namespace MichiSetup { internal static class PackageSize { public const double Packed = ${payloadSize}, Installed = ${folderSize(path.join(engine, 'win-unpacked'))}; } }\n`);
  // Las letras van en el recurso que WPF busca por el nombre del programa: MichiSetupStub.g.resources
  const letters = path.join(engine, 'MichiSetupStub.g.resources');
  fs.writeFileSync(letters, wpfResources(Object.fromEntries(fs.readdirSync(resources)
    .filter(name => name.endsWith('.ttf')).map(name => [`recursos/${name}`, fs.readFileSync(path.join(resources, name))]))));
  const refs = ['WindowsBase.dll', 'PresentationCore.dll', 'PresentationFramework.dll', 'UIAutomationTypes.dll', 'UIAutomationProvider.dll'];
  const result = spawnSync(path.join(framework, 'csc.exe'), [
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001', `/out:${output}`,
    ...(premium ? ['/define:PREMIUM'] : []),
    ...refs.map(name => `/reference:${path.join(framework, 'WPF', name)}`),
    `/reference:${path.join(framework, 'System.Xaml.dll')}`,
    `/win32manifest:${path.join(sources, 'app.manifest')}`,
    `/win32icon:${path.join(engine, '.icon-ico', 'icon.ico')}`,
    `/resource:${path.join(root, 'assets', 'icon.png')},MichiSetup.Logo`,
    `/resource:${letters},MichiSetupStub.g.resources`,
    // las islas de muestra, el gatito y los sonidos (scripts/instalador-arte.cjs)
    ...['muestras.bin', 'michi.txt', 'sonidos.bin'].map(name => `/resource:${path.join(resources, name)},MichiSetup.${name}`),
    versionFile,
    ...['Program.cs', 'InstallerWindow.cs', 'Caja.cs', 'Michi.cs', 'Lienzo.cs', 'Sonidos.cs', 'Relevo.cs', 'InstallerEngine.cs', 'WindowsStartup.cs'].map(name => path.join(sources, name)),
  ], { stdio: 'inherit', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('No se pudo compilar la interfaz nativa del instalador.');
  return output;
}

async function main() {
  const payload = path.join(engine, artifact);
  const size = fs.statSync(payload).size;
  const stub = compileStub(size);
  const hash = crypto.createHash('sha256');
  fs.mkdirSync(release, { recursive: true });
  const output = path.join(release, artifact);
  const temporary = `${output}.${process.pid}.tmp`;
  try {
    fs.copyFileSync(stub, temporary);
    await pipeline(createReadStream(payload), async function* (chunks) {
      for await (const chunk of chunks) {
        hash.update(chunk);
        yield chunk;
      }
      const footer = Buffer.alloc(48);
      footer.writeBigInt64LE(BigInt(size), 0);
      hash.digest().copy(footer, 8);
      footer.write('MICHINST', 40, 'ascii');
      yield footer;
    }, createWriteStream(temporary, { flags: 'a' }));
    fs.renameSync(temporary, output);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
  console.log(output);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
