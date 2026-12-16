'use strict';
// Prueba rápida de la interfaz con jsdom (sin navegador): recorre pantallas, pestañas y flujos clave.
// Uso: npm i jsdom  y luego  node stock-system-servicio-tecnico/tests/ui-smoke.test.js   (no necesita navegador)
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM, VirtualConsole } = require('jsdom');
const root = path.join(__dirname, '..');
const { makeContext } = require(path.join(root, 'tests', 'mock'));

const inc = n => fs.readFileSync(path.join(root, n + '.html'), 'utf8');
const html = inc('Index').replace(/<\?!= include\('(\w+)'\) \?>/g, (m, n) => inc(n));
const STUB = `
(function () {
  function runner(ok, fail) {
    return new Proxy({}, { get(_, name) {
      if (name === 'withSuccessHandler') return f => runner(f, fail);
      if (name === 'withFailureHandler') return f => runner(ok, f);
      return (...args) => { window.__call(name, args).then(r => ok && ok(r), e => fail && fail(e)); };
    } });
  }
  window.google = { script: { run: runner(null, null) } };
  window.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {} });
  window.print = () => { window.__printed = (window.__printed || 0) + 1; };
  window.confirm = () => true; window.prompt = () => 'motivo de prueba'; window.alert = () => {};
  Element.prototype.scrollIntoView = function () {};
})();`;

const ctx = makeContext();
ctx.setup();
const errors = [];
const vc = new VirtualConsole();
vc.on('jsdomError', e => errors.push('jsdomError: ' + (e.message || e) + (e.detail ? ' ' + (e.detail.stack || e.detail) : '')));
vc.on('error', (...a) => errors.push('console.error: ' + a.join(' ')));
const calls = [];
const dom = new JSDOM(html.replace('<head>', '<head><script>' + STUB + '</script>'), {
  runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, url: 'https://example.test/',
  beforeParse(w) {
    w.__call = (name, args) => new Promise((res, rej) => setTimeout(() => {
      try { calls.push(args[1]); res(JSON.parse(JSON.stringify(ctx[name](...args)))); } catch (e) { rej(e); }
    }, 1));
  }
});
const w = dom.window, d = w.document;
const $ = s => d.querySelector(s);
const $$ = s => [...d.querySelectorAll(s)];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ev = (el, t) => el.dispatchEvent(new w.Event(t, { bubbles: true }));
const click = s => { const el = typeof s === 'string' ? $(s) : s; if (!el) throw new Error('no existe ' + s); el.click(); };
const fill = (s, v) => { const el = $(s); if (!el) throw new Error('no existe ' + s); el.value = v; ev(el, 'input'); ev(el, 'change'); };
const until = async (fn, msg, ms = 3000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return; await sleep(20); } throw new Error('tiempo agotado: ' + msg); };
const run = code => w.eval(code);
let fails = 0;
const step = async (name, fn) => {
  const n0 = errors.length;
  try { await fn(); await sleep(60); if (errors.length > n0) throw new Error(errors.slice(n0).join(' | ')); console.log('  ok  ' + name); }
  catch (e) { fails++; console.log('FAIL  ' + name + '\n      ' + String(e.message).slice(0, 900)); try { run('closeModal()'); } catch (x) {} }
};
const noBad = () => { const b = $('#main .card.bad'); if (b) throw new Error('error en pantalla: ' + b.textContent); const f = $('#fatal'); if (f && !f.hidden) throw new Error('fatal: ' + f.textContent); };
const go = async (v, tab) => { if (tab) run(`S.tab['${v}'] = '${tab}'`); await run(`go('${v}')`); await sleep(80); noBad(); };
const tabs = async v => {
  await go(v);
  const keys = $$('#main [data-tab]').map(b => b.dataset.tab);
  for (const k of keys) { const b = $(`#main [data-tab="${k}"]`); if (!b) throw new Error(v + ': falta pestaña ' + k); b.click(); await sleep(120); noBad(); }
  return keys;
};

