'use strict';
/**
 * Genera Manifest.gs: una huella por línea de cada archivo HTML. Sirve para que, ya instalado en Apps Script,
 * la función verificarInstalacion() diga qué archivo y qué línea no coinciden con esta versión (pegado incompleto,
 * archivo viejo, carácter cambiado). Ejecutar después de editar cualquier .html:
 *   node stock-system-servicio-tecnico/tools/gen-manifest.js
 * Con --check solo comprueba que Manifest.gs esté al día.
 */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const FILES = ['Index', 'Styles', 'ClientCore', 'ClientSales', 'ClientStock', 'ClientAdmin'];

function normalize(text) {
  // Apps Script quita los comentarios /* … */ y evalúa los <?!= … ?> al servir los archivos: se ignoran en la comparación.
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n').map(l => l.replace(/\/\*.*?\*\//g, '').replace(/<\?.*?\?>/g, '').replace(/\s+$/, ''));
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}
/** FNV-1a de 32 bits sobre unidades UTF-16; idéntico en Node y en Apps Script. */
function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
function build() {
  const out = {};
  FILES.forEach(f => {
    const lines = normalize(fs.readFileSync(path.join(root, f + '.html'), 'utf8'));
    out[f] = { n: lines.length, h: lines.map(fnv).join(',') };
  });
  return '// GENERADO por tools/gen-manifest.js: no editar a mano. Se usa en verificarInstalacion().\n' +
    'const MANIFEST = ' + JSON.stringify(out) + ';\n';
}

if (require.main === module) {
  const target = path.join(root, 'Manifest.gs');
  const text = build();
  if (process.argv.includes('--check')) {
    const cur = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : '';
    if (cur !== text) { console.error('Manifest.gs está desactualizado: ejecutá node stock-system-servicio-tecnico/tools/gen-manifest.js'); process.exit(1); }
    console.log('Manifest.gs al día');
  } else {
    fs.writeFileSync(target, text);
    console.log('Manifest.gs generado (' + text.length + ' bytes)');
  }
}
module.exports = { build, normalize, fnv, FILES };
