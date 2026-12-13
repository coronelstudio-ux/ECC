'use strict';
/**
 * Comprobación manual: si falta un archivo de pantalla (p. ej. ClientStock), el sistema debe avisarlo en pantalla.
 * Ejecutar: node stock-system-servicio-tecnico/tests/missing-file.check.js [NombreDelArchivoAOmitir]
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');
const { makeContext } = require('./mock');

const omit = process.argv[2] || 'ClientStock';
const root = path.join(__dirname, '..');
const inc = n => fs.readFileSync(path.join(root, n + '.html'), 'utf8');
const STUB = `(function(){function r(ok,f){return new Proxy({},{get(_,n){if(n==='withSuccessHandler')return function(x){return r(x,f)};if(n==='withFailureHandler')return function(x){return r(ok,x)};return function(){var a=[].slice.call(arguments);window.__call(n,a).then(function(v){ok&&ok(v)},function(e){f&&f(e)})}}})}window.google={script:{run:r(null,null)}}})();`;

(async () => {
  const ctx = makeContext();
  ctx.setup();
  const html = inc('Index').replace(/<\?!= include\('(\w+)'\) \?>/g, (m, n) => (n === omit ? '' : inc(n)));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.exposeFunction('__call', (n, a) => JSON.parse(JSON.stringify(ctx[n](...a))));
  await page.setContent(html.replace('<head>', '<head><script>' + STUB + '</script>'));
  await page.fill('#code', '1234');
  await page.click('#loginBtn');
  await page.waitForSelector('#app:not([hidden])');
  await page.waitForSelector('#fatal:not([hidden])');
  const txt = await page.textContent('#fatal');
  console.log(txt);
  assert.ok(txt.includes(omit), 'el aviso debe nombrar el archivo que falta');
  await browser.close();
  console.log('OK: el aviso aparece');
})().catch(e => { console.error(e); process.exit(1); });
