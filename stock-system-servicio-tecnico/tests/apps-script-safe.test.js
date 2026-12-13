'use strict';
/**
 * Apps Script quita los comentarios de los archivos HTML con una expresión simple, sin entender el código:
 * un "/*" dentro de un texto (por ejemplo accept="image/*") borra todo hasta el próximo cierre de comentario y rompe la pantalla.
 * Esta prueba aplica la misma limpieza y exige que el código siga igual de largo y válido.
 * Ejecutar: node stock-system-servicio-tecnico/tests/apps-script-safe.test.js
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..');
let fails = 0;
['Index', 'Styles', 'ClientCore', 'ClientSales', 'ClientStock', 'ClientAdmin'].forEach(name => {
  try {
    const text = fs.readFileSync(path.join(root, name + '.html'), 'utf8');
    const stripped = text.replace(/\/\*[\s\S]*?\*\//g, '');
    const lines = s => s.split('\n').length;
    assert.strictEqual(lines(stripped), lines(text), 'la limpieza de comentarios de Apps Script cambia el largo: hay un "/*" dentro de un texto o un comentario de varias líneas');
    // cada "/*" debe ser un comentario completo en su propia línea de código
    text.split('\n').forEach((l, i) => {
      assert.ok((l.match(/\/\*/g) || []).length === (l.match(/\*\//g) || []).length && (l.match(/\/\*/g) || []).length <= 1, `línea ${i + 1}: "/*" sospechoso`);
    });
    const scripts = stripped.match(/<script>[\s\S]*?<\/script>/g) || [];
    scripts.forEach(s => new vm.Script(s.replace(/^<script>|<\/script>$/g, '')));
    console.log('  ok  ' + name);
  } catch (e) { fails++; console.error('FAIL  ' + name + '\n      ' + e.message); }
});
if (fails) process.exit(1);
console.log('Archivos seguros para Apps Script');
