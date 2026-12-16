'use strict';
/**
 * Prueba la lógica de Code.gs con un mock en memoria de SpreadsheetApp y servicios de Apps Script.
 * Ejecutar: node stock-system-servicio-tecnico/tests/server.test.js
 */
const vm = require('vm');
const assert = require('assert');

const { makeContext } = require('./mock');

let passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.error('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
}

const ctx = makeContext();
const run = code => vm.runInContext(code, ctx);
ctx.setup();
const login = ctx.login('1234');
const call = (action, p) => ctx.api(login.token, action, p);
const ok = (action, p) => { const r = call(action, p); assert.ok(r.ok, `${action}: ${r.error}`); return r.data; };
const fail = (action, p, re) => { const r = call(action, p); assert.ok(!r.ok, `${action} debía fallar`); if (re) assert.match(r.error, re); };
const prod = code => ok('bootstrap').productos.find(p => p.Codigo === code);

console.log('Control de Stock - servidor');

test('login: código correcto, incorrecto y sesión', () => {
  assert.ok(login.ok && login.codigoPorDefecto);
  assert.strictEqual(ctx.login('9999').ok, false);
  assert.strictEqual(ctx.api('token-falso', 'bootstrap', {}).error, 'SESION');
});

test('login: bloqueo tras 5 intentos fallidos', () => {
  const c2 = makeContext();
  c2.setup();
  for (let i = 0; i < 5; i++) c2.login('mal');
  const r = c2.login('1234');
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /Demasiados intentos/);
});

test('cambiar código de acceso', () => {
  fail('cambiarCodigo', { actual: 'zzzz', nuevo: 'abcd' }, /no coincide/);
  fail('cambiarCodigo', { actual: '1234', nuevo: '12' }, /al menos 6/);
  fail('cambiarCodigo', { actual: '1234', nuevo: '123456' }, /fácil de adivinar/);
  fail('cambiarCodigo', { actual: '1234', nuevo: 'aaaaaaa' }, /fácil de adivinar/);
  ok('cambiarCodigo', { actual: '1234', nuevo: 'bazar2026' });
  assert.ok(ctx.login('bazar2026').ok);
  assert.strictEqual(ctx.login('1234').ok, false);
});

test('setup crea cliente ocasional y listas', () => {
  const b = ok('bootstrap');
  assert.strictEqual(b.clientes[0].ID, 'CLI-0000');
  assert.strictEqual(b.listas.map(l => l.Nombre).join(), 'Minorista,Mayorista');
  assert.ok(!('CodigoHash' in b.cfg) && !('Salt' in b.cfg));
});

test('productos: alta, stock inicial y validaciones', () => {
  ok('guardar', { tabla: 'Proveedores', data: { Nombre: 'Importadora Sol' } });
  const prov = ok('bootstrap').proveedores[0];
  assert.strictEqual(prov.ID, 'PRV-0001');
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'TAZ', CodigoBarras: '7890001', Nombre: 'Taza', Categoria: 'Cocina', Costo: 10000, Precio: 22000, IVA: 10, StockMin: 5, StockInicial: 20, ProveedorID: prov.ID } });
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'CAJ', Nombre: 'Caja regalo', Categoria: 'Regalos', Costo: 2000, Precio: 5000, IVA: 5, StockMin: 0, StockInicial: 50 } });
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'CIN', Nombre: 'Cinta', Categoria: 'Regalos', Costo: 500, Precio: 1000, IVA: 0, StockInicial: 100 } });
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'KIT', Nombre: 'Kit regalo', Categoria: 'Regalos', Costo: 0, Precio: 15000, IVA: 10, StockInicial: 0 } });
  assert.strictEqual(prod('TAZ').Stock, 20);
  fail('guardar', { tabla: 'Productos', data: { Codigo: 'X1', CodigoBarras: '7890001', Nombre: 'Dup' } }, /código de barras ya lo usa/);
  fail('guardar', { tabla: 'Productos', data: { Codigo: 'X2', Nombre: 'Mal', IVA: 7 } }, /IVA/);
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'TAZ', Precio: 23000 } });
  assert.strictEqual(prod('TAZ').Stock, 20, 'editar no debe tocar el stock');
  assert.strictEqual(prod('TAZ').Precio, 23000);
  assert.strictEqual(prod('TAZ').Nombre, 'Taza');
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'TAZ', Precio: 22000 } });
});

test('venta: IVA, pago múltiple, vuelto y stock', () => {
  const r = ok('venta', {
    items: [{ codigo: 'TAZ', cant: 2, precio: 22000 }, { codigo: 'CAJ', cant: 2, precio: 5000 }, { codigo: 'CIN', cant: 1, precio: 1000 }],
    pagos: [{ metodo: 'Transferencia', monto: 30000, ref: 'TRF-1' }, { metodo: 'Efectivo', monto: 30000 }]
  });
  assert.strictEqual(r.venta.Total, 55000);
  assert.strictEqual(r.venta.Gravada10, 44000);
  assert.strictEqual(r.venta.IVA10, 4000);
  assert.strictEqual(r.venta.Gravada5, 10000);
  assert.strictEqual(r.venta.IVA5, 476);
  assert.strictEqual(r.venta.Exenta, 1000);
  assert.strictEqual(r.venta.Vuelto, 5000);
  assert.strictEqual(r.venta.ID, '001-001-0000001');
  assert.strictEqual(r.venta.ClienteID, 'CLI-0000');
  const cob = r.cobros.reduce((a, c) => a + c.Monto, 0);
  assert.strictEqual(cob, 55000);
  assert.strictEqual(prod('TAZ').Stock, 18);
});

test('venta: errores (stock, pago insuficiente, pagos no efectivo)', () => {
  fail('venta', { items: [{ codigo: 'TAZ', cant: 999, precio: 1 }], pagos: [{ metodo: 'Efectivo', monto: 999 }] }, /Stock insuficiente/);
  fail('venta', { items: [{ codigo: 'TAZ', cant: 1, precio: 22000 }], pagos: [{ metodo: 'Efectivo', monto: 1000 }] }, /no cubre/);
  fail('venta', { items: [{ codigo: 'TAZ', cant: 1, precio: 22000 }], pagos: [{ metodo: 'Transferencia', monto: 30000 }] }, /superan/);
  fail('venta', { items: [], pagos: [] }, /no tiene productos/);
  assert.strictEqual(prod('TAZ').Stock, 18, 'una venta fallida no debe mover stock');
});

test('promociones, lista mayorista y descuento global', () => {
  ok('guardar', { tabla: 'Promociones', data: { Nombre: '2x1 cajas', Alcance: 'Producto', Valor: 'CAJ', Lleva: 2, Paga: 1 } });
  ok('guardar', { tabla: 'Promociones', data: { Nombre: '10% cocina', Alcance: 'Categoria', Valor: 'cocina', Porcentaje: 10 } });
  fail('guardar', { tabla: 'Promociones', data: { Nombre: 'mala', Alcance: 'Todo' } }, /porcentaje/);
  const r = ok('venta', {
    items: [{ codigo: 'CAJ', cant: 4, precio: 5000 }, { codigo: 'TAZ', cant: 1, precio: 22000 }],
    pagos: [{ metodo: 'Efectivo', monto: 100000 }]
  });
  const caj = r.items.find(i => i.Codigo === 'CAJ');
  const taz = r.items.find(i => i.Codigo === 'TAZ');
  assert.strictEqual(caj.Neto, 10000, '4 cajas con 2x1 pagan 2');
  assert.strictEqual(taz.Neto, 19800, '10% sobre la taza');
  const r2 = ok('venta', { items: [{ codigo: 'CIN', cant: 10, precio: 1000 }], descGlobalPct: 10, pagos: [{ metodo: 'Efectivo', monto: 9000 }] });
  assert.strictEqual(r2.venta.Total, 9000);
  assert.strictEqual(r2.venta.Descuento, 1000);
  ok('guardar', { tabla: 'PreciosLista', data: { Lista: 'Mayorista', Codigo: 'TAZ', Precio: 17000 } });
  ok('guardar', { tabla: 'Clientes', data: { Nombre: 'Regalería Luz', RUC: '800-1', Lista: 'Mayorista' } });
  const cli = ok('bootstrap').clientes.find(c => c.Nombre === 'Regalería Luz');
  const r3_ = ok('venta', { clienteId: cli.ID, items: [{ codigo: 'CAJ', cant: 1 }, { codigo: 'TAZ', cant: 1 }], pagos: [{ metodo: 'Efectivo', monto: 50000 }] });
  assert.strictEqual(r3_.items.find(i => i.Codigo === 'TAZ').Precio, 17000, 'precio especial de lista');
  assert.strictEqual(r3_.items.find(i => i.Codigo === 'CAJ').Precio, 4250, 'mayorista -15%');
});

