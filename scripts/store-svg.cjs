'use strict';

// Pasa un SVG de accesorio, ya revisado a mano, al formato seguro de la tienda.
//   npm run store:svg -- ruta/al/accesorio.svg
// Imprime las figuras en JSON para pegarlas en "accessory.shapes" de store.json.
// Solo acepta <svg> con figuras cerradas (path, rect, circle, ellipse, polygon),
// colores #rrggbb y números entre -20 y 20. Cualquier otra cosa (scripts,
// enlaces, estilos, imágenes, texto, grupos, filtros) detiene el proceso.
// Las coordenadas son las del gorro de Navidad: el 0,0 es el centro de la frente.

const fs = require('node:fs');
const { svgToShapes } = require('../main/store-items-core');

const file = process.argv[2];
if (!file) {
  console.error('Uso: npm run store:svg -- accesorio.svg');
  process.exit(1);
}
try {
  const shapes = svgToShapes(fs.readFileSync(file, 'utf8'));
  console.log(JSON.stringify({ slot: 'head', shapes }, null, 2));
} catch (error) {
  console.error('No se puede usar este SVG: ' + error.message);
  process.exit(1);
}
