// =============================================================================
//  scripts/recursos-wpf.cjs — Archivos que WPF busca dentro del propio .exe
// -----------------------------------------------------------------------------
//  WPF solo abre letras («pack://application») desde un recurso con el formato
//  .resources de .NET. Lo normal es que lo haga MSBuild; el instalador se compila
//  con csc.exe a secas, así que aquí se escribe a mano (versión 2 del formato).
// =============================================================================

'use strict';

const utf8 = (text) => { const body = Buffer.from(text, 'utf8'); return Buffer.concat([sevenBits(body.length), body]); };
const int32 = (...values) => { const out = Buffer.alloc(values.length * 4); values.forEach((value, i) => out.writeInt32LE(value | 0, i * 4)); return out; };

/** Los enteros que BinaryWriter escribe delante de un texto: 7 bits por byte. */
function sevenBits(value) {
  const bytes = [];
  for (; value >= 0x80; value >>>= 7) bytes.push((value & 0x7f) | 0x80);
  return Buffer.from([...bytes, value]);
}

/** La misma cuenta con la que .NET ordena los nombres. */
function nameHash(name) {
  let hash = 5381;
  for (let i = 0; i < name.length; i++) hash = (Math.imul(hash, 33) ^ name.charCodeAt(i)) | 0;
  return hash;
}

/** @param {Record<string, Buffer>} files nombre (en minúsculas) → contenido */
function wpfResources(files) {
  const STREAM = 0x21; // el tipo «archivo» del formato
  const entries = Object.entries(files).map(([name, body]) => ({ name, body, hash: nameHash(name) })).sort((a, b) => a.hash - b.hash);
  const kinds = Buffer.concat([utf8('System.Resources.ResourceReader, mscorlib, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b77a5c561934e089'), utf8('System.Resources.RuntimeResourceSet')]);
  const head = Buffer.concat([int32(0xBEEFCACE, 1, kinds.length), kinds, int32(2, entries.length, 0)]);
  const padding = Buffer.from('PADPADP').subarray(0, (8 - head.length % 8) % 8);
  const names = [], bodies = [], positions = [];
  let nameAt = 0, bodyAt = 0;
  for (const { name, body } of entries) {
    const text = Buffer.from(name, 'utf16le');
    const row = Buffer.concat([sevenBits(text.length), text, int32(bodyAt)]);
    const data = Buffer.concat([sevenBits(STREAM), int32(body.length), body]);
    positions.push(nameAt);
    names.push(row);
    bodies.push(data);
    nameAt += row.length;
    bodyAt += data.length;
  }
  const start = head.length + padding.length + entries.length * 8 + 4 + nameAt;
  return Buffer.concat([head, padding, int32(...entries.map(({ hash }) => hash)), int32(...positions), int32(start), ...names, ...bodies]);
}

module.exports = { wpfResources };