test('anulación de venta restaura stock y revierte cobros', () => {
  const antes = prod('TAZ').Stock;
  const v = ok('venta', { items: [{ codigo: 'TAZ', cant: 3, precio: 22000 }], pagos: [{ metodo: 'Efectivo', monto: 100000 }] });
  assert.strictEqual(prod('TAZ').Stock, antes - 3);
  ok('anularVenta', { id: v.venta.ID, motivo: 'error de carga' });
  assert.strictEqual(prod('TAZ').Stock, antes);
  const d = ok('detalle', { tipo: 'venta', id: v.venta.ID });
  assert.strictEqual(d.venta.Estado, 'Anulada');
  assert.strictEqual(d.cobros.reduce((a, c) => a + c.Monto, 0), 0);
  fail('anularVenta', { id: v.venta.ID }, /ya está anulada/);
});

test('devolución parcial de venta', () => {
  const v = ok('venta', { items: [{ codigo: 'CIN', cant: 5, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 5000 }] });
  const antes = prod('CIN').Stock;
  const d = ok('devolverVenta', { id: v.venta.ID, items: [{ codigo: 'CIN', cant: 2 }], metodo: 'Efectivo', motivo: 'no le gustó' });
  assert.strictEqual(d.total, 2000);
  assert.strictEqual(d.estado, 'Devolución parcial');
  assert.strictEqual(prod('CIN').Stock, antes + 2);
  fail('devolverVenta', { id: v.venta.ID, items: [{ codigo: 'CIN', cant: 4 }] }, /mayor a lo vendido/);
  ok('devolverVenta', { id: v.venta.ID, items: [{ codigo: 'CIN', cant: 3 }], reingresa: false });
  assert.strictEqual(prod('CIN').Stock, antes + 2, 'sin reingreso no suma stock');
  assert.strictEqual(ok('detalle', { tipo: 'venta', id: v.venta.ID }).venta.Estado, 'Devuelta');
});

test('compra: entrada, costo ponderado, nuevo precio, anulación y devolución', () => {
  const prov = ok('bootstrap').proveedores[0].ID;
  const stock0 = prod('CAJ').Stock;
  const costo0 = prod('CAJ').Costo;
  const c = ok('compra', { proveedorId: prov, factura: '001-001-55', items: [{ codigo: 'CAJ', cant: stock0, costo: costo0 + 2000, precio: 6000 }] });
  assert.strictEqual(prod('CAJ').Stock, stock0 * 2);
  assert.strictEqual(prod('CAJ').Costo, costo0 + 1000, 'costo promedio ponderado');
  assert.strictEqual(prod('CAJ').Precio, 6000);
  assert.strictEqual(c.compra.Total, stock0 * (costo0 + 2000));
  ok('devolverCompra', { id: c.compra.ID, items: [{ codigo: 'CAJ', cant: 5 }], motivo: 'defectuosas' });
  assert.strictEqual(prod('CAJ').Stock, stock0 * 2 - 5);
  fail('devolverCompra', { id: c.compra.ID, items: [{ codigo: 'CAJ', cant: stock0 }] }, /mayor a lo comprado/);
  ok('anularCompra', { id: c.compra.ID, motivo: 'duplicada' });
  assert.strictEqual(prod('CAJ').Stock, stock0);
  fail('compra', { proveedorId: '', items: [] }, /proveedor/);
});

test('órdenes de compra: crear, recibir y no recibir dos veces', () => {
  const prov = ok('bootstrap').proveedores[0].ID;
  const o = ok('crearOrden', { proveedorId: prov, items: [{ codigo: 'TAZ', cant: 10 }] });
  assert.strictEqual(o.orden.Total, 100000);
  const antes = prod('TAZ').Stock;
  ok('recibirOrden', { id: o.orden.ID, factura: 'F-9', items: [{ codigo: 'TAZ', cant: 8, costo: 10000 }] });
  assert.strictEqual(prod('TAZ').Stock, antes + 8);
  assert.strictEqual(ok('detalle', { tipo: 'orden', id: o.orden.ID }).orden.Estado, 'Parcial', 'llegó 8 de 10');
  assert.strictEqual(ok('alertas').length >= 0, true);
  const resto = ok('recibirOrden', { id: o.orden.ID, factura: 'F-10' });
  assert.strictEqual(resto.estado, 'Recibida');
  assert.strictEqual(prod('TAZ').Stock, antes + 10, 'el saldo pendiente (2) se recibe con una segunda entrega');
  fail('recibirOrden', { id: o.orden.ID }, /pendientes/);
  fail('recibirOrden', { id: 'OC-99999' }, /no encontrada/);
  const o2 = ok('crearOrden', { proveedorId: prov, items: [{ codigo: 'TAZ', cant: 1 }] });
  ok('estadoOrden', { id: o2.orden.ID, estado: 'Cancelada' });
  fail('recibirOrden', { id: o2.orden.ID }, /pendientes/);
});

test('ajustes: merma, rotura, ajuste y conteo físico', () => {
  const s0 = prod('CIN').Stock;
  ok('ajustar', { codigo: 'CIN', tipo: 'Merma', cantidad: 3, motivo: 'humedad' });
  assert.strictEqual(prod('CIN').Stock, s0 - 3);
  ok('ajustar', { codigo: 'CIN', tipo: 'Rotura', cantidad: 2 });
  assert.strictEqual(prod('CIN').Stock, s0 - 5);
  ok('ajustar', { codigo: 'CIN', tipo: 'Ajuste', cantidad: 10 });
  assert.strictEqual(prod('CIN').Stock, s0 + 5);
  ok('ajustar', { codigo: 'CIN', tipo: 'Conteo', cantidad: 40 });
  assert.strictEqual(prod('CIN').Stock, 40);
  const r = ok('conteoLote', { items: [{ codigo: 'CIN', contado: 40 }, { codigo: 'CAJ', contado: 7 }, { codigo: 'TAZ', contado: '' }] });
  assert.strictEqual(r.ajustados, 1, 'solo cuenta las diferencias');
  assert.strictEqual(prod('CAJ').Stock, 7);
  fail('ajustar', { codigo: 'CIN', tipo: 'Merma', cantidad: 9999 }, /Stock insuficiente/);
  assert.ok(ok('listar', { tabla: 'Ajustes' }).length >= 5);
});

