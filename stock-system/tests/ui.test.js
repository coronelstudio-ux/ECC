'use strict';
/**
 * Prueba de punta a punta: abre la interfaz real en Chromium y reemplaza google.script.run
 * por el backend simulado (mock.js). Requiere Playwright.
 * Ejecutar: node stock-system/tests/ui.test.js [carpeta-capturas]
 */
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { chromium } = require('playwright');
const { makeContext } = require('./mock');

const root = path.join(__dirname, '..');
const shots = process.argv[2];

function buildHTML() {
  const inc = n => fs.readFileSync(path.join(root, n + '.html'), 'utf8');
  return inc('Index').replace(/<\?!= include\('(\w+)'\) \?>/g, (m, n) => inc(n));
}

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
  })();
`;

(async () => {
  const ctx = makeContext();
  ctx.setup();
  const vmRun = require('vm');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'motivo de prueba' : undefined));
  await page.exposeFunction('__call', (name, args) => {
    const r = ctx[name](...args);
    return JSON.parse(JSON.stringify(r));
  });
  const PRINT = 'window.__printed = 0; window.print = function () { window.__printed++; };';
  await page.setContent(buildHTML().replace('<head>', '<head><script>' + STUB + PRINT + '</script>'));

  const step = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message.split('\n').slice(0, 6).join(' / ')); process.exitCode = 1; } };
  const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const nav = async label => { await page.click(`nav a:has-text("${label}")`); await page.waitForTimeout(150); };
  const noError = async () => { assert.strictEqual(await page.locator('#main .card.bad').count(), 0, 'la pantalla muestra un error: ' + (await page.locator('#main .card.bad').first().textContent().catch(() => ''))); };

  console.log('Control de Stock - interfaz');
  await step('login: código incorrecto y correcto', async () => {
    await page.fill('#code', '0000'); await page.click('#loginBtn');
    await page.waitForSelector('#loginErr:has-text("incorrecto")');
    await page.fill('#code', '1234'); await page.click('#loginBtn');
    await page.waitForSelector('#app:not([hidden])');
    await page.waitForSelector('#main h2');
  });

  await step('productos: alta desde el formulario', async () => {
    await nav('Productos');
    await page.click('#p_new');
    await page.fill('#f_Codigo', 'TAZ');
    await page.fill('#f_Nombre', 'Taza de cerámica');
    await page.fill('#f_Categoria', 'Cocina');
    await page.click('button:has-text("Generar código propio")');
    const ean = await page.inputValue('#f_CodigoBarras');
    assert.match(ean, /^\d{13}$/);
    await page.fill('#f_Costo', '10000'); await page.fill('#f_Precio', '22000'); await page.fill('#f_StockMin', '3'); await page.fill('#f_StockInicial', '12');
    await page.click('#gsave');
    await page.waitForSelector('#pl td:has-text("Taza de cerámica")');
    await shot('01-productos');
  });
  [['CAJ', 'Caja regalo', 5000, 5, 30], ['CIN', 'Cinta', 1000, 0, 50]].forEach(([c, n, p, iva, s]) => {
    const r = ctx.api(ctx.login('1234').token, 'guardar', { tabla: 'Productos', data: { Codigo: c, Nombre: n, Categoria: 'Regalos', Costo: p / 2, Precio: p, IVA: iva, StockInicial: s, StockMin: 5 } });
    assert.ok(r.ok, r.error);
  });
  await page.evaluate(() => load());

  await step('vender: escanear, pago mixto, ticket sin valor fiscal', async () => {
    await nav('Vender');
    await page.fill('#q', 'TAZ'); await page.press('#q', 'Enter');
    await page.fill('#q', 'caja'); await page.waitForSelector('.sug div'); await page.press('#q', 'Enter');
    await page.waitForSelector('#cartBox tr:has-text("Caja regalo")');
    await page.fill('[data-f="cant"][data-i="1"]', '2');
    assert.match(await page.textContent('#tots'), /32\.000/);
    await page.click('#padd');
    await page.selectOption('[data-pm="1"]', 'Transferencia');
    await page.fill('#pm_1', '12000');
    await page.fill('#pm_0', '25000');
    assert.match(await page.textContent('#paystat'), /Vuelto/);
    await shot('02-vender');
    await page.click('#cobrar');
    await page.waitForSelector('#modal.on .tk');
    const tk = await page.textContent('#modal .tk');
    assert.match(tk, /SIN VALOR FISCAL/);
    assert.match(tk, /001-001-0000001/);
    assert.match(tk, /Transferencia/);
    assert.match(tk, /IVA 5% \/ 10%/);
    await shot('03-ticket');
    await page.click('#modal button:has-text("Imprimir")');
    await page.waitForFunction(() => window.__printed === 1);
    await page.click('#modal button:has-text("Cerrar")');
    assert.strictEqual(ctx.api(ctx.login('1234').token, 'bootstrap', {}).data.productos.find(p => p.Codigo === 'TAZ').Stock, 11);
  });

  await step('vender: sin stock suficiente muestra aviso', async () => {
    await page.fill('#q', 'TAZ'); await page.press('#q', 'Enter');
    await page.fill('[data-f="cant"][data-i="0"]', '99');
    await page.click('#cobrar');
    await page.waitForSelector('#toast .err:has-text("Stock insuficiente")');
  });

  await step('ventas: historial, detalle y devolución parcial', async () => {
    await nav('Ventas');
    await page.waitForSelector('#vl td:has-text("001-001-0000001")');
    await page.click('#vl button:has-text("Ver")');
    await page.waitForSelector('#modal .tk');
    await page.click('#modal button:has-text("Devolución")');
    await page.fill('[data-dev="TAZ"]', '1');
    await page.click('#dv_ok');
    await page.waitForSelector('#toast:has-text("Devolución registrada")');
    await page.waitForSelector('#vl .badge:has-text("Devolución parcial")');
  });

  await step('compras: entrada, orden de compra y recepción', async () => {
    ctx.api(ctx.login('1234').token, 'guardar', { tabla: 'Proveedores', data: { Nombre: 'Importadora Sol' } });
    await page.evaluate(() => load());
    await nav('Compras');
    await page.selectOption('#d_prov', { label: 'Importadora Sol' });
    await page.fill('#d_fac', 'F-100');
    await page.fill('#d_q', 'CIN'); await page.press('#d_q', 'Enter');
    await page.fill('[data-f="cant"][data-i="0"]', '20');
    await page.click('#d_save');
    await page.waitForSelector('#toast:has-text("ingresada")');
    await page.click('[data-tab="orden"]');
    await page.selectOption('#d_prov', { label: 'Importadora Sol' });
    await page.fill('#d_q', 'TAZ'); await page.press('#d_q', 'Enter');
    await page.fill('[data-f="cant"][data-i="0"]', '6');
    await page.click('#d_save');
    await page.waitForSelector('#cb td:has-text("OC-00001")');
    await page.click('#cb button:has-text("Recibir")');
    await page.click('#ro_ok');
    await page.waitForSelector('#cb .badge:has-text("Recibida")');
    await page.click('[data-tab="hist"]');
    await page.waitForSelector('#cl td:has-text("C-000001")');
    await shot('04-compras');
  });

  await step('inventario: todas las pestañas cargan', async () => {
    await nav('Inventario');
    for (const [k, label] of [['stock', 'Stock'], ['repo', 'Reposición'], ['frec', 'Entradas y salidas'], ['mov', 'Movimientos'], ['aj', 'Ajustes y mermas'], ['conteo', 'Conteo físico'], ['transf', 'Transformar']]) {
      await page.click(`[data-tab="${k}"]`);
      await page.waitForFunction(() => !document.querySelector('#ib .muted:only-child') || true);
      await page.waitForTimeout(150);
      await noError();
      if (k === 'stock') await shot('05-stock');
    }
  });

  await step('inventario: merma, conteo físico y transformación', async () => {
    await page.click('[data-tab="aj"]');
    await page.fill('#a_p', 'CIN — Cinta'); await page.selectOption('#a_t', 'Merma'); await page.fill('#a_c', '5'); await page.fill('#a_m', 'humedad');
    await page.click('#a_ok');
    await page.waitForSelector('#al td:has-text("Merma")');
    await page.click('[data-tab="conteo"]');
    await page.fill('[data-cc="CIN"]', '60');
    await page.click('#c_ok');
    await page.waitForSelector('#toast:has-text("1 productos ajustados")');
    ctx.api(ctx.login('1234').token, 'guardar', { tabla: 'Productos', data: { Codigo: 'KIT', Nombre: 'Kit regalo', Categoria: 'Regalos', Precio: 15000 } });
    await page.evaluate(() => load());
    await page.click('nav a:has-text("Inventario")'); await page.click('[data-tab="transf"]');
    await page.fill('#t_fin', 'KIT — Kit regalo'); await page.dispatchEvent('#t_fin', 'change');
    await page.fill('[data-ic="0"]', 'CAJ — Caja regalo'); await page.dispatchEvent('[data-ic="0"]', 'change');
    await page.click('#t_add');
    await page.fill('[data-ic="1"]', 'CIN — Cinta'); await page.dispatchEvent('[data-ic="1"]', 'change');
    await page.fill('#t_cant', '3');
    await page.click('#t_go');
    await page.waitForSelector('#toast:has-text("Transformación lista")');
    const prods = ctx.api(ctx.login('1234').token, 'bootstrap', {}).data.productos;
    assert.strictEqual(prods.find(p => p.Codigo === 'KIT').Stock, 3);
    assert.strictEqual(prods.find(p => p.Codigo === 'CIN').Stock, 59);
  });

  await step('reposición: alertas y órdenes sugeridas', async () => {
    ctx.api(ctx.login('1234').token, 'guardar', { tabla: 'Productos', data: { Codigo: 'CAJ', ProveedorID: 'PRV-0001' } });
    ctx.api(ctx.login('1234').token, 'ajustar', { codigo: 'CAJ', tipo: 'Conteo', cantidad: 1 });
    await page.evaluate(() => load());
    await page.click('nav a:has-text("Inventario")'); await page.click('[data-tab="repo"]');
    await page.waitForSelector('#ib td:has-text("Caja regalo")');
    await shot('06-reposicion');
    await page.click('#r_go');
    await page.waitForSelector('#toast:has-text("Órdenes creadas")');
  });

  await step('promociones, listas y precio especial', async () => {
    await nav('Precios y promos');
    await page.click('button:has-text("+ Nueva promoción")');
    await page.fill('#f_Nombre', '2x1 en cajas'); await page.selectOption('#f_Alcance', 'Producto'); await page.fill('#f_Valor', 'CAJ — Caja regalo');
    await page.fill('#f_Lleva', '2'); await page.fill('#f_Paga', '1');
    await page.click('#gsave');
    await page.waitForSelector('td:has-text("Lleva 2, paga 1")');
    await page.click('button:has-text("+ Precio")');
    await page.selectOption('#f_Lista', 'Mayorista'); await page.fill('#f_Codigo', 'TAZ — Taza de cerámica'); await page.fill('#f_Precio', '17000');
    await page.click('#gsave');
    await page.waitForSelector('td:has-text("17.000")');
    await shot('07-promos');
    ctx.api(ctx.login('1234').token, 'ajustar', { codigo: 'CAJ', tipo: 'Conteo', cantidad: 10 });
    await page.evaluate(() => { resetSale(); return load(); });
    await nav('Vender');
    await page.fill('#q', 'CAJ'); await page.press('#q', 'Enter');
    await page.fill('[data-f="cant"][data-i="0"]', '4');
    assert.match(await page.textContent('#pn_0'), /2x1 en cajas: -10\.000/);
    assert.match(await page.textContent('#tots'), /10\.000/);
  });

  await step('clientes y proveedores: alta', async () => {
    await nav('Clientes');
    await page.click('#cr_new');
    await page.fill('#f_Nombre', 'Regalería Luz'); await page.selectOption('#f_Lista', 'Mayorista');
    await page.click('#gsave');
    await page.waitForSelector('#cr_l td:has-text("Regalería Luz")');
    assert.ok(await page.locator('#cr_l td:has-text("Cliente ocasional")').count());
    await nav('Proveedores');
    await page.waitForSelector('#cr_l td:has-text("Importadora Sol")');
  });

  await step('productos: etiquetas con código de barras', async () => {
    await nav('Productos');
    await page.check('[data-sel="TAZ"]');
    await page.click('#p_lbl');
    await page.fill('#f_copias', '2');
    await page.click('#gsave');
    await page.waitForSelector('#printArea .lbl', { state: 'attached' });
    assert.strictEqual(await page.locator('#printArea .lbl').count(), 2);
    assert.ok((await page.locator('#printArea .lbl svg rect').count()) > 40, 'el código de barras debe dibujar barras');
    await shot('08-etiquetas-area');
  });

  await step('panel, reportes, datos y configuración', async () => {
    await nav('Panel'); await page.waitForSelector('.kpi'); await noError(); await shot('09-panel');
    await nav('Reportes'); await page.waitForSelector('#rp .kpi'); await noError(); await shot('10-reportes');
    assert.match(await page.textContent('#rp'), /Por producto/);
    await nav('Datos y respaldo'); await page.waitForSelector('[data-ex]'); await noError();
    await nav('Configuración'); await page.waitForSelector('#cf'); await noError();
    await page.fill('#cc_a', '1234'); await page.fill('#cc_n', 'bazar99'); await page.fill('#cc_r', 'bazar99');
    await page.click('#cc button.pri');
    await page.waitForSelector('#toast:has-text("Código actualizado")');
    assert.ok(ctx.login('bazar99').ok);
  });

  await step('importar CSV de productos', async () => {
    await nav('Datos y respaldo');
    const csv = 'Código;Nombre;Categoría;Costo;Precio;IVA\nVEL01;Vela aromática;Decoración;3.000;9.000;10\nTAZ;;;;25.000;\n';
    await page.setInputFiles('#i_f', { name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForFunction(() => /2 filas listas/.test(document.querySelector('#i_msg').textContent));
    await page.click('#i_go');
    await page.waitForSelector('#i_msg:has-text("Creados: 1")');
    const tk = ctx.login('bazar99').token;
    const prods = ctx.api(tk, 'bootstrap', {}).data.productos;
    assert.strictEqual(prods.find(p => p.Codigo === 'VEL01').Costo, 3000);
    assert.strictEqual(prods.find(p => p.Codigo === 'TAZ').Precio, 25000);
  });

  await step('sesión vencida vuelve al login', async () => {
    ctx.CacheService.getScriptCache().remove('tok_' + (await page.evaluate(() => S.token)));
    await nav('Panel');
    await page.waitForSelector('#login:not([hidden])');
    assert.match(await page.textContent('#loginErr'), /venció/);
  });

  assert.deepStrictEqual(errors, [], 'errores en consola:\n' + errors.join('\n'));
  await browser.close();
  console.log(process.exitCode ? '\nCon fallos' : '\nInterfaz OK');
})().catch(e => { console.error(e); process.exit(1); });
