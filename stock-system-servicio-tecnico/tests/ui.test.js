'use strict';
/**
 * Prueba de punta a punta: abre la interfaz real en Chromium y reemplaza google.script.run
 * por el backend simulado (mock.js). El navegador usa un huso horario distinto al del servidor
 * a propósito. Requiere Playwright.
 * Ejecutar: node stock-system-servicio-tecnico/tests/ui.test.js [carpeta-capturas]
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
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
  let CODE = '1234';
  const A = (action, p) => ctx.api(ctx.login(CODE).token, action, p);
  const data = (action, p) => { const r = A(action, p); assert.ok(r.ok, `${action}: ${r.error}`); return r.data; };
  const inCtx = code => vm.runInContext(code, ctx);
  const prodSrv = c => data('bootstrap').productos.find(p => p.Codigo === c);

  const browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, timezoneId: 'Pacific/Auckland' });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_TUNNEL_CONNECTION_FAILED|ERR_NAME_NOT_RESOLVED|ERR_INTERNET_DISCONNECTED/.test(m.text())) errors.push('console: ' + m.text()); }); // las miniaturas de Drive no cargan en la prueba (sin red)
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? 'motivo de prueba' : undefined));
  await page.exposeFunction('__call', (name, args) => JSON.parse(JSON.stringify(ctx[name](...args))));
  const PRINT = 'window.__printed = 0; window.print = function () { window.__printed++; };';
  await page.setContent(buildHTML().replace('<head>', '<head><script>' + STUB + PRINT + '</script>'));

  const step = async (name, fn) => { try { await fn(); console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message.split('\n').slice(0, 6).join(' / ')); process.exitCode = 1; await page.evaluate(() => closeModal()).catch(() => {}); } };
  const shot = async n => { if (shots) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, n + '.png') }); } };
  const MAS = ['Proveedores', 'Precios y promos', 'Datos y respaldo', 'Configuración'];
  const nav = async label => {
    if (MAS.includes(label)) { await page.click('#nav [data-v="_mas"]'); await page.click(`#more a:has-text("${label}")`); }
    else await page.click(`#nav a:has-text("${label}")`);
    await page.waitForTimeout(200);
  };
  const ventas = async tab => { await nav('Ventas'); await page.click(`#main [data-tab="${tab}"]`); await page.waitForTimeout(150); };
  const blur = () => page.evaluate(() => document.activeElement && document.activeElement.blur());
  const noError = async () => { assert.strictEqual(await page.locator('#main .card.bad').count(), 0, 'la pantalla muestra un error: ' + (await page.locator('#main .card.bad').first().textContent().catch(() => ''))); };
  const scan = async text => { await blur(); await page.keyboard.type(text); await page.keyboard.press('Enter'); };

  console.log('Control de Stock - interfaz');
  await step('instalación completa: sin avisos de archivos desactualizados', async () => {
    await page.fill('#code', '1234'); await page.click('#loginBtn');
    await page.waitForSelector('#app:not([hidden])');
    assert.ok(await page.isHidden('#fatal'), 'no debe haber aviso de instalación incompleta');
    await page.waitForSelector('#fcForm');
    await page.keyboard.press('Escape'); await page.mouse.click(5, 5);
    assert.ok(await page.isVisible('#fcForm'), 'el cambio del código inicial no se puede saltear');
    await page.fill('#fc_n', 'corto'); await page.fill('#fc_r', 'corto'); await page.click('#fc_go');
    await page.waitForSelector('#fc_e:has-text("al menos 6")');
    await page.fill('#fc_n', 'inicio2026'); await page.fill('#fc_r', 'otro-distinto'); await page.click('#fc_go');
    await page.waitForSelector('#fc_e:has-text("no coinciden")');
    await page.fill('#fc_r', 'inicio2026'); await page.click('#fc_go');
    await page.waitForSelector('#opName');
    CODE = 'inicio2026';
    assert.ok(!ctx.login('1234').ok, 'el código inicial dejó de servir');
    await page.evaluate(() => { S.token = null; showLogin(''); });
  });

  await step('login, operador y sin cámara', async () => {
    await page.fill('#code', '0000'); await page.click('#loginBtn');
    await page.waitForSelector('#loginErr:has-text("incorrecto")');
    await page.fill('#code', 'inicio2026'); await page.click('#loginBtn');
    await page.waitForSelector('#app:not([hidden])');
    await page.waitForSelector('#opName');
    await page.fill('#opName', 'María'); await page.click('#opForm button');
    await page.waitForSelector('nav .op:has-text("María")');
    assert.strictEqual(await page.locator('#nav a:has-text("Vender")').count(), 0, 'Vender y Ventas ahora son una sola pantalla');
    assert.strictEqual(await page.locator('#nav a:has-text("Ventas")').count(), 1);
  });

  await step('fechas: usa la hora del servidor aunque el dispositivo tenga otro huso', async () => {
    const srv = inCtx('shiftDate(0)');
    assert.strictEqual(await page.evaluate(() => today()), srv);
    assert.strictEqual(await page.evaluate(() => daysAgo(1)), inCtx('shiftDate(1)'));
  });

  await step('productos: alta con margen sugerido', async () => {
    await nav('Productos');
    await page.click('#p_new');
    await page.fill('#f_Codigo', 'TAZ');
    await page.fill('#f_Nombre', 'Taza de cerámica');
    await page.fill('#f_Categoria', 'Cocina');
    await page.click('button:has-text("Generar código propio")');
    assert.match(await page.inputValue('#f_CodigoBarras'), /^\d{13}$/);
    await page.fill('#f_Costo', '10000');
    assert.strictEqual(await page.inputValue('#f_Margen'), '40', 'margen sugerido de la configuración');
    await page.click('button:has-text("Calcular precio de venta")');
    assert.match(await page.inputValue('#f_Precio'), /^16[5-7]\d\d$/);
    await page.fill('#f_Precio', '22000');
    assert.match(await page.textContent('#mgnow'), /Margen actual: 55 %/);
    await page.fill('#f_StockMin', '3'); await page.fill('#f_StockInicial', '12');
    await page.click('#gsave');
    await page.waitForSelector('#pl td:has-text("Taza de cerámica")');
    await shot('01-productos');
  });
  [['CAJ', 'Caja regalo', 5000, 5, 30], ['CIN', 'Cinta', 1000, 0, 50]].forEach(([c, n, p, iva, s]) => {
    const r = A('guardar', { tabla: 'Productos', data: { Codigo: c, Nombre: n, Categoria: 'Regalos', Costo: p / 2, Precio: p, IVA: iva, StockInicial: s, StockMin: 5 } });
    assert.ok(r.ok, r.error);
  });
  await page.evaluate(() => load());

  await step('ventas: una sola pantalla, cobro mixto y ticket con operador', async () => {
    await nav('Ventas');
    assert.strictEqual(await page.locator('#main [data-tab="nueva"].on').count(), 1, 'abre en Nueva venta');
    assert.strictEqual(await page.locator('button:has-text("Cámara")').count(), 0, 'sin lectura por cámara');
    await page.fill('#q', 'TAZ'); await page.press('#q', 'Enter');
    await page.fill('#q', 'caja'); await page.waitForSelector('.sug div'); await page.press('#q', 'Enter');
    await page.waitForSelector('#cartBox .cl:has-text("Caja regalo")');
    await page.fill('[data-f="cant"][data-i="1"]', '2');
    assert.match(await page.textContent('#tots'), /32\.000/);
    await page.click('#padd');
    await page.selectOption('[data-pm="1"]', 'Transferencia');
    await page.fill('#pm_1', '12000');
    await page.fill('#pm_0', '25000');
    assert.match(await page.textContent('#paystat'), /Vuelto/);
    await shot('02-ventas-nueva');
    await page.click('#cobrar');
    await page.waitForSelector('#modal.on .tk');
    const tk = await page.textContent('#modal .tk');
    assert.match(tk, /SIN VALOR FISCAL/);
    assert.match(tk, /001-001-0000001/);
    assert.match(tk, /Atendió: María/);
    assert.match(tk, /Transferencia/);
    assert.doesNotMatch(tk, /COPIA/, 'el original no lleva la leyenda COPIA');
    await shot('03-ticket');
    await page.click('#modal button:has-text("Imprimir")');
    await page.waitForFunction(() => window.__printed === 1);
    await page.click('#modal button:has-text("Cerrar")');
    await page.waitForFunction(() => document.activeElement && document.activeElement.id === 'q');
    assert.strictEqual(prodSrv('TAZ').Stock, 11);
    assert.strictEqual(await page.evaluate(() => S.prods.find(p => p.Codigo === 'TAZ').Stock), 11, 'el stock local se actualiza sin recargar todo');
  });

  await step('lector de códigos: escribe sin foco, Enter agrega, 3*código y código inexistente', async () => {
    await scan('CIN');
    await page.waitForSelector('#cartBox .cl:has-text("Cinta")');
    await scan('3*CIN');
    assert.strictEqual(await page.inputValue('[data-f="cant"][data-i="0"]'), '4');
    await scan('NOEXISTE99');
    await page.waitForSelector('#toast .err:has-text("No existe")');
    assert.strictEqual(await page.locator('#cartBox .cl').count(), 1);
  });

  await step('atajos y ventas en espera (F2, F4, F9)', async () => {
    await page.press('body', 'F4');
    await page.waitForSelector('#heldBox .chip');
    assert.strictEqual(await page.locator('#cartBox .cl').count(), 0, 'el carrito quedó vacío');
    await scan('TAZ');
    await page.click('#heldBox [data-resume]');
    await page.waitForSelector('#cartBox .cl:has-text("Cinta")');
    assert.strictEqual(await page.locator('#heldBox .chip').count(), 1, 'la venta actual pasó a espera al retomar la otra');
    await blur(); await page.press('body', 'F2');
    assert.strictEqual(await page.evaluate(() => document.activeElement.id), 'q');
    await page.press('body', 'F9');
    await page.waitForSelector('#modal.on .tk');
    assert.match(await page.textContent('#modal .tk'), /Cinta/);
    await page.click('#modal button:has-text("Cerrar")');
    await page.click('#heldBox [data-drop]');
    assert.strictEqual(await page.locator('#heldBox .chip').count(), 0);
  });

  await step('cobro rápido y aviso si cambió un precio mientras se vendía', async () => {
    await scan('TAZ');
    await page.click('[data-cash="50000"]');
    assert.match(await page.textContent('#paystat'), /28\.000/);
    await page.click('[data-cash="x"]');
    assert.match(await page.textContent('#paystat'), /Pago completo/);
    A('guardar', { tabla: 'Productos', data: { Codigo: 'TAZ', Precio: 23000 } });
    await page.click('#cobrar');
    await page.waitForSelector('#toast .err:has-text("Cambió el precio de")');
    assert.strictEqual(await page.inputValue('[data-f="precio"][data-i="0"]'), '23000');
    await page.click('#cobrar');
    await page.waitForSelector('#modal.on .tk');
    assert.match(await page.textContent('#modal .tk'), /23\.000/);
    await page.click('#modal button:has-text("Cerrar")');
    A('guardar', { tabla: 'Productos', data: { Codigo: 'TAZ', Precio: 22000 } });
    await page.evaluate(() => syncProds());
  });

  await step('venta con stock insuficiente muestra el aviso del servidor', async () => {
    await scan('TAZ');
    await page.fill('[data-f="cant"][data-i="0"]', '99');
    await page.click('#cobrar');
    await page.waitForSelector('#toast .err:has-text("Stock insuficiente")');
    await page.click('#clear');
  });

  await step('historial: búsqueda, copia del ticket y devolución parcial', async () => {
    await ventas('hist');
    await page.waitForSelector('#vl td:has-text("001-001-0000001")');
    const total = await page.locator('#vl tbody tr').count();
    assert.ok(total >= 3);
    await page.fill('#v_q', 'caja');
    await page.waitForFunction(n => document.querySelectorAll('#vl tbody tr').length < n, total);
    await page.fill('#v_q', 'zzzz-nada');
    await page.waitForSelector('#vl:has-text("No hay ventas")');
    await page.fill('#v_q', '0000001');
    await page.waitForFunction(() => document.querySelectorAll('#vl tbody tr').length === 1);
    await shot('04-historial');
    await page.click('#vl tr:has-text("001-001-0000001") button');
    await page.waitForSelector('#modal .tk');
    assert.match(await page.textContent('#modal .tk'), /COPIA/);
    await page.click('#modal button:has-text("Devolución")');
    await page.fill('[data-dev="TAZ"]', '1');
    await page.click('#dv_ok');
    await page.waitForSelector('#toast:has-text("Devolución registrada")');
    await page.waitForSelector('#vl .badge:has-text("Devolución parcial")');
  });

  await step('compras: entrada con margen, orden y recepción parcial en dos entregas', async () => {
    A('guardar', { tabla: 'Proveedores', data: { Nombre: 'Importadora Sol' } });
    await page.evaluate(() => load());
    await nav('Compras');
    await page.selectOption('#d_prov', { label: 'Importadora Sol' });
    await page.fill('#d_fac', 'F-100');
    await page.fill('#d_q', 'CIN'); await page.press('#d_q', 'Enter');
    await page.fill('[data-f="cant"][data-i="0"]', '20');
    await page.fill('[data-f="costo"][data-i="0"]', '1500');
    await page.waitForSelector('#dm_0:has-text("⚠")');
    await page.fill('[data-f="costo"][data-i="0"]', '500');
    assert.match(await page.textContent('#dm_0'), /50 %/);
    await page.click('#d_save');
    await page.waitForSelector('#toast:has-text("ingresada")');
    await page.click('#main [data-tab="orden"]');
    await page.selectOption('#d_prov', { label: 'Importadora Sol' });
    await page.fill('#d_q', 'TAZ'); await page.press('#d_q', 'Enter');
    await page.fill('[data-f="cant"][data-i="0"]', '6');
    await page.click('#d_save');
    await page.waitForSelector('#cb td:has-text("OC-00001")');
    const stock0 = prodSrv('TAZ').Stock;
    await page.click('#cb button:has-text("Recibir")');
    await page.fill('[data-rc="TAZ"]', '4');
    await page.click('#ro_ok');
    await page.waitForSelector('#cb .badge:has-text("Parcial")');
    assert.strictEqual(prodSrv('TAZ').Stock, stock0 + 4);
    await page.click('#cb button:has-text("Recibir")');
    assert.strictEqual(await page.inputValue('[data-rc="TAZ"]'), '2', 'ofrece el saldo pendiente');
    await page.click('#ro_ok');
    await page.waitForSelector('#cb .badge:has-text("Recibida")');
    assert.strictEqual(prodSrv('TAZ').Stock, stock0 + 6);
    await page.click('#main [data-tab="hist"]');
    await page.waitForSelector('#cl td:has-text("C-000001")');
    await shot('05-compras');
  });

  await step('inventario: todas las pestañas cargan y el stock se refresca solo', async () => {
    const antes = prodSrv('CIN').Stock;
    A('ajustar', { codigo: 'CIN', tipo: 'Ajuste', cantidad: 7 });
    await nav('Inventario');
    await page.waitForSelector('#sl tr:has-text("Cinta")');
    assert.ok((await page.textContent('#sl tr:has-text("Cinta")')).includes(String(antes + 7).replace('.', ',')), 'muestra el stock que cambió otra persona');
    for (const k of ['stock', 'repo', 'frec', 'mov', 'aj', 'conteo', 'transf', 'audit']) {
      await page.click(`#main [data-tab="${k}"]`);
      await page.waitForTimeout(150);
      await noError();
    }
    await page.click('#main [data-tab="stock"]');
    await shot('06-stock');
  });

  await step('inventario: merma, conteo físico y transformación', async () => {
    await page.click('#main [data-tab="aj"]');
    await page.fill('#a_p', 'CIN — Cinta'); await page.selectOption('#a_t', 'Merma'); await page.fill('#a_c', '5'); await page.fill('#a_m', 'humedad');
    await page.click('#a_ok');
    await page.waitForSelector('#al td:has-text("Merma")');
    assert.ok((await page.textContent('#al tr:has-text("Merma")')).includes('María'), 'el ajuste lleva el operador');
    await page.click('#main [data-tab="conteo"]');
    await page.fill('[data-cc="CIN"]', '60');
    await page.click('#c_ok');
    await page.waitForSelector('#toast:has-text("1 productos ajustados")');
    A('guardar', { tabla: 'Productos', data: { Codigo: 'KIT', Nombre: 'Kit regalo', Categoria: 'Regalos', Precio: 15000 } });
    await page.evaluate(() => load());
    await nav('Inventario'); await page.click('#main [data-tab="transf"]');
    await page.fill('#t_fin', 'KIT — Kit regalo'); await page.dispatchEvent('#t_fin', 'change');
    await page.fill('[data-ic="0"]', 'CAJ — Caja regalo'); await page.dispatchEvent('[data-ic="0"]', 'change');
    await page.click('#t_add');
    await page.fill('[data-ic="1"]', 'CIN — Cinta'); await page.dispatchEvent('[data-ic="1"]', 'change');
    await page.fill('#t_cant', '3');
    await page.click('#t_go');
    await page.waitForSelector('#toast:has-text("Transformación lista")');
    assert.strictEqual(prodSrv('KIT').Stock, 3);
    assert.strictEqual(prodSrv('CIN').Stock, 59);
  });

  await step('auditoría: detecta una edición manual de la hoja y la corrige', async () => {
    inCtx("(function(){ resetRun(); var r = readAll('Productos').find(function(p){return p.Codigo==='CIN';}); sheet('Productos').getRange(r._row, 12).setValue(999); resetRun(); })()");
    await nav('Inventario'); await page.click('#main [data-tab="audit"]');
    await page.click('#au_go');
    await page.waitForSelector('#au tr:has-text("Cinta")');
    assert.match(await page.textContent('#au tr:has-text("Cinta")'), /999/);
    await shot('07-auditoria');
    await page.click('#au_fix');
    await page.waitForSelector('#toast:has-text("Stock corregido en 1")');
    await page.click('#au_go');
    await page.waitForSelector('#au:has-text("Todo coincide")');
    assert.strictEqual(prodSrv('CIN').Stock, 59);
  });

  await step('reposición: no duplica lo que ya está pedido', async () => {
    A('guardar', { tabla: 'Productos', data: { Codigo: 'CAJ', ProveedorID: 'PRV-0001' } });
    A('ajustar', { codigo: 'CAJ', tipo: 'Conteo', cantidad: 1 });
    await page.evaluate(() => load());
    await nav('Inventario'); await page.click('#main [data-tab="repo"]');
    await page.waitForSelector('#ib td:has-text("Caja regalo")');
    assert.ok(await page.isChecked('[data-rc="CAJ"]'));
    await shot('08-reposicion');
    await page.click('#r_go');
    await page.waitForSelector('#toast:has-text("Órdenes creadas")');
    await nav('Inventario'); await page.click('#main [data-tab="repo"]');
    await page.waitForSelector('#ib td:has-text("Caja regalo")');
    assert.strictEqual(await page.isChecked('[data-rc="CAJ"]'), false, 'ya está pedido: no se sugiere de nuevo');
    assert.ok((await page.textContent('#ib tr:has-text("Caja regalo")')).match(/\d/), 'muestra lo que viene en camino');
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
    await shot('09-promos');
    A('ajustar', { codigo: 'CAJ', tipo: 'Conteo', cantidad: 10 });
    await page.evaluate(() => { resetSale(); return load(); });
    await ventas('nueva');
    await scan('CAJ');
    await page.fill('[data-f="cant"][data-i="0"]', '4');
    assert.match(await page.textContent('#pn_0'), /2x1 en cajas: -10\.000/);
    assert.match(await page.textContent('#tots'), /10\.000/);
    await page.click('#clear');
  });

  await step('precios en bloque con vista previa y bitácora', async () => {
    await nav('Productos');
    await page.click('#p_prc');
    await page.selectOption('#f_categoria', 'Regalos');
    await page.fill('#f_porcentaje', '10');
    await page.dispatchEvent('#f_porcentaje', 'input');
    await page.waitForSelector('#prv:has-text("productos cambian")');
    await page.click('#gsave');
    await page.waitForSelector('#toast:has-text("Precios actualizados")');
    assert.strictEqual(prodSrv('CAJ').Precio, 5500);
    assert.strictEqual(prodSrv('TAZ').Precio, 22000, 'otra categoría no cambia');
    assert.ok(data('exportar', { tabla: 'CambiosPrecio' }).rows.some(f => String(f[6]).startsWith('Ajuste masivo')));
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
  });

  await step('panel, reportes, datos', async () => {
    await nav('Panel'); await page.waitForSelector('.kpi'); await noError(); await shot('10-panel');
    await page.click('#main button:has-text("Nueva venta")');
    await page.waitForSelector('#q');
    await nav('Reportes'); await page.waitForSelector('#rp .kpi'); await noError(); await shot('11-reportes');
    assert.match(await page.textContent('#rp'), /Por producto/);
    await nav('Datos y respaldo'); await page.waitForSelector('[data-ex]'); await noError();
  });

  await step('configuración: operadores, papel de 58 mm y cambio de código', async () => {
    await nav('Configuración'); await page.waitForSelector('#cf');
    await noError();
    await page.fill('#f_Operadores', 'María, Pedro');
    await page.selectOption('#f_AnchoTicket', '58');
    await page.click('#cf button.pri');
    await page.waitForSelector('#toast:has-text("Configuración guardada")');
    await page.click('#nav [data-v="_mas"]'); await page.click('#more a:has-text("Cambiar operador")');
    await page.click('[data-op="Pedro"]');
    await page.waitForSelector('nav .op:has-text("Pedro")');
    await ventas('nueva');
    await scan('CIN'); await page.click('#cobrar');
    await page.waitForSelector('#modal.on .tk.tk58');
    assert.match(await page.textContent('#modal .tk'), /Atendió: Pedro/);
    await page.click('#modal button:has-text("Cerrar")');
    await nav('Configuración');
    await page.fill('#cc_a', 'inicio2026'); await page.fill('#cc_n', 'bazar2099'); await page.fill('#cc_r', 'bazar2099');
    await page.click('#cc button.pri');
    await page.waitForSelector('#toast:has-text("Código actualizado")');
    CODE = 'bazar2099';
    assert.ok(ctx.login(CODE).ok);
  });

  await step('importar CSV de productos', async () => {
    await nav('Datos y respaldo');
    const csv = 'Código;Nombre;Categoría;Costo;Precio;IVA\nVEL01;Vela aromática;Decoración;3.000;9.000;10\nTAZ;;;;25.000;\n';
    await page.setInputFiles('#i_f', { name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
    await page.waitForFunction(() => /2 filas listas/.test(document.querySelector('#i_msg').textContent));
    await page.click('#i_go');
    await page.waitForSelector('#i_msg:has-text("Creados: 1")');
    assert.strictEqual(prodSrv('VEL01').Costo, 3000);
    assert.strictEqual(prodSrv('TAZ').Precio, 25000);
  });

  await step('ventas: catálogo con fotos, categorías, vista en lista y toque para agregar', async () => {
    await ventas('nueva');
    await page.evaluate(() => { resetSale(); });
    await page.evaluate(() => ventaNueva(document.querySelector('#vb')));
    const total = await page.locator('#pgrid .pc').count();
    assert.ok(total >= 4, 'hay tarjetas de producto');
    assert.ok(await page.locator('#pgrid .pc .ph').first().isVisible());
    await page.click('#pills [data-cat="Regalos"]');
    const reg = await page.locator('#pgrid .pc').count();
    assert.ok(reg > 0 && reg < total, 'el filtro por categoría reduce la grilla');
    await page.click('#pills [data-cat=""]');
    await page.click('#pgrid .pc:has-text("Caja regalo")');
    await page.waitForSelector('#cartBox .cl:has-text("Caja regalo")');
    await page.fill('#q', 'taza');
    await page.waitForFunction(() => document.querySelectorAll('#pgrid .pc').length === 1);
    await page.fill('#q', '');
    await page.dispatchEvent('#q', 'input');
    await page.click('#vista');
    assert.ok(await page.locator('#pgrid.list').count());
    await shot('12-ventas-lista');
    await page.click('#vista');
    await page.click('#clear');
    await shot('13-ventas-catalogo');
  });

  await step('foto del producto: elegir, mejorar con IA (simulada), guardar y ver en el catálogo', async () => {
    const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
    ctx.__fetch = () => ({ code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: PNG1.toString('base64') } }] } }] }) });
    data('guardarIA', { activo: 'gemini', proveedores: { gemini: { clave: 'AIza-' + 'k'.repeat(30) } } });
    await page.evaluate(() => load());
    await nav('Productos');
    await page.click('#pl button:has-text("Editar") >> nth=0');
    await page.waitForSelector('#fotoBox');
    assert.ok(await page.isHidden('#fh_ia'), 'sin foto nueva no se ofrece la IA');
    await page.setInputFiles('#fh_f2', { name: 'foto.png', mimeType: 'image/png', buffer: PNG1 });
    await page.waitForSelector('#fotoPrev img');
    await page.waitForSelector('#fh_ia:not([hidden])');
    await page.click('#fh_ia');
    await page.waitForSelector('#fh_undo:not([hidden])');
    assert.match(await page.textContent('#fh_msg'), /Quedan \d+ mejoras/);
    await page.click('#fh_undo');
    await page.waitForSelector('#fh_undo[hidden]', { state: 'attached' });
    await page.click('#gsave');
    await page.waitForSelector('#toast:has-text("Producto actualizado")');
    const conFoto = (await A('bootstrap').data.productos).filter(p => p.Foto);
    assert.strictEqual(conFoto.length, 1, 'se subió la foto a Drive');
    await page.waitForSelector('#pl .thumb img', { state: 'attached' });
    await shot('14-productos-foto');
    ctx.__fetch = null;
    data('guardarIA', { activo: '', proveedores: { gemini: { borrar: true } } });
    await page.evaluate(() => load());
  });

  await step('configuración: ventana de IA con versión, claves ocultas y prueba de conexión', async () => {
    ctx.__fetch = () => ({ code: 200, body: '{}' });
    await nav('Configuración');
    await page.waitForSelector('#ia_open');
    assert.match(await page.textContent('#ia_est'), /IA desactivada/);
    await page.click('#ia_open');
    await page.waitForSelector('#ia_act');
    assert.match(await page.textContent('#modal'), /Versión 2\.0\.0/);
    assert.ok(await page.locator('#modal [data-k]').count() === 3, 'una tarjeta por proveedor');
    assert.match(await page.textContent('#modal'), /Claude no genera ni edita imágenes/);
    assert.strictEqual(await page.locator('#ia_act option').count(), 3, 'Claude no se ofrece como servicio de imágenes');
    await page.fill('[data-k="gemini"]', 'AIza-' + 'q'.repeat(30));
    await page.click('[data-test="gemini"]');
    await page.waitForSelector('#toast:has-text("Conexión correcta")');
    await page.selectOption('#ia_act', 'gemini');
    await page.click('#ia_save');
    await page.waitForSelector('#toast:has-text("Configuración de IA guardada")');
    await page.waitForSelector('[data-k="gemini"][placeholder^="Guardada"]');
    assert.ok(!(await page.content()).includes('AIza-qqqq'), 'la clave no vuelve a mostrarse en la página');
    await shot('15-config-ia');
    await page.click('#modal button:has-text("Cerrar")');
    assert.match(await page.textContent('#ia_est'), /IA activa/);
    data('guardarIA', { activo: '', proveedores: { gemini: { borrar: true }, anthropic: { borrar: true } } });
    ctx.__fetch = null;
    await page.evaluate(() => load());
  });

  await step('productos: filtro bajo el mínimo y pedido de compra por proveedor', async () => {
    const prov = data('bootstrap').proveedores[0].ID;
    data('guardar', { tabla: 'Productos', data: { Codigo: 'PEDX1', Nombre: 'Jarrón bajo mínimo', Costo: 10000, Precio: 20000, ProveedorID: prov, StockMin: 5 } });
    data('guardar', { tabla: 'Productos', data: { Codigo: 'PEDX2', Nombre: 'Florero sin proveedor', Costo: 4000, Precio: 9000, StockMin: 2 } });
    await page.evaluate(() => { S.tab.prodSel && S.tab.prodSel.clear(); return load(); });
    await nav('Productos');
    await page.click('#p_oc');
    await page.waitForSelector('#toast:has-text("Marcá primero")');
    await page.check('#p_low');
    await page.waitForSelector('#pl a#p_selLow');
    const filas = await page.locator('#pl tbody tr').count();
    assert.ok(filas >= 2 && await page.locator('#pl tbody tr:has-text("Jarrón bajo mínimo")').count() === 1, 'el filtro muestra los productos bajo el mínimo');
    assert.strictEqual(await page.locator('#pl tbody tr:has-text("Taza de cerámica")').count(), 0, 'y oculta los que están bien de stock');
    await shot('20-productos-bajo-minimo');
    await page.click('#pl a#p_selLow');
    await page.waitForSelector('#p_ocn:has-text("(")');
    await page.click('#p_oc');
    await page.waitForSelector('#po_go');
    await shot('21-pedido-compra');
    await page.click('#po_go');
    await page.waitForSelector('#toast:has-text("Elegí el proveedor")');
    const sinProv = await page.locator('#modal tbody tr:has-text("Florero") [data-pv]');
    await sinProv.selectOption({ index: 1 });
    await page.fill('#modal tr:has-text("Jarrón") [data-q]', '12');
    await page.fill('#modal tr:has-text("Jarrón") [data-c]', '9000');
    await page.waitForSelector('#po_tot:has-text("Total estimado")');
    const antes = data('listar', { tabla: 'Ordenes' }).length;
    await page.click('#po_go');
    await page.waitForSelector('#modal h2:has-text("Pedido creado")');
    assert.strictEqual(data('listar', { tabla: 'Ordenes' }).length - antes, 1, 'ambos productos tienen el mismo proveedor: una sola orden');
    const oc = data('listar', { tabla: 'Ordenes' })[0];
    const det = data('detalle', { tipo: 'orden', id: oc.ID });
    assert.strictEqual(det.items.find(i => i.Codigo === 'PEDX1').Cant, 12);
    assert.strictEqual(det.items.find(i => i.Codigo === 'PEDX1').Costo, 9000, 'usa el costo editado en pantalla');
    await page.click('#modal button:has-text("Copiar texto")');
    await page.waitForTimeout(150);
    await page.click('#modal button:has-text("Ver órdenes")');
    await page.waitForSelector('#main :text("' + oc.ID + '")');
  });

  await step('paquetes: P/12 en ventas e inventario, compra por paquete y pedido por paquete', async () => {
    const prov = data('bootstrap').proveedores[0].ID;
    data('guardar', { tabla: 'Productos', data: { Codigo: 'PAQ1', Nombre: 'Vaso de vidrio', Costo: 2000, Precio: 5000, UnidPaq: 12, StockMin: 12, ProveedorID: prov } });
    await page.evaluate(() => load());
    await nav('Compras');
    await page.click('#main [data-tab="nueva"]');
    await page.waitForSelector('#d_q');
    await page.fill('#d_prov', '').catch(() => {});
    await page.selectOption('#d_prov', { index: 1 });
    await page.fill('#d_q', 'PAQ1'); await page.keyboard.press('Enter');
    await page.waitForSelector('#d_lines tbody tr');
    await page.selectOption('#d_lines [data-f="modo"]', 'p');
    await page.waitForSelector('#d_lines [data-f="porPaq"]');
    assert.strictEqual(await page.inputValue('#d_lines [data-f="porPaq"]'), '12', 'sugiere las unidades de la ficha');
    assert.strictEqual(await page.inputValue('#d_lines [data-f="costo"]'), '24000', 'convierte el costo unitario a costo del paquete');
    await page.fill('#d_lines [data-f="cant"]', '5');
    await page.fill('#d_lines [data-f="costo"]', '36000');
    await page.waitForSelector('#d_lines :text("= 60 unid.")');
    await page.waitForSelector('#d_foot :text("180.000")');
    await shot('22-compra-paquete');
    await page.click('#d_save');
    await page.waitForSelector('#toast:has-text("Mercadería ingresada")');
    const p1 = data('bootstrap').productos.find(p => p.Codigo === 'PAQ1');
    assert.strictEqual(p1.Stock, 60); assert.strictEqual(p1.Costo, 3000);
    await page.evaluate(() => load());
    await page.evaluate(() => { S.tab.ventas = 'nueva'; go('ventas'); });
    await page.waitForSelector('#pgrid .pc:has-text("Vaso de vidrio") .pk');
    assert.strictEqual((await page.textContent('#pgrid .pc:has-text("Vaso de vidrio") .pk')).trim(), 'P/12');
    await page.click('#pgrid .pc:has-text("Vaso de vidrio") .pk');
    await page.waitForSelector('#cartBox .cl:has-text("Vaso de vidrio")');
    assert.strictEqual(await page.evaluate(() => S.cart[0].cant), 12, 'P/12 agrega un paquete = 12 unidades');
    await page.click('#pgrid .pc:has-text("Vaso de vidrio")');
    assert.strictEqual(await page.evaluate(() => S.cart[0].cant), 13, 'tocar el producto sigue agregando una unidad');
    await shot('23-venta-paquete');
    await page.evaluate(() => { resetSale(); ventaNueva(document.querySelector('#vb')); });
    await page.evaluate(() => { S.tab.inv = 'stock'; go('inventario'); });
    await page.waitForSelector('#s_q');
    await page.fill('#s_q', 'Vaso de vidrio');
    await page.waitForSelector('#sl tbody tr:has-text("P/12")');
    assert.match(await page.textContent('#sl tbody tr'), /= 5 paq/, 'el inventario muestra cuántos paquetes completos hay');
    await shot('24-inventario-paquete');
    await nav('Productos');
    await page.uncheck('#p_low').catch(() => {});
    await page.fill('#p_q', 'Vaso de vidrio');
    await page.waitForSelector('#pl tbody tr:has-text("P/12")');
    await page.check('#pl tbody tr:has-text("Vaso de vidrio") [data-sel]');
    await page.click('#p_oc');
    await page.waitForSelector('#po_go');
    assert.strictEqual(await page.inputValue('#modal [data-m]'), 'p', 'los productos de paquete se piden por paquete');
    await page.selectOption('#modal tr:has-text("Vaso") [data-pv]', { index: 1 });
    await page.fill('#modal [data-q]', '3');
    await page.selectOption('#modal [data-m]', 'u');
    assert.strictEqual(await page.inputValue('#modal [data-q]'), '36', 'al pasar a unidades convierte la cantidad');
    await page.selectOption('#modal [data-m]', 'p');
    assert.strictEqual(await page.inputValue('#modal [data-q]'), '3');
    await shot('25-pedido-paquete');
    const antes = data('listar', { tabla: 'Ordenes' }).length;
    await page.click('#po_go');
    await page.waitForSelector('#modal h2:has-text("Pedido creado")');
    const oc = data('listar', { tabla: 'Ordenes' })[0];
    assert.strictEqual(data('listar', { tabla: 'Ordenes' }).length - antes, 1);
    const it = data('detalle', { tipo: 'orden', id: oc.ID }).items[0];
    assert.deepStrictEqual([it.Cant, it.Paq, it.PorPaq], [36, 3, 12]);
    await page.evaluate(() => closeModal());
  });

  await step('servicio técnico: título, repuesto del stock, mano de obra editable y ticket', async () => {
    data('guardar', { tabla: 'Productos', data: { Codigo: 'PANT15', Nombre: 'Pantalla iPhone 15', Categoria: 'Pantallas', Costo: 600000, Precio: 900000, StockInicial: 4 } });
    await page.evaluate(() => { S.tab.ventas = 'servicio'; return load().then(() => go('ventas')); });
    await page.waitForSelector('#sv_t');
    await shot('26-servicio-vacio');
    await page.click('#cobrar');
    await page.waitForSelector('#toast:has-text("título del servicio")');
    const opt = await page.locator('#sv_pick option', { hasText: 'Cambio de pantalla' }).getAttribute('value');
    await page.selectOption('#sv_pick', opt);
    assert.strictEqual(await page.inputValue('#sv_mo'), '150000', 'el trabajo frecuente propone la mano de obra');
    assert.strictEqual(await page.inputValue('#sv_t'), 'Cambio de pantalla', 'y el título');
    await page.fill('#sv_t', 'Cambio de pantalla iPhone 15');
    await page.fill('#sv_e', 'iPhone 15'); await page.fill('#sv_s', '356789012345678'); await page.fill('#sv_f', 'Pantalla rota por caída');
    await page.fill('#q', 'Pantalla iPhone'); await page.keyboard.press('Enter');
    await page.waitForSelector('#cartBox .cl:has-text("Pantalla iPhone 15")');
    await page.waitForSelector('#tots :text("Mano de obra")');
    assert.match(await page.textContent('#tots'), /Repuestos.*900\.000.*Mano de obra.*150\.000.*1\.050\.000/s);
    await page.fill('#sv_mo', '120000');
    await page.waitForSelector('#tots .big :text("1.020.000")');
    await shot('27-servicio-armado');
    await page.fill('#pm_0', '1020000');
    await page.click('#cobrar');
    await page.waitForSelector('#modal .tk');
    const tk = await page.textContent('#modal .tk');
    assert.match(tk, /SERVICIO TÉCNICO/); assert.match(tk, /Cambio de pantalla iPhone 15/); assert.match(tk, /Equipo: iPhone 15/);
    assert.match(tk, /Repuestos usados/); assert.match(tk, /Pantalla iPhone 15/); assert.match(tk, /Mano de obra.*120\.000/s); assert.match(tk, /Garantía/);
    assert.ok(tk.indexOf('Pantalla iPhone 15') < tk.indexOf('Mano de obra'), 'primero el repuesto y debajo la mano de obra');
    await shot('28-servicio-ticket');
    await page.click('#modal button:has-text("Cerrar")');
    assert.strictEqual(data('bootstrap').productos.find(p => p.Codigo === 'PANT15').Stock, 3, 'el repuesto salió del stock');
    await page.evaluate(() => { S.tab.ventasF = { desde: daysAgo(6), hasta: today(), q: '' }; });
    await page.click('#main [data-tab="hist"]');
    await page.waitForSelector('#vl tbody tr:has-text("Cambio de pantalla iPhone 15")');
    await page.fill('#v_q', '356789'); await page.waitForTimeout(500);
    assert.strictEqual(await page.locator('#vl tbody tr').count(), 1, 'se encuentra por IMEI');
    await shot('29-servicio-historial');
    // trabajos frecuentes: alta desde Más
    await page.evaluate(() => go('servicios'));
    await page.waitForSelector('#cr_new');
    await page.click('#cr_new');
    await page.fill('#f_Nombre', 'Cambio de altavoz'); await page.fill('#f_Precio', '60000');
    await page.click('#gsave');
    await page.waitForSelector('#cr_l :text("Cambio de altavoz")');
    assert.match(await page.textContent('#cr_l'), /60\.000/);
    await shot('30-trabajos-frecuentes');
  });

  await step('seguridad: textos hostiles en productos, clientes y proveedores no ejecutan código en ninguna pantalla', async () => {
    const mal = '<img src=x onerror="window.__xss=1">';
    const mal2 = '"><svg onload=window.__xss=2>';
    const mal3 = "');window.__xss=3;//";
    data('guardar', { tabla: 'Proveedores', data: { Nombre: mal2 + ' prov', Contacto: mal } });
    data('guardar', { tabla: 'Clientes', data: { Nombre: mal + ' cli', Direccion: mal2, RUC: mal3 } });
    data('guardar', { tabla: 'Productos', data: { Codigo: 'XSS1', Nombre: mal + mal2, Categoria: mal3, Costo: 1000, Precio: 2000, StockMin: 1, StockInicial: 5 } });
    data('venta', { items: [{ codigo: 'XSS1', cant: 1 }], pagos: [{ metodo: 'Efectivo', monto: 5000 }], obs: mal });
    await page.evaluate(() => { window.__xss = 0; return load(); });
    const vistas = ['ventas', 'compras', 'inventario', 'productos', 'clientes', 'reportes', 'proveedores', 'promos', 'datos', 'config', 'panel'];
    for (const v of vistas) {
      await page.evaluate(x => go(x), v);
      await page.waitForTimeout(150);
      for (const tab of await page.locator('#main [data-tab]').evaluateAll(els => els.map(e => e.dataset.tab))) {
        await page.click(`#main [data-tab="${tab}"]`).catch(() => {});
        await page.waitForTimeout(120);
      }
    }
    await page.evaluate(() => go('productos'));
    await page.uncheck('#p_low');
    await page.fill('#p_q', 'XSS1');
    await page.click('#pl button:has-text("Editar")');
    await page.waitForSelector('#gform');
    await page.evaluate(() => closeModal());
    await page.evaluate(() => { S.tab.ventas = 'nueva'; go('ventas'); });
    await page.waitForSelector('#pgrid');
    assert.strictEqual(await page.evaluate(() => window.__xss), 0, 'ningún texto hostil ejecutó código');
    assert.strictEqual(await page.locator('#main img[src="x"]').count(), 0, 'no se inyectaron etiquetas');
    data('eliminar', { tabla: 'Productos', key: { Codigo: 'XSS1' }, activo: 'NO' });
    await page.evaluate(() => load());
  });

  await step('celular (vertical): barra inferior, carrito desplegable y sin desbordes', async () => {
    await page.setViewportSize({ width: 390, height: 844 });
    try {
    await page.evaluate(() => go('ventas'));
    await page.waitForSelector('#pgrid .pc');
    assert.ok(await page.isVisible('#tabbar'), 'barra inferior visible');
    assert.ok(await page.isHidden('#nav a[data-v="ventas"]'), 'el menú superior se oculta');
    assert.ok(await page.isVisible('#cartBar'));
    await page.click('#pgrid .pc >> nth=0');
    await page.waitForFunction(() => /1 producto/.test(document.querySelector('#cartBar .t').textContent)).catch(async e => { throw new Error(e.message.split('\n')[0] + ' | toast=' + (await page.locator('#toast').textContent()) + ' | bar=' + (await page.locator('#cartBar').textContent()) + ' | cart=' + (await page.evaluate(() => JSON.stringify(S.cart)))); });
    assert.ok(await page.evaluate(() => document.querySelector('#cartp').getBoundingClientRect().top >= window.innerHeight), 'el carrito está fuera de pantalla hasta abrirlo');
    await shot('16-celular-ventas');
    await page.click('#cartOpen');
    await page.waitForSelector('#cartp.open #cobrar');
    await page.waitForTimeout(350);
    await shot('17-celular-carrito');
    await page.click('#cartClose');
    await page.waitForFunction(() => document.querySelector('#cartp').getBoundingClientRect().top >= window.innerHeight);
    await page.evaluate(() => { resetSale(); ventaNueva(document.querySelector('#vb')); });
    const ancho = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(ancho <= 392, 'sin desplazamiento horizontal (ancho ' + ancho + ')');
    await page.click('#tabbar [data-v="_mas"]');
    await page.waitForSelector('#more.on a:has-text("Configuración")');
    await shot('18-celular-mas');
    await page.click('#more a:has-text("Productos")').catch(() => {});
    await page.evaluate(() => document.querySelector('#more').classList.remove('on'));
    await page.click('#tabbar [data-v="productos"]');
    await page.waitForSelector('#p_new');
    await page.click('#p_new');
    await page.waitForSelector('#fh_cam');
    assert.ok(await page.isVisible('#fh_cam'), 'botón de cámara disponible en el celular');
    assert.ok((await page.getAttribute('#fh_f1', 'capture')) === 'environment', 'abre la cámara trasera');
    await shot('19-celular-nuevo-producto');
    await page.evaluate(() => closeModal());
    const ancho2 = await page.evaluate(() => document.documentElement.scrollWidth);
    assert.ok(ancho2 <= 392, 'productos sin desborde horizontal (ancho ' + ancho2 + ')');
    } finally { await page.setViewportSize({ width: 1280, height: 900 }); }
  });

  await step('sesión vencida vuelve al login', async () => {
    ctx.CacheService.getScriptCache().remove('tok_' + (await page.evaluate(() => S.token)));
    await nav('Panel');
    await page.waitForSelector('#login:not([hidden])');
    assert.match(await page.textContent('#loginErr'), /venció/);
  });

  assert.strictEqual(errors.length, 0, 'errores en consola:\n' + errors.join('\n'));
  await browser.close();
  console.log(process.exitCode ? '\nCon fallos' : '\nInterfaz OK');
})().catch(e => { console.error(e); process.exit(1); });