test('transformación: combinar insumos en un producto nuevo', () => {
  ok('ajustar', { codigo: 'CAJ', tipo: 'Conteo', cantidad: 20 });
  ok('ajustar', { codigo: 'CIN', tipo: 'Conteo', cantidad: 50 });
  const t = ok('transformar', { codigoFinal: 'KIT', cantidad: 5, insumos: [{ codigo: 'CAJ', cant: 5 }, { codigo: 'CIN', cant: 10 }] });
  assert.strictEqual(prod('KIT').Stock, 5);
  assert.strictEqual(prod('CAJ').Stock, 15);
  assert.strictEqual(prod('CIN').Stock, 40);
  const esperado = Math.round((5 * prod('CAJ').Costo + 10 * prod('CIN').Costo) / 5);
  assert.strictEqual(t.costoUnit, esperado);
  assert.strictEqual(prod('KIT').Costo, esperado);
  fail('transformar', { codigoFinal: 'KIT', cantidad: 1, insumos: [{ codigo: 'KIT', cant: 1 }] }, /mismo producto/);
  fail('transformar', { codigoFinal: 'KIT', cantidad: 1, insumos: [{ codigo: 'CIN', cant: 1000 }] }, /Stock insuficiente/);
  ok('guardar', { tabla: 'Recetas', data: { Nombre: 'Kit básico', CodigoFinal: 'KIT', Rinde: 1, Insumos: [{ codigo: 'CAJ', cant: 1 }, { codigo: 'CIN', cant: 2 }] } });
  const rec = ok('bootstrap').recetas[0];
  assert.strictEqual(rec.ID, 'RC-001');
  assert.strictEqual(rec.Insumos.length, 2);
});

test('alertas de stock mínimo y órdenes sugeridas', () => {
  ok('ajustar', { codigo: 'TAZ', tipo: 'Conteo', cantidad: 3 });
  const a = ok('alertas');
  const taz = a.find(x => x.codigo === 'TAZ');
  assert.ok(taz && taz.sugerida >= 7, 'sugiere al menos hasta 2x el mínimo');
  // La reposición sugerida se pide con el mismo pedido de compra que se arma desde Productos.
  const r = ok('pedidoCompra', { items: [{ codigo: 'TAZ', cant: taz.sugerida }] });
  assert.strictEqual(r.ordenes.length, 1);
  fail('pedidoCompra', { items: [{ codigo: 'CIN', cant: 5 }] }, /Elegí un proveedor/);
  fail('ordenesSugeridas', {}, /Acción desconocida/);
});

test('reportes y dashboard', () => {
  const rep = ok('reporte', {});
  assert.ok(rep.totales.ventas > 0 && rep.totales.tickets === 4, 'anulada y devuelta total no cuentan');
  assert.strictEqual(rep.porProducto.reduce((a, x) => a + x.total, 0), rep.totales.ventas);
  assert.ok(rep.porMetodo.find(m => m.metodo === 'Efectivo'));
  assert.ok(rep.totales.devoluciones > 0);
  const d = ok('dashboard');
  assert.strictEqual(d.serie.length, 14);
  assert.strictEqual(d.hoy.total, rep.totales.ventas, 'todo se vendió hoy');
  assert.ok(d.stockBajo >= 1 && d.valorCosto > 0);
  const rot = ok('rotacion', { dias: 90 });
  assert.ok(rot.find(x => x.codigo === 'TAZ').salidasN >= 2);
});

test('importar y exportar', () => {
  const r = ok('importar', { tabla: 'Productos', filas: [
    { Codigo: 'VEL', Nombre: 'Vela aromática', Categoria: 'Decoración', Costo: 3000, Precio: 9000, IVA: 10, Stock: 999 },
    { Codigo: 'TAZ', Precio: 24000 },
    { Codigo: 'MAL', Nombre: '', IVA: 10 }
  ] });
  assert.strictEqual(r.creados, 1);
  assert.strictEqual(r.actualizados, 1);
  assert.strictEqual(r.errores.length, 1);
  assert.strictEqual(prod('VEL').Stock, 0, 'el stock no se importa');
  assert.strictEqual(prod('TAZ').Precio, 24000);
  const ex = ok('exportar', { tabla: 'Productos' });
  assert.strictEqual(ex.cols[0], 'Codigo');
  assert.ok(ex.rows.length >= 5);
  fail('exportar', { tabla: 'Config' });
});

test('eliminar: baja lógica y protecciones', () => {
  ok('eliminar', { tabla: 'Productos', key: { Codigo: 'VEL' } });
  assert.strictEqual(prod('VEL').Activo, 'NO');
  fail('venta', { items: [{ codigo: 'VEL', cant: 1, precio: 1 }], pagos: [] }, /inválido/);
  ok('eliminar', { tabla: 'Productos', key: { Codigo: 'VEL' }, activo: 'SI' });
  assert.strictEqual(prod('VEL').Activo, 'SI');
  fail('eliminar', { tabla: 'Clientes', key: { ID: 'CLI-0000' } }, /ocasional/);
  fail('eliminar', { tabla: 'ListasPrecios', key: { Nombre: 'Minorista' } }, /no se puede/);
  ok('eliminar', { tabla: 'Promociones', key: { ID: 'PR-001' } });
  assert.strictEqual(ok('bootstrap').promos.length, 1);
});

test('configuración: solo claves permitidas', () => {
  ok('guardarConfig', { valores: { Negocio: 'Bazar Luna', CodigoHash: 'hack', StockNegativo: 'SI' } });
  const c = ok('bootstrap').cfg;
  assert.strictEqual(c.Negocio, 'Bazar Luna');
  const venta = ok('venta', { items: [{ codigo: 'KIT', cant: 6, precio: 15000 }], pagos: [{ metodo: 'Efectivo', monto: 90000 }] });
  assert.ok(venta.venta.Total === 90000, 'con stock negativo permitido la venta pasa');
  assert.ok(ctx.login('bazar2026').ok, 'el hash del código no fue alterado');
});

test('listar por rango de fechas', () => {
  const hoy = run('shiftDate(0)');
  assert.ok(ok('listar', { tabla: 'Ventas', desde: hoy, hasta: hoy }).length >= 6);
  assert.strictEqual(ok('listar', { tabla: 'Ventas', desde: '2000-01-01', hasta: '2000-01-02' }).length, 0);
  fail('listar', { tabla: 'Config' }, /no permitida/);
});


/* ===================== mejoras ===================== */
const raw = (action, p) => call(action, p);
const sheetRow = code => run(`(function(){ resetRun(); return readAll('Productos').find(function(p){return p.Codigo==='${code}';})._row; })()`);

test('hoja de 1000 filas: el historial sigue creciendo sin errores', () => {
  ok('guardarConfig', { valores: { StockNegativo: 'NO' } });
  const antes = ok('listar', { tabla: 'Movimientos', limit: 5000 }).length;
  for (let i = 0; i < 1010; i++) ok('ajustar', { codigo: 'CIN', tipo: 'Ajuste', cantidad: i % 2 ? -1 : 1 });
  const movs = ok('listar', { tabla: 'Movimientos', limit: 5000 }).length;
  assert.strictEqual(movs, antes + 1010);
  assert.ok(run("sheet('Movimientos').getMaxRows()") > 1000, 'la hoja se amplió');
  const v = ok('venta', { items: [{ codigo: 'CIN', cant: 1, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 1000 }] });
  assert.ok(v.venta.ID);
});

test('números correlativos: una operación fallida no consume número', () => {
  const t1 = ok('venta', { items: [{ codigo: 'CIN', cant: 1, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 1000 }] }).venta.ID;
  fail('venta', { items: [{ codigo: 'CIN', cant: 1, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 5 }] }, /no cubre/);
  fail('venta', { items: [{ codigo: 'CIN', cant: 99999, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 5 }] }, /Stock insuficiente/);
  const t2 = ok('venta', { items: [{ codigo: 'CIN', cant: 1, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 1000 }] }).venta.ID;
  assert.strictEqual(Number(t2.slice(-7)), Number(t1.slice(-7)) + 1);
  const prov = ok('bootstrap').proveedores[0].ID;
  const c1 = ok('compra', { proveedorId: prov, items: [{ codigo: 'CIN', cant: 1, costo: 500 }] }).compra.ID;
  fail('compra', { proveedorId: prov, items: [{ codigo: 'CIN', cant: 1, costo: 500 }, { codigo: 'NOEXISTE', cant: 1, costo: 1 }] }, /inexistente/);
  const c2 = ok('compra', { proveedorId: prov, items: [{ codigo: 'CIN', cant: 1, costo: 500 }] }).compra.ID;
  assert.strictEqual(Number(c2.slice(2)), Number(c1.slice(2)) + 1);
  const movs = ok('listar', { tabla: 'Movimientos', limit: 50 });
  assert.ok(movs.filter(m => m.Tipo === 'Venta').every(m => /^001-001-\d{7}$/.test(m.Referencia)), 'las referencias de stock llevan el número final');
});