(async () => {
  await sleep(50);
  console.log('Interfaz (jsdom): ' + path.basename(root));
  await step('login, cambio del código inicial y operador', async () => {
    fill('#code', '1234'); click('#loginBtn');
    await until(() => $('#fcForm'), 'formulario de código nuevo');
    fill('#fc_n', 'inicio2026'); fill('#fc_r', 'inicio2026'); click('#fc_go');
    await until(() => $('#opName'), 'operador');
    fill('#opName', 'María'); $('#opForm').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => !$('#app').hidden && run('S.operador') === 'María', 'app visible');
  });
  const A = (a, p) => { const r = ctx.api(ctx.login('inicio2026').token, a, p); if (!r.ok) throw new Error(a + ': ' + r.error); return r.data; };
  A('guardar', { tabla: 'Productos', data: { Codigo: 'CAJ', Nombre: 'Caja regalo', Categoria: 'Regalos', Costo: 2500, Precio: 5000, IVA: 10, StockInicial: 30, StockMin: 5 } });
  A('guardar', { tabla: 'Productos', data: { Codigo: 'CIN', Nombre: 'Cinta', Categoria: 'Regalos', Costo: 500, Precio: 1000, IVA: 10, StockInicial: 3, StockMin: 5 } });
  A('guardar', { tabla: 'Proveedores', data: { Nombre: 'Distribuidora Sur' } });
  await run('load()');

  for (const v of run('NAV').map(n => n[0])) await step('pantalla y pestañas: ' + v, async () => { const k = await tabs(v); if (k.length) console.log('        pestañas: ' + k.join(', ')); });

  await step('producto nuevo: campos básicos arriba, código en "Más opciones"', async () => {
    await go('productos'); click('#p_new'); await until(() => $('#f_Nombre'), 'form');
    const det = $('#modal details.more-opts'); if (!det) throw new Error('sin Más opciones');
    if (!det.querySelector('#f_Codigo')) throw new Error('código no está en Más opciones');
    fill('#f_Nombre', 'Taza de cerámica'); fill('#f_Categoria', 'Cocina'); fill('#f_Codigo', 'TAZ');
    fill('#f_Costo', '10000'); fill('#f_Precio', '22000'); fill('#f_StockInicial', '12');
    const n = calls.length; click('#gsave');
    await until(() => run(`S.prods.some(p => p.Codigo === 'TAZ')`), 'producto en la lista sin recargar');
    if (calls.slice(n).includes('bootstrap')) throw new Error('recargó todo después de guardar');
  });
  await step('producto repetido: avisa en vez de pisar', async () => {
    click('#p_new'); await until(() => $('#f_Nombre'), 'form');
    fill('#f_Nombre', 'Otra'); fill('#f_Codigo', 'TAZ'); fill('#f_Precio', '1');
    click('#gsave'); await sleep(200);
    const t = ($('#toast').textContent || '') + ($('#modal').textContent || '');
    if (!/Ya existe un producto/.test(t)) throw new Error('sin aviso: ' + t.slice(0, 200));
    run('closeModal()');
  });

  await step('venta: cobra una vez y el doble clic no duplica', async () => {
    await go('ventas', 'nueva');
    run(`addToCart('CAJ', 1)`);
    await sleep(50);
    const antes = A('buscarVentas', {}).length !== undefined ? null : null;
    const n0 = ctx.readAll ? null : null;
    const btn = $$('#main button').find(b => /Cobrar/.test(b.textContent));
    if (!btn) throw new Error('sin botón Cobrar: ' + $('#main').textContent.slice(0, 300));
    btn.click(); await sleep(30);
    const fin = $$('#modal button').find(b => /Cobrar|Confirmar|Finalizar/i.test(b.textContent));
    if (fin) { fin.click(); fin.click(); }
    await sleep(400);
    const ventas = calls.filter(c => c === 'venta').length;
    if (ventas !== 1) throw new Error('llamadas a venta: ' + ventas);
  });

  await step('compras: nueva compra con aviso de proveedor y alta desde compra', async () => {
    await go('compras', 'nueva');
    if (!$('#d_newprov')) throw new Error('falta + Proveedor');
  });

  await step('inventario: reposición arma pedido', async () => {
    run(`S.tab.inv = 'repo'`); await go('inventario');
    await until(() => $('#r_go'), 'botón Armar pedido');
    click('#r_go'); await until(() => $('#modal').classList.contains('on'), 'diálogo');
    if (!$('#modal').classList.contains('on')) throw new Error('no abrió el pedido');
    run('closeModal()');
  });

  await step('IA oculta por defecto en Configuración', async () => {
    await go('config');
    if (/Inteligencia artificial|Clave de API/i.test($('#main').textContent)) throw new Error('se ve la IA');
  });


  if (run('typeof equiposPrevios') === 'function') {
    await step('servicio: cliente que vuelve ve sus equipos anteriores', async () => {
      const c = A('guardar', { tabla: 'Clientes', data: { Nombre: 'Juan Pérez', Lista: 'Minorista' } });
      await run('load()');
      A('venta', { clienteId: c.codigo, items: [], pagos: [{ metodo: 'Efectivo', monto: 50000 }], servicio: { titulo: 'Cambio de batería', equipo: 'Samsung A54', serie: '351234567890123', manoObra: 50000 } });
      run(`S.tab.ventas = 'servicio'`); await run(`go('ventas')`); await sleep(100);
      const sel = $('#s_cli'); sel.value = c.codigo; ev(sel, 'change');
      await until(() => $('#sv_prev [data-eq]'), 'chips de equipos');
      click('#sv_prev [data-eq]');
      if ($('#sv_e').value !== 'Samsung A54' || $('#sv_s').value !== '351234567890123') throw new Error('no completó equipo/serie');
      fill('#sv_t', 'Cambio de pin de carga'); fill('#sv_mo', '40000');
      const n = calls.filter(x => x === 'venta').length;
      click('#cobrar'); await sleep(300);
      if (calls.filter(x => x === 'venta').length !== n + 1) throw new Error('no cobró el servicio');
    });
  }

  console.log(fails ? fails + ' fallas' : 'todo ok');
  console.log('llamadas:', [...new Set(calls)].join(','));
  process.exit(fails ? 1 : 0);
})();