test('operador: queda registrado en ventas, movimientos y ajustes', () => {
  assert.strictEqual(ok('operador', { nombre: 'María' }).operador, 'María');
  const v = ok('venta', { items: [{ codigo: 'CIN', cant: 1, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 1000 }] });
  assert.strictEqual(v.venta.Operador, 'María');
  ok('ajustar', { codigo: 'CIN', tipo: 'Merma', cantidad: 1 });
  assert.strictEqual(ok('listar', { tabla: 'Ajustes', limit: 1 })[0].Operador, 'María');
  assert.strictEqual(ok('listar', { tabla: 'Movimientos', limit: 1 })[0].Operador, 'María');
  ok('anularVenta', { id: v.venta.ID, motivo: 'prueba' });
  assert.match(ok('detalle', { tipo: 'venta', id: v.venta.ID }).venta.Obs, /Anulada por María/);
  ok('operador', { nombre: '' });
  assert.strictEqual(ok('venta', { items: [{ codigo: 'CIN', cant: 1, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 1000 }] }).venta.Operador, '');
});

test('validaciones de venta: cliente de baja y precio editado', () => {
  ok('guardar', { tabla: 'Clientes', data: { Nombre: 'Moroso SA' } });
  const cli = ok('bootstrap').clientes.find(c => c.Nombre === 'Moroso SA');
  ok('eliminar', { tabla: 'Clientes', key: { ID: cli.ID } });
  fail('venta', { clienteId: cli.ID, items: [{ codigo: 'CIN', cant: 1, precio: 1000 }], pagos: [{ metodo: 'Efectivo', monto: 1000 }] }, /dado de baja/);
  fail('venta', { items: [{ codigo: 'CIN', cant: 1, precio: -5 }], pagos: [] }, /Precio inválido/);
  const r = ok('venta', { items: [{ codigo: 'TAZ', cant: 1, precio: 20000 }], pagos: [{ metodo: 'Efectivo', monto: 20000 }] });
  assert.strictEqual(r.items[0].Precio, 20000);
  assert.strictEqual(r.items[0].PrecioLista, prod('TAZ').Precio, 'se guarda el precio de lista para detectar precios modificados');
});

test('reposición descuenta lo ya pedido', () => {
  ok('ajustar', { codigo: 'TAZ', tipo: 'Conteo', cantidad: 2 });
  const prov = ok('bootstrap').proveedores[0].ID;
  const antes = ok('alertas').find(x => x.codigo === 'TAZ');
  const o = ok('crearOrden', { proveedorId: prov, items: [{ codigo: 'TAZ', cant: 4 }] });
  const desp = ok('alertas').find(x => x.codigo === 'TAZ');
  assert.strictEqual(desp.pedido, antes.pedido + 4);
  assert.strictEqual(desp.sugerida, Math.max(0, antes.sugerida - 4));
  ok('estadoOrden', { id: o.orden.ID, estado: 'Cancelada' });
  assert.strictEqual(ok('alertas').find(x => x.codigo === 'TAZ').pedido, antes.pedido, 'una orden cancelada ya no cuenta');
  const o2 = ok('crearOrden', { proveedorId: prov, items: [{ codigo: 'TAZ', cant: 10 }] });
  ok('recibirOrden', { id: o2.orden.ID, items: [{ codigo: 'TAZ', cant: 3 }] });
  assert.strictEqual(ok('detalle', { tipo: 'orden', id: o2.orden.ID }).items[0].Recibido, 3);
  ok('estadoOrden', { id: o2.orden.ID, estado: 'Cancelada' });
  assert.strictEqual(ok('detalle', { tipo: 'orden', id: o2.orden.ID }).orden.Estado, 'Cancelada');
  ok('estadoOrden', { id: o2.orden.ID, estado: 'Pendiente' });
  assert.strictEqual(ok('detalle', { tipo: 'orden', id: o2.orden.ID }).orden.Estado, 'Parcial');
});

test('auditoría de stock detecta y corrige ediciones manuales', () => {
  assert.strictEqual(ok('auditoriaStock').diferencias.length, 0, 'sin tocar la hoja, todo coincide');
  const row = sheetRow('CAJ');
  run(`sheet('Productos').getRange(${row}, 12).setValue(999); resetRun();`);
  const a = ok('auditoriaStock');
  assert.strictEqual(a.diferencias.length, 1);
  assert.strictEqual(a.diferencias[0].codigo, 'CAJ');
  assert.strictEqual(a.diferencias[0].stock, 999);
  fail('corregirStock', { codigos: ['TAZ'] }, /No hay diferencias/);
  const r = ok('corregirStock', { codigos: ['CAJ'] });
  assert.strictEqual(r.corregidos, 1);
  assert.strictEqual(prod('CAJ').Stock, a.diferencias[0].calculado);
  assert.strictEqual(ok('auditoriaStock').diferencias.length, 0);
  assert.strictEqual(ok('listar', { tabla: 'Ajustes', limit: 1 })[0].Tipo, 'Auditoría');
});

test('precios: ajuste masivo con redondeo y bitácora de cambios', () => {
  const antes = { CAJ: prod('CAJ').Precio, CIN: prod('CIN').Precio, TAZ: prod('TAZ').Precio };
  fail('ajustarPrecios', { porcentaje: 0 }, /porcentaje/);
  fail('ajustarPrecios', { porcentaje: 1000 }, /porcentaje/);
  fail('ajustarPrecios', { porcentaje: 10, categoria: 'Inexistente' }, /Ningún producto/);
  const r = ok('ajustarPrecios', { porcentaje: 10, categoria: 'regalos', redondeo: 500 });
  assert.ok(r.cambiados >= 1);
  assert.strictEqual(prod('TAZ').Precio, antes.TAZ, 'otra categoría no cambia');
  assert.strictEqual(prod('CAJ').Precio % 500, 0);
  assert.ok(prod('CAJ').Precio > antes.CAJ);
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'TAZ', Precio: antes.TAZ + 1000 } });
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'TAZ', Precio: antes.TAZ } });
  const log = ok('exportar', { tabla: 'CambiosPrecio' });
  assert.ok(log.rows.length >= r.cambiados + 2);
  assert.ok(log.rows.some(f => f[2] === 'TAZ' && f[6] === 'Edición'));
  assert.ok(log.rows.some(f => String(f[6]).startsWith('Ajuste masivo')));
});

test('buscar ventas por producto, cliente y ticket', () => {
  const hoy = run('shiftDate(0)');
  const todas = ok('buscarVentas', { desde: hoy, hasta: hoy });
  assert.ok(todas.total > 10);
  const porProd = ok('buscarVentas', { desde: hoy, hasta: hoy, q: 'taza' });
  assert.ok(porProd.total >= 1 && porProd.total < todas.total);
  const id = porProd.ventas[0].ID;
  assert.strictEqual(ok('buscarVentas', { desde: hoy, hasta: hoy, q: id.slice(-7) }).ventas[0].ID, id);
  assert.ok(ok('buscarVentas', { desde: hoy, hasta: hoy, q: 'regalería luz' }).total >= 1);
  assert.strictEqual(ok('buscarVentas', { desde: hoy, hasta: hoy, q: 'zzzz-nada' }).total, 0);
});

test('sincronización: las operaciones devuelven los productos que tocaron', () => {
  ok('ajustar', { codigo: 'KIT', tipo: 'Conteo', cantidad: 10 });
  const r = raw('venta', { items: [{ codigo: 'CIN', cant: 2, precio: 1000 }, { codigo: 'KIT', cant: 1, precio: 15000 }], pagos: [{ metodo: 'Efectivo', monto: 17000 }] });
  assert.ok(r.ok);
  assert.strictEqual(JSON.stringify(r.sync.productos.map(p => p.Codigo).sort()), '["CIN","KIT"]');
  assert.strictEqual(r.sync.productos.find(p => p.Codigo === 'CIN').Stock, prod('CIN').Stock);
  assert.strictEqual(raw('bootstrap', {}).sync, undefined);
  const p = ok('productos');
  assert.ok(Array.isArray(p.productos) && /^\d{4}-\d{2}-\d{2} /.test(p.ahora));
  assert.match(ok('bootstrap').ahora, /^\d{4}-\d{2}-\d{2} /);
});

test('conteo masivo y ventas grandes escriben en lote', () => {
  const items = [];
  for (let i = 0; i < 9; i++) {
    ok('guardar', { tabla: 'Productos', data: { Codigo: 'LOT' + i, Nombre: 'Lote ' + i, Precio: 1000, StockInicial: 5 } });
    items.push({ codigo: 'LOT' + i, cant: 1, precio: 1000 });
  }
  const r = raw('venta', { items, pagos: [{ metodo: 'Efectivo', monto: 9000 }] });
  assert.ok(r.ok, r.error);
  assert.strictEqual(r.sync.productos.length, 9);
  assert.strictEqual(prod('LOT3').Stock, 4);
  assert.strictEqual(prod('LOT8').Stock, 4);
  assert.strictEqual(prod('CIN').Nombre, 'Cinta', 'el resto de la tabla quedó intacto');
});


const PNG = 'data:image/png;base64,' + Buffer.from('imagen-de-prueba').toString('base64');

test('fotos: subir a Drive, reemplazar y quitar', () => {
  fail('subirFoto', { codigo: 'TAZ', imagen: 'data:text/html;base64,AAAA' }, /JPG, PNG o WebP/);
  fail('subirFoto', { codigo: 'NOEXISTE', imagen: PNG }, /inexistente/);
  const r = ok('subirFoto', { codigo: 'TAZ', imagen: PNG });
  assert.ok(r.foto && r.compartida);
  assert.strictEqual(prod('TAZ').Foto, r.foto);
  assert.strictEqual(ctx.DriveApp._files[r.foto].sharing, 'ANYONE_WITH_LINKVIEW');
  const r2 = ok('subirFoto', { codigo: 'TAZ', imagen: PNG });
  assert.notStrictEqual(r2.foto, r.foto);
  assert.strictEqual(ctx.DriveApp._files[r.foto].trashed, true, 'la foto anterior se manda a la papelera');
  assert.ok(call('subirFoto', { codigo: 'TAZ', imagen: PNG }).sync.productos[0].Foto, 'sync trae la foto');
  ok('quitarFoto', { codigo: 'TAZ' });
  assert.strictEqual(prod('TAZ').Foto, '');
});

test('fotos: guardar el producto no pierde la foto', () => {
  ok('subirFoto', { codigo: 'CAJ', imagen: PNG });
  const f = prod('CAJ').Foto;
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'CAJ', Precio: 6000 } });
  assert.strictEqual(prod('CAJ').Foto, f);
});

test('IA: apagada por defecto, el código queda pero no se puede usar', () => {
  const b = ok('bootstrap');
  assert.strictEqual(b.ia.habilitada, false);
  assert.ok(b.ia.version, 'la versión sigue disponible para verificar la instalación');
  fail('iaEstado', {}, /desactivada/);
  fail('guardarIA', { activo: '' }, /desactivada/);
  fail('mejorarFoto', { imagen: 'x' }, /desactivada/);
  ctx.PropertiesService.getScriptProperties().setProperty('IA_HABILITADA', 'SI');
  assert.strictEqual(ok('bootstrap').ia.habilitada, true);
});

test('IA: configurar, no exponer claves y validar', () => {
  assert.strictEqual(ok('iaEstado').listo, false);
  assert.strictEqual(ok('bootstrap').ia.listo, false);
  fail('guardarIA', { activo: 'gemini', proveedores: {} }, /Cargá la clave/);
  fail('guardarIA', { activo: 'anthropic', proveedores: { anthropic: { clave: 'sk-ant-' + 'x'.repeat(20) } } }, /no genera ni edita imágenes/);
  fail('guardarIA', { activo: '', proveedores: { gemini: { clave: 'corta' } } }, /no parece válida/);
  fail('guardarIA', { activo: '', proveedores: { gemini: { clave: 'a'.repeat(20), modelo: 'mal modelo!' } } }, /Nombre de modelo/);
  const e = ok('guardarIA', { activo: 'gemini', proveedores: { gemini: { clave: 'AIza-' + 'k'.repeat(30) }, anthropic: { clave: 'sk-ant-' + 'z'.repeat(20) } } });
  assert.strictEqual(e.listo, true);
  assert.strictEqual(JSON.stringify(e.proveedores.map(x => x.clave)), '[true,false,true]');
  assert.ok(!JSON.stringify(call('iaEstado')).includes('AIza-'), 'la clave nunca vuelve al navegador');
  assert.ok(!JSON.stringify(call('bootstrap')).includes('AIza-'));
});

test('IA: probar conexión y mejorar foto con Gemini', () => {
  const llamadas = [];
  ctx.__fetch = (url, opts) => {
    llamadas.push({ url, opts });
    if (/generateContent/.test(url)) return { code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ text: 'listo' }, { inlineData: { mimeType: 'image/png', data: Buffer.from('fondo-blanco').toString('base64') } }] } }] }) };
    return { code: 200, body: '{}' };
  };
  assert.match(ok('probarIA', { proveedor: 'gemini' }).mensaje, /Conexión correcta/);
  const r = ok('mejorarFoto', { imagen: PNG });
  assert.match(r.imagen, /^data:image\/png;base64,/);
  const g = llamadas.find(c => /generateContent/.test(c.url));
  assert.ok(/gemini-2\.5-flash-image/.test(g.url));
  assert.strictEqual(g.opts.headers['x-goog-api-key'].slice(0, 5), 'AIza-', 'la clave viaja en el encabezado, no en la URL');
  assert.ok(!g.url.includes('AIza-'));
  assert.match(JSON.parse(g.opts.payload).contents[0].parts[0].text, /white background/);
  assert.strictEqual(r.restantes, 29);
});

test('IA: errores del servicio no filtran la clave y hay tope diario', () => {
  ctx.__fetch = () => ({ code: 429, body: 'quota AIza-' + 'k'.repeat(30) + ' exceeded' });
  const r = call('mejorarFoto', { imagen: PNG });
  assert.ok(!r.ok);
  assert.match(r.error, /429/);
  assert.ok(!r.error.includes('AIza-'), 'se oculta la clave en el mensaje');
  assert.match(call('probarIA', { proveedor: 'openai' }).error, /Todavía no hay una clave/);
  ctx.__fetch = () => ({ code: 200, body: JSON.stringify({ candidates: [{ content: { parts: [{ inlineData: { mimeType: 'image/png', data: 'QQ==' } }] } }] }) });
  for (let i = 0; i < 29; i++) assert.ok(call('mejorarFoto', { imagen: PNG }).ok);
  assert.match(call('mejorarFoto', { imagen: PNG }).error, /tope de 30/);
});

test('IA: OpenAI envía la imagen como archivo y se puede desactivar', () => {
  ok('guardarIA', { activo: 'openai', proveedores: { openai: { clave: 'sk-' + 'o'.repeat(30), modelo: 'gpt-image-1' } } });
  let visto = null;
  ctx.__fetch = (url, opts) => { visto = { url, opts }; return { code: 200, body: JSON.stringify({ data: [{ b64_json: 'QQ==' }] }) }; };
  ctx.CacheService.getScriptCache().remove('iacnt_' + vm.runInContext("now().slice(0, 10)", ctx));
  assert.match(ok('mejorarFoto', { imagen: PNG }).imagen, /^data:image\/png;base64,QQ==/);
  assert.strictEqual(visto.url, 'https://api.openai.com/v1/images/edits');
  assert.ok(visto.opts.payload.image.bytes, 'imagen como blob');
  assert.match(visto.opts.headers.Authorization, /^Bearer sk-/);
  ok('guardarIA', { activo: '', proveedores: { openai: { borrar: true }, gemini: { borrar: true }, anthropic: { borrar: true } } });
  const e = ok('iaEstado');
  assert.strictEqual(e.listo, false);
  assert.ok(e.proveedores.every(x => !x.clave));
  fail('mejorarFoto', { imagen: PNG }, /no está activada/);
});

test('verificarInstalacion: detecta archivos incompletos, distintos o faltantes', () => {
  const fs = require('fs'), path = require('path');
  const real = n => fs.readFileSync(path.join(__dirname, '..', n + '.html'), 'utf8');
  assert.match(ctx.verificarInstalacion(), /Instalación correcta/);
  ctx.__html = { ClientStock: real('ClientStock').replace(/\n/g, '\r\n') };
  assert.match(ctx.verificarInstalacion(), /Instalación correcta/, 'los saltos de línea de Windows no cuentan');
  ctx.__html = { ClientCore: real('ClientCore').replace(/\/\* .*? \*\//g, ''), Index: real('Index').replace(/<\?!= include\('(\w+)'\) \?>/g, '') };
  assert.match(ctx.verificarInstalacion(), /Instalación correcta/, 'Apps Script quita comentarios y evalúa include: no son diferencias');
  const lines = real('ClientStock').split('\n');
  const k = lines.findIndex((l, i) => i >= 69 && /^[^\/*]*\(/.test(l) && !/<\?/.test(l));
  lines[k] = lines[k].replace('(', '{');
  ctx.__html = { ClientStock: lines.join('\n') };
  const r1 = ctx.verificarInstalacion();
  assert.match(r1, /DIFERENTE ClientStock/);
  assert.match(r1, new RegExp('Primeras líneas distintas: ' + (k + 1) + '\\b'));
  ctx.__html = { ClientStock: lines.slice(0, 200).join('\n'), Styles: null };
  const r2 = ctx.verificarInstalacion();
  assert.match(r2, /ClientStock: tiene 200 líneas/);
  assert.match(r2, /FALTA el archivo "Styles"/);
  ctx.__html = null;
});

test('pedido de compra desde productos: una orden por proveedor, validaciones y costo editable', () => {
  ok('guardar', { tabla: 'Proveedores', data: { Nombre: 'Distribuidora Norte' } });
  const provs = ok('bootstrap').proveedores;
  const a = provs[0].ID, b = provs.find(x => x.Nombre === 'Distribuidora Norte').ID;
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'PED1', Nombre: 'Vela aromática', Costo: 8000, Precio: 15000, ProveedorID: a, StockMin: 3 } });
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'PED2', Nombre: 'Posavasos', Costo: 3000, Precio: 6000, ProveedorID: '' } });
  const antes = ok('listar', { tabla: 'Ordenes' }).length;
  fail('pedidoCompra', { items: [] }, /No hay productos/);
  fail('pedidoCompra', { items: [{ codigo: 'NOEXISTE', cant: 1 }] }, /inexistente/);
  fail('pedidoCompra', { items: [{ codigo: 'PED1', cant: 0 }] }, /Cantidad inválida/);
  fail('pedidoCompra', { items: [{ codigo: 'PED2', cant: 2 }] }, /Elegí un proveedor/);
  fail('pedidoCompra', { items: [{ codigo: 'PED1', cant: 1 }, { codigo: 'PED1', cant: 2 }] }, /repetido/);
  fail('pedidoCompra', { items: [{ codigo: 'PED1', cant: 1, costo: -5 }] }, /Costo inválido/);
  assert.strictEqual(ok('listar', { tabla: 'Ordenes' }).length, antes, 'si algo falla no se crea ninguna orden');
  const r = ok('pedidoCompra', { items: [{ codigo: 'PED1', cant: 6, costo: 7500 }, { codigo: 'PED2', cant: 4, proveedorId: b }] });
  assert.strictEqual(r.ordenes.length, 2, 'una orden por proveedor');
  const o1 = r.ordenes.find(o => o.proveedor !== 'Distribuidora Norte');
  assert.strictEqual(o1.total, 45000, 'usa el costo editado');
  const det = ok('detalle', { tipo: 'orden', id: r.ordenes.find(o => o.proveedor === 'Distribuidora Norte').id });
  assert.strictEqual(det.items[0].Costo, 3000, 'sin costo usa el del producto');
  const rec = ok('recibirOrden', { id: o1.id });
  assert.strictEqual(prod('PED1').Stock, 6, 'la orden se recibe como cualquier otra');
  assert.ok(rec.estado === 'Recibida');
  const r2 = ok('pedidoCompra', { proveedorId: b, items: [{ codigo: 'PED2', cant: 1 }] });
  assert.strictEqual(r2.ordenes.length, 1, 'el proveedor general cubre a los que no tienen uno');
});

test('compra por paquete: entra en unidades, costo por unidad y queda anotado el paquete', () => {
  const prov = ok('bootstrap').proveedores[0].ID;
  fail('guardar', { tabla: 'Productos', data: { Codigo: 'VAS', Nombre: 'Vaso', Costo: 0, Precio: 5000, UnidPaq: 1 } }, /Unidades por paquete/);
  fail('guardar', { tabla: 'Productos', data: { Codigo: 'VAS', Nombre: 'Vaso', Costo: 0, Precio: 5000, UnidPaq: 2.5 } }, /Unidades por paquete/);
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'VAS', Nombre: 'Vaso', Costo: 0, Precio: 5000, UnidPaq: 12 } });
  assert.strictEqual(prod('VAS').UnidPaq, 12);
  fail('compra', { proveedorId: prov, items: [{ codigo: 'VAS', paq: 5, porPaq: 1, costoPaq: 36000 }] }, /unidades trae el paquete/);
  fail('compra', { proveedorId: prov, items: [{ codigo: 'VAS', paq: 2.5, porPaq: 12, costoPaq: 36000 }] }, /número entero/);
  fail('compra', { proveedorId: prov, items: [{ codigo: 'VAS', paq: 1, porPaq: 12, costoPaq: -1 }] }, /Costo inválido/);
  assert.strictEqual(prod('VAS').Stock, 0, 'las compras inválidas no tocan el stock');
  const c = ok('compra', { proveedorId: prov, items: [{ codigo: 'VAS', paq: 5, porPaq: 12, costoPaq: 36000 }] });
  assert.strictEqual(prod('VAS').Stock, 60, '5 paquetes de 12 = 60 unidades');
  assert.strictEqual(prod('VAS').Costo, 3000, 'costo por unidad');
  assert.strictEqual(c.compra.Total, 180000, 'el total es paquetes × costo del paquete');
  const d = ok('detalle', { tipo: 'compra', id: c.compra.ID }).items[0];
  assert.deepStrictEqual([d.Cant, d.Costo, d.Subtotal, d.Paq, d.PorPaq], [60, 3000, 180000, 5, 12]);
  ok('devolverCompra', { id: c.compra.ID, items: [{ codigo: 'VAS', cant: 12 }], motivo: 'un paquete roto' });
  assert.strictEqual(prod('VAS').Stock, 48, 'las devoluciones siguen siendo por unidad');
  const v = ok('venta', { items: [{ codigo: 'VAS', cant: 12 }], pagos: [{ metodo: 'Efectivo', monto: 60000 }] });
  assert.strictEqual(v.venta.Total, 60000, 'vender un paquete = vender 12 unidades al precio unitario');
  assert.strictEqual(prod('VAS').Stock, 36);
});

test('orden de compra por paquete: se recibe en unidades y muestra los paquetes pedidos', () => {
  const prov = ok('bootstrap').proveedores[0].ID;
  const r = ok('pedidoCompra', { proveedorId: prov, items: [{ codigo: 'VAS', paq: 3, porPaq: 12, costoPaq: 33000 }] });
  assert.strictEqual(r.ordenes[0].total, 99000);
  const det = ok('detalle', { tipo: 'orden', id: r.ordenes[0].id });
  assert.deepStrictEqual([det.items[0].Cant, det.items[0].Costo, det.items[0].Paq, det.items[0].PorPaq], [36, 2750, 3, 12]);
  const rec = ok('recibirOrden', { id: r.ordenes[0].id, items: [{ codigo: 'VAS', cant: 24, costo: 2750 }] });
  assert.strictEqual(rec.estado, 'Parcial', 'llegaron 2 de 3 paquetes');
  assert.strictEqual(prod('VAS').Stock, 60);
  const sin = ok('pedidoCompra', { proveedorId: prov, items: [{ codigo: 'VAS', paq: 2, porPaq: 12 }] });
  assert.strictEqual(sin.ordenes[0].total, 2 * 12 * prod('VAS').Costo, 'sin costo usa el costo actual por unidad × unidades del paquete');
});

test('servicio técnico: repuestos del stock + mano de obra editable en un solo ticket', () => {
  const b = ok('bootstrap');
  assert.ok(b.servicios.length >= 5 && b.servicios.some(s => /pantalla/i.test(s.Nombre)), 'vienen trabajos frecuentes de ejemplo');
  assert.strictEqual(b.cfg.IVAManoObra, '10');
  ok('guardar', { tabla: 'Productos', data: { Codigo: 'PANT15', Nombre: 'Pantalla iPhone 15', Costo: 600000, Precio: 900000, StockInicial: 3 } });
  const reporteAntes = ok('reporte', {}).totales;
  const sv = { titulo: 'Cambio de pantalla iPhone 15', equipo: 'iPhone 15', serie: '356789012345678', falla: 'Pantalla rota por caída', manoObra: 150000 };
  fail('venta', { items: [{ codigo: 'PANT15', cant: 1 }], pagos: [{ metodo: 'Efectivo', monto: 1050000 }], servicio: Object.assign({}, sv, { manoObra: -5 }) }, /mano de obra es inválida/);
  fail('venta', { items: [], pagos: [], servicio: { titulo: 'Diagnóstico', manoObra: 0 } }, /repuestos o el monto/);
  fail('venta', { items: [], pagos: [{ metodo: 'Efectivo', monto: 1 }] }, /no tiene productos/);
  fail('venta', { items: [{ codigo: 'PANT15', cant: 1 }], pagos: [{ metodo: 'Efectivo', monto: 900000 }], servicio: sv }, /no cubre el total/);
  assert.strictEqual(prod('PANT15').Stock, 3, 'los errores no tocan el stock');
  const v = ok('venta', { items: [{ codigo: 'PANT15', cant: 1, precio: 850000 }], pagos: [{ metodo: 'Efectivo', monto: 1000000 }], servicio: sv });
  assert.strictEqual(v.venta.Total, 1000000, 'repuesto (precio editado) + mano de obra');
  assert.strictEqual(v.venta.ManoObra, 150000);
  assert.strictEqual(v.venta.Servicio, 'Cambio de pantalla iPhone 15');
  assert.strictEqual(v.venta.Equipo, 'iPhone 15');
  assert.strictEqual(v.venta.Gravada10, 1000000, 'la mano de obra tributa con el IVA configurado (10 %)');
  assert.strictEqual(v.venta.IVA10, Math.round(1000000 / 11));
  assert.strictEqual(v.items.length, 1, 'el detalle solo lleva repuestos');
  assert.strictEqual(prod('PANT15').Stock, 2, 'el repuesto salió del stock');
  const r1 = ok('reporte', {});
  assert.strictEqual(r1.totales.ventas - reporteAntes.ventas, 1000000);
  assert.strictEqual(r1.totales.margen - reporteAntes.margen, Math.round((850000 - 600000) * 100 / 110) + Math.round(150000 * 100 / 110), 'ganancia sin IVA = repuesto + mano de obra');
  assert.strictEqual(r1.totales.iva - reporteAntes.iva, Math.round(1000000 / 11), 'el IVA del reporte coincide con el del ticket');
  const mo = r1.porCategoria.find(c => c.categoria === 'Mano de obra');
  assert.ok(mo && mo.total >= 150000, 'la mano de obra aparece como categoría en reportes');
  assert.strictEqual(ok('buscarVentas', { q: 'iphone 15' }).ventas[0].ID, v.venta.ID, 'se busca por equipo o título');
  assert.strictEqual(ok('buscarVentas', { q: '356789' }).total, 1, 'y por IMEI');
  assert.strictEqual(ok('buscarVentas', { clienteId: 'CLI-0000' }).ventas.every(x => x.ClienteID === 'CLI-0000'), true, 'filtra por cliente (equipos anteriores)');
  ok('guardarConfig', { valores: { IVAManoObra: 5 } });
  assert.strictEqual(ok('reporte', {}).totales.iva, r1.totales.iva, 'cambiar el IVA de la mano de obra no altera reportes de tickets viejos');
  ok('guardarConfig', { valores: { IVAManoObra: 10 } });
  // solo mano de obra, con descuento general que no la afecta
  const s2 = ok('venta', { items: [], descGlobalPct: 50, pagos: [{ metodo: 'Efectivo', monto: 30000 }], servicio: { titulo: 'Diagnóstico Samsung A54', manoObra: 30000 } });
  assert.strictEqual(s2.venta.Total, 30000);
  assert.strictEqual(s2.items.length, 0);
  // descuento general solo sobre repuestos
  const s3 = ok('venta', { items: [{ codigo: 'PANT15', cant: 1, precio: 800000 }], descGlobalPct: 50, pagos: [{ metodo: 'Efectivo', monto: 450000 }], servicio: { titulo: 'Cambio pantalla A54', manoObra: 50000 } });
  assert.strictEqual(s3.venta.Total, 450000, '50 % sobre el repuesto (400.000) + 50.000 de mano de obra sin descuento');
  ok('guardarConfig', { valores: { IVAManoObra: '0' } });
  const s4 = ok('venta', { items: [], pagos: [{ metodo: 'Efectivo', monto: 20000 }], servicio: { titulo: 'Limpieza', manoObra: 20000 } });
  assert.strictEqual(s4.venta.Exenta, 20000, 'con IVA 0 la mano de obra va exenta');
  ok('guardarConfig', { valores: { IVAManoObra: '10' } });
  // anular devuelve el repuesto y saca el servicio de los reportes
  const antes = ok('reporte', {}).totales.ventas;
  ok('anularVenta', { id: v.venta.ID, motivo: 'prueba' });
  assert.strictEqual(prod('PANT15').Stock, 1 + 1, 'se repone el repuesto (2 + 1 - 1 vendido en s3)');
  assert.strictEqual(antes - ok('reporte', {}).totales.ventas, 1000000, 'la mano de obra también sale de los reportes');
  // catálogo de trabajos frecuentes editable
  const nuevo = ok('guardar', { tabla: 'Servicios', data: { Nombre: 'Cambio de altavoz', Precio: 60000 } });
  assert.strictEqual(nuevo.creados, 1);
  assert.ok(ok('bootstrap').servicios.some(s => /^SV-\d{3}$/.test(s.ID) && s.Nombre === 'Cambio de altavoz'));
  fail('guardar', { tabla: 'Servicios', data: { Nombre: '', Precio: 1 } }, /obligatorio/);
});

test('acceso: el bloqueo por intentos crece y se limpia con el código correcto', () => {
  const c = makeContext(); c.setup();
  for (let i = 0; i < 4; i++) assert.match(c.login('x').error, /incorrecto/);
  assert.match(c.login('x').error, /Demasiados/);
  assert.match(c.login('1234').error, /Demasiados/, 'bloqueado aunque el código sea correcto');
  const c2 = makeContext(); c2.setup();
  for (let i = 0; i < 3; i++) c2.login('x');
  assert.ok(c2.login('1234').ok, 'con menos de 5 fallos entra');
  assert.ok(c2.login('1234').ok && !/Demasiados/.test(String(c2.login('mal').error)), 'el contador se reinició');
});

test('cerrar sesión invalida el token', () => {
  const l = ctx.login('bazar2026');
  assert.ok(ctx.api(l.token, 'bootstrap', {}).ok);
  assert.ok(ctx.api(l.token, 'cerrarSesion', {}).ok);
  assert.strictEqual(ctx.api(l.token, 'bootstrap', {}).error, 'SESION');
});

test('portabilidad: sin ID de hoja ajeno y setup crea la hoja si el script es independiente', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'Code.gs'), 'utf8');
  assert.ok(/const SPREADSHEET_ID = '';/.test(src), 'SPREADSHEET_ID debe venir vacío');
  assert.ok(!/[0-9A-Za-z_]{40,}/.test(src.split('\n').filter(l => !/data:image|base64|BRIA/.test(l)).join('\n')), 'no debe haber IDs largos pegados en el código');
  const c = makeContext({ sinHoja: true });
  const msg = c.setup();
  assert.match(msg, /Hoja: https/);
  assert.ok(c.login('1234').ok, 'funciona sobre la hoja recién creada');
});

test('v2.1: cargas repetidas, datos que no se vuelven a pedir y reportes sin IVA', () => {
  const c = makeContext(); c.setup();
  const tk = c.login('1234').token;
  const A = (a, p) => c.api(tk, a, p);
  const OK = (a, p) => { const r = A(a, p); assert.ok(r.ok, a + ': ' + r.error); return r; };
  const NO = (a, p, re) => { const r = A(a, p); assert.ok(!r.ok, a + ' debía fallar'); if (re) assert.match(r.error, re); return r; };
  const P = cod => OK('bootstrap').data.productos.find(x => x.Codigo === cod);

  // guardar una tabla chica devuelve la tabla completa: el navegador no recarga todo
  const g = OK('guardar', { tabla: 'Proveedores', data: { Nombre: 'Prov A' } });
  assert.ok(g.sync && g.sync.tablas && g.sync.tablas.Proveedores.length === 1);
  const prov = g.sync.tablas.Proveedores[0].ID;
  const gp = OK('guardar', { tabla: 'Productos', nuevo: true, data: { Codigo: 'VAS', Nombre: 'Vaso', Costo: 11000, Precio: 22000, IVA: 10, StockInicial: 10 } });
  assert.strictEqual(gp.sync.productos[0].Stock, 10, 'el producto guardado vuelve en la respuesta');
  NO('guardar', { tabla: 'Productos', nuevo: true, data: { Codigo: 'VAS', Nombre: 'Otro' } }, /Ya existe un producto/);
  assert.strictEqual(P('VAS').Nombre, 'Vaso', 'no se pisó el producto existente');

  // doble toque en Cobrar: la segunda vez devuelve la misma venta y no descuenta stock otra vez
  const v = { items: [{ codigo: 'VAS', cant: 2 }], pagos: [{ metodo: 'Efectivo', monto: 44000 }], _rid: 'abc-1' };
  const v1 = OK('venta', v), v2 = OK('venta', v);
  assert.strictEqual(v2.data.venta.ID, v1.data.venta.ID);
  assert.ok(v2.repetida);
  assert.strictEqual(P('VAS').Stock, 8);
  NO('venta', { clienteId: 'CLI-9999', items: [{ codigo: 'VAS', cant: 1 }], pagos: [{ metodo: 'Efectivo', monto: 22000 }] }, /ya no existe/);

  // devolución sin reingreso: el stock no cambia y queda la merma registrada
  OK('devolverVenta', { id: v1.data.venta.ID, items: [{ codigo: 'VAS', cant: 1 }], reingresa: false, motivo: 'roto' });
  assert.strictEqual(P('VAS').Stock, 8);
  assert.ok(OK('listar', { tabla: 'Ajustes' }).data.some(a => a.Tipo === 'Merma' && a.Codigo === 'VAS'));

  // reporte: ganancia sin IVA y neto de devoluciones; se actualiza después de cada operación
  let rep = OK('reporte', {}).data.totales;
  assert.strictEqual(rep.ventas, 22000);
  assert.strictEqual(rep.iva, 2000);
  assert.strictEqual(rep.margen, 10000, '(22000 - 11000) sin el 10%');
  OK('venta', { items: [{ codigo: 'VAS', cant: 1 }], pagos: [{ metodo: 'Efectivo', monto: 22000 }] });
  rep = OK('reporte', {}).data.totales;
  assert.strictEqual(rep.ventas, 44000, 'el reporte guardado se descartó al vender');

  // factura repetida: se avisa y solo se carga si se confirma; el producto aprende proveedor y paquete
  const cp = { proveedorId: prov, factura: 'F-1', items: [{ codigo: 'VAS', paq: 1, porPaq: 6, costoPaq: 60000 }] };
  OK('compra', cp);
  assert.strictEqual(P('VAS').ProveedorID, prov);
  assert.strictEqual(P('VAS').UnidPaq, 6);
  NO('compra', cp, /^FACTURA_REPETIDA\|C-/);
  const c2 = OK('compra', Object.assign({ confirmarFactura: true }, cp)).data.compra.ID;
  const dv = OK('devolverCompra', { id: c2, items: [{ codigo: 'VAS', cant: 2 }] });
  assert.strictEqual(dv.data.estado, 'Devolución parcial');

  // anular una compra que vino de una orden deja otra vez pendiente lo anulado
  const o = OK('crearOrden', { proveedorId: prov, items: [{ codigo: 'VAS', cant: 5 }] }).data.orden.ID;
  const rc = OK('recibirOrden', { id: o, factura: 'F-2' }).data;
  assert.strictEqual(rc.estado, 'Recibida');
  OK('anularCompra', { id: rc.compra.ID, motivo: 'error' });
  const ord = OK('listar', { tabla: 'Ordenes' }).data.find(x => x.ID === o);
  assert.strictEqual(ord.Estado, 'Pendiente');

  // lista de precios en uso no se borra
  OK('guardar', { tabla: 'Clientes', data: { Nombre: 'Ana', Lista: 'Mayorista' } });
  NO('eliminar', { tabla: 'ListasPrecios', key: { Nombre: 'Mayorista' } }, /en uso/);

  // importar sin código: reconoce el producto por código de barras o nombre y no lo duplica
  OK('guardar', { tabla: 'Productos', data: { Codigo: 'PLA', CodigoBarras: '555', Nombre: 'Plato', Precio: 5000 } });
  const im = OK('importar', { tabla: 'Productos', filas: [{ CodigoBarras: '555', Precio: 6000 }, { Nombre: 'vaso', Precio: 23000 }] }).data;
  assert.strictEqual(im.creados, 0);
  assert.strictEqual(P('PLA').Precio, 6000);
  assert.strictEqual(P('VAS').Precio, 23000);

  // ajuste masivo avisa cuántos tienen precio fijo por lista
  OK('guardar', { tabla: 'PreciosLista', data: { Lista: 'Mayorista', Codigo: 'PLA', Precio: 5500 } });
  assert.strictEqual(OK('ajustarPrecios', { porcentaje: 10 }).data.conPrecioFijo, 1);
});

test('Manifest.gs está al día con los archivos HTML', () => {
  const { build } = require('../tools/gen-manifest');
  const fs = require('fs'), path = require('path');
  assert.strictEqual(fs.readFileSync(path.join(__dirname, '..', 'Manifest.gs'), 'utf8'), build(), 'ejecutá: node stock-system-servicio-tecnico/tools/gen-manifest.js');
});

console.log(`\n${passed} pruebas OK` + (process.exitCode ? ' (con fallos)' : ''));
