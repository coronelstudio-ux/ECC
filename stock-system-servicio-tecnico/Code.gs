/**
 * Control de Stock - Servicio técnico (reparación y venta de electrónicos)
 * Backend en Google Apps Script. La hoja de cálculo es la base de datos.
 * Montos en Guaraníes (enteros) con IVA incluido en los precios.
 */

// ===== AJUSTES DEL COMPRADOR (lo único que puede necesitar cambiar al instalarlo en otra cuenta) =====
// SPREADSHEET_ID: dejalo vacío ('') si el script se creó desde la hoja (Extensiones → Apps Script).
// Si el script es independiente, ejecutá setup() una vez: crea la hoja y la recuerda sola.
const SPREADSHEET_ID = '';
// Huso horario del negocio (lista: https://en.wikipedia.org/wiki/List_of_tz_database_time_zones). Debe ser el mismo que en appsscript.json.
const TZ = 'America/Asuncion';
const SESSION_SECONDS = 6 * 60 * 60;
const CASH = 'Efectivo';

// Columnas por pestaña. Un "*" marca columnas de texto (se guardan como texto plano).
const SCHEMA = {
  Config: 'Clave*,Valor*',
  Productos: 'Codigo*,CodigoBarras*,Nombre*,Categoria*,Unidad*,Tipo*,ProveedorID*,Costo,Precio,IVA,StockMin,Stock,Activo*,Foto*,UnidPaq',
  Clientes: 'ID*,Nombre*,RUC*,Telefono*,Direccion*,Email*,Lista*,Activo*',
  Proveedores: 'ID*,Nombre*,RUC*,Telefono*,Email*,Direccion*,Contacto*,Activo*',
  ListasPrecios: 'Nombre*,Porcentaje',
  Servicios: 'ID*,Nombre*,Precio,Activo*',
  PreciosLista: 'Lista*,Codigo*,Precio',
  Promociones: 'ID*,Nombre*,Alcance*,Valor*,Porcentaje,Lleva,Paga,MinCant,Desde*,Hasta*,Activa*',
  Compras: 'ID*,Fecha*,ProveedorID*,Proveedor*,Factura*,Total,Estado*,OrdenID*,Obs*,Operador*',
  DetalleCompras: 'CompraID*,Codigo*,Producto*,Cant,Costo,Subtotal,CantDev,Paq,PorPaq',
  Ordenes: 'ID*,Fecha*,ProveedorID*,Proveedor*,Estado*,Total,Obs*,Operador*',
  DetalleOrdenes: 'OrdenID*,Codigo*,Producto*,Cant,Costo,Subtotal,Recibido,Paq,PorPaq',
  Ventas: 'ID*,Fecha*,ClienteID*,Cliente*,RUC*,Lista*,Bruto,Descuento,Total,Exenta,Gravada5,Gravada10,IVA5,IVA10,Vuelto,Estado*,Obs*,Operador*,Servicio*,Equipo*,Serie*,Falla*,ManoObra',
  DetalleVentas: 'VentaID*,Codigo*,Producto*,Cant,Precio,Descuento,Neto,IVA,Costo,CantDev,PrecioLista',
  Cobros: 'ID*,VentaID*,Fecha*,Metodo*,Monto,Referencia*',
  Devoluciones: 'ID*,Fecha*,Tipo*,Ref*,Total,Metodo*,Motivo*,Detalle*,Operador*',
  Movimientos: 'ID*,Fecha*,Codigo*,Producto*,Tipo*,Cantidad,StockResultante,Referencia*,Obs*,Operador*',
  Ajustes: 'ID*,Fecha*,Codigo*,Producto*,Tipo*,Antes,Delta,Despues,Motivo*,Operador*',
  Recetas: 'ID*,Nombre*,CodigoFinal*,Rinde,Insumos*',
  Transformaciones: 'ID*,Fecha*,CodigoFinal*,Producto*,Cantidad,CostoUnit,Detalle*,Operador*',
  CambiosPrecio: 'ID*,Fecha*,Codigo*,Producto*,Antes,Despues,Motivo*,Operador*'
};
const COLS = {};
const TEXT = {};
Object.keys(SCHEMA).forEach(function (t) {
  const parts = SCHEMA[t].split(',');
  COLS[t] = parts.map(function (h) { return h.replace('*', ''); });
  TEXT[t] = parts.map(function (h) { return h.indexOf('*') >= 0; });
});

// Tablas que se pueden crear/editar desde la interfaz.
const KEYS = {
  Productos: ['Codigo'], Clientes: ['ID'], Proveedores: ['ID'], ListasPrecios: ['Nombre'],
  PreciosLista: ['Lista', 'Codigo'], Promociones: ['ID'], Recetas: ['ID'], Servicios: ['ID']
};
const AUTOID = {
  Clientes: ['CLI-', 4], Proveedores: ['PRV-', 4], Promociones: ['PR-', 3], Recetas: ['RC-', 3], Servicios: ['SV-', 3]
};
const SOFT_DELETE = { Productos: 1, Clientes: 1, Proveedores: 1, Servicios: 1 };
const GLOBAL_DEFAULTS = { Activo: 'SI', Activa: 'SI', Unidad: 'Unidad', Tipo: 'Reventa', IVA: 10, Lista: 'Minorista' };
const LISTABLE = ['Ventas', 'Compras', 'Ordenes', 'Movimientos', 'Ajustes', 'Devoluciones', 'Transformaciones', 'Cobros'];
const DEFAULT_CONFIG = {
  Negocio: 'Mi Taller', RUC: '', Direccion: '', Telefono: '', Moneda: 'Gs.',
  PrefijoTicket: '001-001-', MetodosPago: 'Efectivo,Transferencia,Tarjeta',
  PieTicket: 'Gracias por su preferencia. Ticket sin valor fiscal.',
  Garantia: '30 días de garantía en repuestos y mano de obra. No cubre golpes, humedad ni intervención de terceros.', IVAManoObra: '10',
  StockNegativo: 'NO', DiasCobertura: '30', AutoImprimir: 'NO', Operadores: '', AnchoTicket: '80', MargenSugerido: '40', CodigoDefault: 'SI', UltimoRespaldo: ''
};
const SECRET_KEYS = ['CodigoHash', 'Salt'];
const SERVICIOS_INICIALES = [['Diagnóstico', 30000], ['Cambio de pantalla', 150000], ['Cambio de batería', 80000], ['Cambio de pin de carga', 70000], ['Limpieza y mantenimiento', 50000], ['Cambio de cámara', 90000]];
const CONFIG_EDITABLE = ['Negocio', 'RUC', 'Direccion', 'Telefono', 'Moneda', 'PrefijoTicket', 'MetodosPago', 'PieTicket', 'StockNegativo', 'DiasCobertura', 'AutoImprimir', 'Operadores', 'AnchoTicket', 'MargenSugerido', 'Garantia', 'IVAManoObra'];

// ---------------------------------------------------------------- utilidades

function num(x) { const n = Number(x); return isFinite(n) ? n : 0; }
function round0(n) { return Math.round(n); }
function r3(n) { return Math.round(n * 1000) / 1000; }
function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
function pad(n, len) { let s = String(n); while (s.length < len) s = '0' + s; return s; }
function now() { return Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'); }
function shiftDate(days) { return Utilities.formatDate(new Date(Date.now() - days * 86400000), TZ, 'yyyy-MM-dd'); }
function strip(arr) { return arr.map(function (o) { const c = {}; Object.keys(o).forEach(function (k) { if (k !== '_row') c[k] = o[k]; }); return c; }); }
function sameKey(a, b) { return String(a).toLowerCase() === String(b).toLowerCase(); }

let _ss = null;
const _sheets = {};
function getSS() {
  if (!_ss) {
    const id = SPREADSHEET_ID || PropertiesService.getScriptProperties().getProperty('SSID');
    _ss = id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
    if (!_ss) throw new Error('No se encontró la hoja de cálculo. Ejecutá setup() una vez desde el editor (crea la hoja sola) o creá el script desde la hoja: Extensiones → Apps Script.');
  }
  return _ss;
}
function sheet(t) {
  if (!_sheets[t]) {
    const s = getSS().getSheetByName(t);
    if (!s) throw new Error('Falta la pestaña "' + t + '". Ejecutá setup() una vez.');
    _sheets[t] = s;
  }
  return _sheets[t];
}

// Caché de lecturas dentro de una misma ejecución: cada pestaña se lee una sola vez por operación.
let _tables = {};
let _op = '';
let _token = '';
let _sync = {};
let _syncT = {}; // tablas chicas que el navegador recibe completas después de guardar (evita recargar todo)
function resetRun() { _tables = {}; _op = ''; _token = ''; _sync = {}; _syncT = {}; }
function dirtyTable(t) { delete _tables[t]; }

function readAll(t) {
  if (_tables[t]) return _tables[t];
  const s = sheet(t);
  const n = s.getLastRow();
  if (n < 2) return (_tables[t] = []);
  const cols = COLS[t];
  const vals = s.getRange(2, 1, n - 1, cols.length).getValues();
  return (_tables[t] = vals.map(function (r, i) {
    const o = { _row: i + 2 };
    cols.forEach(function (c, j) {
      let v = r[j];
      if (v instanceof Date) v = Utilities.formatDate(v, TZ, 'yyyy-MM-dd HH:mm:ss');
      else if (TEXT[t][j]) v = String(v);
      else if (v === '') v = 0;
      o[c] = v;
    });
    return o;
  }));
}
function objToRow(t, o) {
  return COLS[t].map(function (c, j) {
    const v = o[c];
    if (v === undefined || v === null) return TEXT[t][j] ? '' : 0;
    return v;
  });
}
/** Una hoja nueva tiene 1000 filas: se amplía antes de escribir para que el historial no se corte. */
function ensureRows(s, needed) {
  const max = s.getMaxRows();
  if (needed > max) s.insertRowsAfter(max, Math.max(needed - max, 500));
}
function appendObjs(t, objs) {
  if (!objs.length) return;
  const s = sheet(t);
  const rows = objs.map(function (o) { return objToRow(t, o); });
  const start = s.getLastRow() + 1;
  ensureRows(s, start + rows.length - 1);
  s.getRange(start, 1, rows.length, COLS[t].length).setValues(rows);
  dirtyTable(t);
}
function writeObj(t, o) {
  sheet(t).getRange(o._row, 1, 1, COLS[t].length).setValues([objToRow(t, o)]);
  dirtyTable(t);
}
function writeTable(t, objs) {
  const s = sheet(t);
  const rows = objs.map(function (o) { return objToRow(t, o); });
  const n = s.getLastRow();
  if (n > 1) s.getRange(2, 1, n - 1, COLS[t].length).clearContent();
  if (rows.length) {
    ensureRows(s, rows.length + 1);
    s.getRange(2, 1, rows.length, COLS[t].length).setValues(rows);
  }
  dirtyTable(t);
}

// ---------------------------------------------------------------- configuración

function cfgMap() {
  const m = {};
  readAll('Config').forEach(function (r) { m[r.Clave] = r.Valor; });
  return m;
}
function setCfg(key, value) {
  const rows = readAll('Config');
  const r = rows.find(function (x) { return x.Clave === key; });
  if (r) { sheet('Config').getRange(r._row, 2).setValue(String(value)); r.Valor = String(value); }
  else appendObjs('Config', [{ Clave: key, Valor: String(value) }]);
}
function publicCfg() {
  const m = cfgMap();
  const out = {};
  Object.keys(m).forEach(function (k) {
    if (SECRET_KEYS.indexOf(k) < 0 && k.indexOf('seq:') !== 0) out[k] = m[k];
  });
  return out;
}
function nextSeq(name) {
  const key = 'seq:' + name;
  const r = readAll('Config').find(function (x) { return x.Clave === key; });
  if (r) {
    const n = num(r.Valor) + 1;
    sheet('Config').getRange(r._row, 2).setValue(String(n));
    r.Valor = String(n);
    return n;
  }
  appendObjs('Config', [{ Clave: key, Valor: '1' }]);
  return 1;
}

// ---------------------------------------------------------------- instalación

function setup() {
  resetRun();
  _ss = null;
  let ss = null;
  try { ss = getSS(); } catch (e) { ss = null; }
  if (!ss) { // script independiente: se crea la hoja en el Drive de quien instala y se guarda su ID
    ss = SpreadsheetApp.create('Control de Stock');
    PropertiesService.getScriptProperties().setProperty('SSID', ss.getId());
    _ss = ss;
  }
  Object.keys(SCHEMA).forEach(function (t) {
    let s = ss.getSheetByName(t);
    if (!s) s = ss.insertSheet(t);
    const cols = COLS[t];
    s.getRange(1, 1, 1, cols.length).setValues([cols]).setFontWeight('bold').setBackground('#e8eaf6');
    s.setFrozenRows(1);
    TEXT[t].forEach(function (isText, i) {
      if (isText) s.getRange(2, i + 1, Math.max(s.getMaxRows() - 1, 1), 1).setNumberFormat('@');
    });
    _sheets[t] = s;
  });
  const def = ss.getSheetByName('Hoja 1');
  if (def && ss.getSheets().length > 1 && def.getLastRow() === 0) ss.deleteSheet(def);

  const cfg = cfgMap();
  Object.keys(DEFAULT_CONFIG).forEach(function (k) {
    if (cfg[k] === undefined) setCfg(k, DEFAULT_CONFIG[k]);
  });
  if (!cfg.CodigoHash) {
    const salt = Utilities.getUuid();
    setCfg('Salt', salt);
    setCfg('CodigoHash', hashCode('1234', salt));
    setCfg('CodigoDefault', 'SI');
  }
  if (!readAll('Clientes').length) {
    appendObjs('Clientes', [{ ID: 'CLI-0000', Nombre: 'Cliente ocasional', RUC: '44444401-7', Telefono: '', Direccion: '', Email: '', Lista: 'Minorista', Activo: 'SI' }]);
  }
  if (!readAll('Servicios').length) {
    appendObjs('Servicios', SERVICIOS_INICIALES.map(function (s, i) { return { ID: 'SV-' + pad(i + 1, 3), Nombre: s[0], Precio: s[1], Activo: 'SI' }; }));
    setCfg('seq:Servicios', String(SERVICIOS_INICIALES.length));
  }
  if (!readAll('ListasPrecios').length) {
    appendObjs('ListasPrecios', [{ Nombre: 'Minorista', Porcentaje: 0 }, { Nombre: 'Mayorista', Porcentaje: -15 }]);
  }
  return 'Listo. Hoja: ' + ss.getUrl() + ' · Código de acceso inicial: 1234 (la app te pedirá cambiarlo al entrar).';
}

function onOpen() {
  try {
    SpreadsheetApp.getUi().createMenu('Control de Stock')
      .addItem('Preparar hoja (setup)', 'setup')
      .addItem('Verificar instalación', 'verificarInstalacionMenu')
      .addToUi(); // los respaldos se hacen desde la app (Datos y respaldo); respaldarAhora() y activarRespaldoDiario() siguen disponibles desde el editor
  } catch (e) { /* sin interfaz */ }
}
function respaldarAhora() { return respaldar(); }

// ---------------------------------------------------------------- acceso

function hashCode(code, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + ':' + code, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + ((b < 0 ? b + 256 : b).toString(16))).slice(-2); }).join('');
}
/** Cambiar el código desde el editor de Apps Script: cambiarCodigoDesdeEditor('1234'). */
function cambiarCodigoDesdeEditor(nuevo) { guardarCodigo(nuevo); return 'Código actualizado'; }
function guardarCodigo(nuevo) {
  nuevo = String(nuevo || '').trim();
  if (nuevo.length < 6) throw new Error('El código debe tener al menos 6 caracteres.');
  if (/^(.)\1+$/.test(nuevo) || ['123456', '1234567', '12345678', 'abcdef', 'qwerty', 'password', 'contraseña'].indexOf(nuevo.toLowerCase()) >= 0) throw new Error('Ese código es demasiado fácil de adivinar. Elegí otro.');
  const salt = Utilities.getUuid();
  setCfg('Salt', salt);
  setCfg('CodigoHash', hashCode(nuevo, salt));
  setCfg('CodigoDefault', 'NO');
}

function login(code) {
  resetRun();
  const cache = CacheService.getScriptCache();
  const fails = num(cache.get('fails'));
  if (cache.get('lock')) return { ok: false, error: 'Demasiados intentos. Esperá unos minutos e intentá de nuevo.' };
  const cfg = cfgMap();
  if (!cfg.CodigoHash) return { ok: false, error: 'Falta ejecutar setup() en la hoja.' };
  if (hashCode(String(code || '').trim().slice(0, 200), cfg.Salt) !== cfg.CodigoHash) {
    // Bloqueo progresivo: cada 5 fallos seguidos espera más (5, 10 y como máximo 15 minutos).
    // El tope es corto porque el bloqueo es para todos: así nadie puede dejar el sistema trabado por horas.
    const n = fails + 1;
    cache.put('fails', String(n), 21600);
    if (n % 5 === 0) cache.put('lock', '1', Math.min(15, (n / 5) * 5) * 60);
    return { ok: false, error: n % 5 === 0 ? 'Demasiados intentos. Esperá unos minutos e intentá de nuevo.' : 'Código incorrecto.' };
  }
  cache.remove('fails'); cache.remove('lock');
  const token = Utilities.getUuid();
  cache.put('tok_' + token, '1', SESSION_SECONDS);
  // Los datos iniciales viajan con el ingreso: un viaje al servidor en vez de dos.
  let boot = null;
  try { boot = bootstrap(); } catch (e) { boot = null; }
  return { ok: true, token: token, codigoPorDefecto: cfg.CodigoDefault === 'SI', boot: boot };
}
function checkToken(token) {
  const cache = CacheService.getScriptCache();
  if (!token || !cache.get('tok_' + token)) throw new Error('SESION');
  // Mientras se usa, la sesión se renueva: no se corta a mitad del día.
  cache.put('tok_' + token, '1', SESSION_SECONDS);
}

// ---------------------------------------------------------------- dispatcher

function doGet() {
  return HtmlService.createTemplateFromFile('Index').evaluate()
    .setTitle('Servicio Técnico - Control de Stock')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}
function include(name) { return HtmlService.createHtmlOutputFromFile(name).getContent(); }

function actions_() {
  return {
    bootstrap: [bootstrap, false], productos: [productos, false], dashboard: [dashboard, false], reporte: [reporte, false],
    listar: [listar, false], buscarVentas: [buscarVentas, false], detalle: [detalle, false], alertas: [alertas, false],
    rotacion: [rotacion, false], exportar: [exportar, false], auditoriaStock: [auditoriaStock, false],
    operador: [fijarOperador, false], iaEstado: [iaEstado, false], probarIA: [probarIA, false], mejorarFoto: [mejorarFoto, false],
    guardarIA: [guardarIA, true], subirFoto: [subirFoto, true], quitarFoto: [quitarFoto, true],
    guardar: [guardar, true], eliminar: [eliminar, true], importar: [importar, true],
    venta: [venta, true], anularVenta: [anularVenta, true], devolverVenta: [devolverVenta, true],
    compra: [compra, true], anularCompra: [anularCompra, true], devolverCompra: [devolverCompra, true],
    crearOrden: [crearOrden, true], estadoOrden: [estadoOrden, true], recibirOrden: [recibirOrden, true],
    ajustar: [ajustar, true], conteoLote: [conteoLote, true], transformar: [transformar, true],
    corregirStock: [corregirStock, true], ajustarPrecios: [ajustarPrecios, true],
    guardarConfig: [guardarConfig, true], cambiarCodigo: [cambiarCodigo, true],
    respaldar: [respaldar, false], respaldoDiario: [respaldoDiario, false], pedidoCompra: [pedidoCompra, true], cerrarSesion: [cerrarSesion, false]
  };
}

/** Acciones de la inteligencia artificial: el código queda, pero están apagadas hasta activarlas (ver iaHabilitada). */
const IA_ACCIONES = ['iaEstado', 'guardarIA', 'probarIA', 'mejorarFoto'];
/** Para volver a usar la IA: en el editor, Configuración del proyecto → Propiedades del script → IA_HABILITADA = SI. */
function iaHabilitada() { return PropertiesService.getScriptProperties().getProperty('IA_HABILITADA') === 'SI'; }

function api(token, action, p) {
  let lock = null;
  resetRun();
  try {
    checkToken(token);
    _token = token;
    const cache = CacheService.getScriptCache();
    _op = cache.get('op_' + token) || '';
    if (_op) cache.put('op_' + token, _op, SESSION_SECONDS);
    const entry = actions_()[action];
    if (!entry) throw new Error('Acción desconocida: ' + action);
    if (IA_ACCIONES.indexOf(action) >= 0 && !iaHabilitada()) throw new Error('La función de inteligencia artificial está desactivada.');
    p = Object.assign({}, p || {});
    // Operación repetida (doble toque o reintento después de un corte de internet): si ya se guardó,
    // se devuelve el mismo resultado sin volver a registrarla.
    const rid = entry[1] && p._rid ? 'rid_' + String(p._rid).slice(0, 80) : '';
    if (rid) {
      const prev = cache.get(rid);
      if (prev) { const o = JSON.parse(prev); o.repetida = true; return o; }
    }
    if (entry[1]) {
      lock = LockService.getScriptLock();
      lock.waitLock(20000);
      if (rid) { const prev2 = cache.get(rid); if (prev2) { const o2 = JSON.parse(prev2); o2.repetida = true; return o2; } }
    }
    delete p._rid;
    const out = { ok: true, data: entry[0](p) };
    const cods = Object.keys(_sync);
    const tabs = Object.keys(_syncT);
    if (cods.length || tabs.length) out.sync = {};
    if (cods.length) out.sync.productos = cods.map(function (c) { return _sync[c]; });
    if (tabs.length) {
      out.sync.tablas = {};
      tabs.forEach(function (t) { out.sync.tablas[t] = tablaPublica(t); });
    }
    if (entry[1]) cache.put('ver', Date.now() + '.' + Math.floor(Math.random() * 1e9), 21600); // cambia la "versión" de los datos: invalida reportes guardados
    if (rid) { try { cache.put(rid, JSON.stringify(out), 1800); } catch (e) { /* resultado muy grande: no se guarda */ } }
    return out;
  } catch (e) {
    const msg = String(e && e.message ? e.message : e);
    if (/lock|bloqueo/i.test(msg) && /timeout|obtain|tiempo/i.test(msg)) {
      return { ok: false, error: 'El sistema está ocupado con otra operación. Reintentá en unos segundos.' };
    }
    return { ok: false, error: msg };
  } finally {
    if (lock) lock.releaseLock();
  }
}

function cerrarSesion() {
  const cache = CacheService.getScriptCache();
  cache.remove('tok_' + _token); cache.remove('op_' + _token);
  return { ok: true };
}

/** Guarda quién está operando en esta sesión (queda registrado en ventas, ajustes y movimientos). */
function fijarOperador(p) {
  const n = String(p.nombre || '').trim().slice(0, 40);
  const cache = CacheService.getScriptCache();
  if (n) cache.put('op_' + _token, n, SESSION_SECONDS); else cache.remove('op_' + _token);
  _op = n;
  return { operador: n };
}

// ---------------------------------------------------------------- lectura general

function productos() {
  return { productos: strip(readAll('Productos')), ahora: now() };
}
/** Una tabla tal como la usa el navegador (las recetas con sus insumos ya leídos). */
function tablaPublica(t) {
  const rows = strip(readAll(t));
  if (t === 'Recetas') rows.forEach(function (r) { let ins = []; try { ins = JSON.parse(r.Insumos || '[]'); } catch (e) { ins = []; } r.Insumos = ins; });
  return rows;
}
/** Guarda unos minutos un resultado pesado (panel, reportes). Se descarta solo cuando cambia cualquier dato. */
function conCache(clave, fn) {
  const cache = CacheService.getScriptCache();
  const k = 'c_' + (cache.get('ver') || '0') + '_' + clave;
  const prev = cache.get(k);
  if (prev) { try { return JSON.parse(prev); } catch (e) { /* se recalcula */ } }
  const r = fn();
  try { cache.put(k, JSON.stringify(r), 300); } catch (e) { /* muy grande para guardar: igual se devuelve */ }
  return r;
}

function bootstrap() {
  return {
    ahora: now(),
    cfg: publicCfg(),
    productos: strip(readAll('Productos')),
    ia: iaPublico(),
    clientes: strip(readAll('Clientes')),
    proveedores: strip(readAll('Proveedores')),
    listas: strip(readAll('ListasPrecios')),
    preciosLista: strip(readAll('PreciosLista')),
    promos: strip(readAll('Promociones')),
    servicios: strip(readAll('Servicios')),
    recetas: tablaPublica('Recetas')
  };
}

function enRango(fecha, desde, hasta) {
  const d = String(fecha).slice(0, 10);
  return (!desde || d >= desde) && (!hasta || d <= hasta);
}

function listar(p) {
  if (LISTABLE.indexOf(p.tabla) < 0) throw new Error('Tabla no permitida');
  let rows = readAll(p.tabla).filter(function (r) { return enRango(r.Fecha, p.desde, p.hasta); });
  rows.sort(function (a, b) { return a.Fecha < b.Fecha ? 1 : a.Fecha > b.Fecha ? -1 : b._row - a._row; });
  return strip(rows.slice(0, num(p.limit) || 500));
}

function detalle(p) {
  if (p.tipo === 'venta') {
    const v = readAll('Ventas').find(function (r) { return r.ID === p.id; });
    if (!v) throw new Error('Venta no encontrada');
    return {
      venta: strip([v])[0],
      items: strip(readAll('DetalleVentas').filter(function (r) { return r.VentaID === p.id; })),
      cobros: strip(readAll('Cobros').filter(function (r) { return r.VentaID === p.id; }))
    };
  }
  if (p.tipo === 'compra') {
    const c = readAll('Compras').find(function (r) { return r.ID === p.id; });
    if (!c) throw new Error('Compra no encontrada');
    return { compra: strip([c])[0], items: strip(readAll('DetalleCompras').filter(function (r) { return r.CompraID === p.id; })) };
  }
  if (p.tipo === 'orden') {
    const o = readAll('Ordenes').find(function (r) { return r.ID === p.id; });
    if (!o) throw new Error('Orden no encontrada');
    return { orden: strip([o])[0], items: strip(readAll('DetalleOrdenes').filter(function (r) { return r.OrdenID === p.id; })) };
  }
  throw new Error('Tipo de detalle desconocido');
}

// ---------------------------------------------------------------- stock

function stockCtx() {
  const byCode = {};
  readAll('Productos').forEach(function (p) { byCode[p.Codigo] = p; });
  return { byCode: byCode, movs: [], dirty: {}, precios: [], ajustes: [], negativo: cfgMap().StockNegativo === 'SI' };
}
function mover(ctx, code, delta, tipo, ref, obs) {
  const p = ctx.byCode[code];
  if (!p) throw new Error('Producto inexistente: ' + code);
  const nuevo = r3(num(p.Stock) + delta);
  if (nuevo < 0 && delta < 0 && !ctx.negativo) {
    throw new Error('Stock insuficiente de "' + p.Nombre + '" (disponible ' + p.Stock + ').');
  }
  p.Stock = nuevo;
  ctx.dirty[code] = p;
  ctx.movs.push({
    ID: 'M' + Date.now() + '-' + ctx.movs.length, Fecha: now(), Codigo: code, Producto: p.Nombre,
    Tipo: tipo, Cantidad: r3(delta), StockResultante: nuevo, Referencia: ref || '', Obs: obs || '', Operador: _op
  });
}
/** Las referencias se completan al final, una vez asignado el número de comprobante (evita huecos si la operación falla). */
function setRef(ctx, desde, ref) {
  for (let i = desde; i < ctx.movs.length; i++) ctx.movs[i].Referencia = ref;
}
function logPrecio(ctx, prod, antes, despues, motivo) {
  if (round0(num(antes)) === round0(num(despues))) return;
  ctx.precios.push({
    ID: 'CP' + Date.now() + '-' + ctx.precios.length, Fecha: now(), Codigo: prod.Codigo, Producto: prod.Nombre,
    Antes: round0(num(antes)), Despues: round0(num(despues)), Motivo: motivo || '', Operador: _op
  });
}
function costoPonderado(p, cant, costo) {
  const stock = num(p.Stock);
  if (stock <= 0) return costo;
  return round0((stock * num(p.Costo) + cant * costo) / (stock + cant));
}
function flush(ctx) {
  const codes = Object.keys(ctx.dirty);
  if (codes.length > 6) writeTable('Productos', readAll('Productos'));
  else codes.forEach(function (c) { writeObj('Productos', ctx.dirty[c]); });
  codes.forEach(function (c) { _sync[c] = strip([ctx.dirty[c]])[0]; });
  appendObjs('Movimientos', ctx.movs);
  appendObjs('CambiosPrecio', ctx.precios);
  appendObjs('Ajustes', ctx.ajustes);
}

// ---------------------------------------------------------------- precios y promociones

function resolvePrecio(prod, lista, listas, preciosLista) {
  const ov = preciosLista.find(function (x) { return x.Lista === lista && x.Codigo === prod.Codigo; });
  if (ov && num(ov.Precio) > 0) return round0(num(ov.Precio));
  const l = listas.find(function (x) { return x.Nombre === lista; });
  return round0(num(prod.Precio) * (1 + (l ? num(l.Porcentaje) : 0) / 100));
}
function mejorPromo(prod, cant, precio, promos, hoy) {
  let best = { desc: 0, nombre: '' };
  promos.forEach(function (pr) {
    if (pr.Activa !== 'SI') return;
    if (pr.Desde && hoy < pr.Desde) return;
    if (pr.Hasta && hoy > pr.Hasta) return;
    const aplica = pr.Alcance === 'Todo' ||
      (pr.Alcance === 'Producto' && pr.Valor === prod.Codigo) ||
      (pr.Alcance === 'Categoria' && sameKey(pr.Valor, prod.Categoria));
    if (!aplica || cant < num(pr.MinCant)) return;
    let d = 0;
    if (num(pr.Lleva) > 0 && num(pr.Lleva) > num(pr.Paga)) {
      d = Math.floor(cant / num(pr.Lleva)) * (num(pr.Lleva) - num(pr.Paga)) * precio;
    } else {
      d = cant * precio * num(pr.Porcentaje) / 100;
    }
    d = round0(d);
    if (d > best.desc) best = { desc: d, nombre: pr.Nombre };
  });
  return best;
}

// ---------------------------------------------------------------- ventas

function nuevoIdVenta(cfg) { return (cfg.PrefijoTicket || '001-001-') + pad(nextSeq('venta'), 7); }

function venta(p) {
  const cfg = cfgMap();
  const ctx = stockCtx();
  const clientes = readAll('Clientes');
  if (!clientes.length) throw new Error('No hay clientes. Ejecutá setup().');
  // Si se eligió un cliente que ya no existe se avisa, en vez de facturar en silencio a otro.
  const cli = clientes.find(function (c) { return c.ID === (p.clienteId || 'CLI-0000'); }) || (p.clienteId ? null : clientes[0]);
  if (!cli) throw new Error('El cliente elegido ya no existe. Elegí otro cliente.');
  if (cli.Activo === 'NO') throw new Error('El cliente "' + cli.Nombre + '" está dado de baja.');
  const listas = readAll('ListasPrecios');
  const preciosLista = readAll('PreciosLista');
  const promos = readAll('Promociones');
  const hoy = now().slice(0, 10);
  const lista = p.lista || cli.Lista || 'Minorista';
  const sv = p.servicio && String(p.servicio.titulo || '').trim() ? p.servicio : null;
  const mo = sv ? round0(num(sv.manoObra)) : 0;
  if (sv && (mo < 0 || mo > 1e11)) throw new Error('La mano de obra es inválida.');
  if (sv && String(sv.titulo).trim().length > 150) throw new Error('El título del servicio es demasiado largo (máximo 150 caracteres).');
  if ((!p.items || !p.items.length) && !(sv && mo > 0)) throw new Error(sv ? 'Cargá repuestos o el monto de la mano de obra.' : 'La venta no tiene productos.');
  p.items = p.items || [];

  const lines = p.items.map(function (it) {
    const prod = ctx.byCode[it.codigo];
    if (!prod || prod.Activo === 'NO') throw new Error('Producto inválido: ' + it.codigo);
    const cant = r3(num(it.cant));
    if (cant <= 0) throw new Error('Cantidad inválida para ' + prod.Nombre);
    const delLista = resolvePrecio(prod, lista, listas, preciosLista);
    const base = (it.precio !== undefined && it.precio !== '' && it.precio !== null) ? round0(num(it.precio)) : delLista;
    if (base < 0) throw new Error('Precio inválido para ' + prod.Nombre);
    const gross = round0(cant * base);
    const promo = mejorPromo(prod, cant, base, promos, hoy);
    const manual = round0((gross - promo.desc) * clamp(num(it.descPct), 0, 100) / 100);
    return { prod: prod, cant: cant, base: base, delLista: delLista, gross: gross, desc: promo.desc + manual, sub: gross - promo.desc - manual };
  });

  const g = clamp(num(p.descGlobalPct), 0, 100);
  let bruto = 0, total = 0;
  const b = { 0: 0, 5: 0, 10: 0 };
  lines.forEach(function (l) {
    l.neto = round0(l.sub * (1 - g / 100));
    bruto += l.gross;
    total += l.neto;
    const iva = num(l.prod.IVA);
    b[iva === 5 || iva === 10 ? iva : 0] += l.neto;
  });

  // Primero se valida todo (stock y pagos); recién después se toma el número de ticket.
  // La mano de obra se suma aparte (no lleva el descuento general ni mueve stock) y tributa con el IVA configurado.
  if (mo > 0) {
    const ivaMO = num(cfg.IVAManoObra);
    bruto += mo; total += mo;
    b[ivaMO === 5 || ivaMO === 10 ? ivaMO : 0] += mo;
  }
  const m0 = ctx.movs.length;
  lines.forEach(function (l) { mover(ctx, l.prod.Codigo, -l.cant, 'Venta', ''); });

  const pagos = (p.pagos || []).filter(function (x) { return num(x.monto) > 0; });
  const noEfectivo = pagos.filter(function (x) { return x.metodo !== CASH; });
  const sumNoEf = noEfectivo.reduce(function (a, x) { return a + round0(num(x.monto)); }, 0);
  if (sumNoEf > total) throw new Error('Los pagos que no son en efectivo superan el total.');
  const efNecesario = total - sumNoEf;
  const efDado = pagos.filter(function (x) { return x.metodo === CASH; }).reduce(function (a, x) { return a + round0(num(x.monto)); }, 0);
  if (efDado < efNecesario) throw new Error('El pago no cubre el total (faltan ' + (efNecesario - efDado) + ').');
  const vuelto = efDado - efNecesario;

  const id = nuevoIdVenta(cfg);
  setRef(ctx, m0, id);
  const fecha = now();
  const cobros = noEfectivo.map(function (x, i) {
    return { ID: id + '-C' + (i + 1), VentaID: id, Fecha: fecha, Metodo: x.metodo, Monto: round0(num(x.monto)), Referencia: x.ref || '' };
  });
  if (efNecesario > 0) cobros.push({ ID: id + '-CE', VentaID: id, Fecha: fecha, Metodo: CASH, Monto: efNecesario, Referencia: '' });

  const ventaObj = {
    ID: id, Fecha: fecha, ClienteID: cli.ID, Cliente: cli.Nombre, RUC: cli.RUC, Lista: lista,
    Bruto: bruto, Descuento: bruto - total, Total: total, Exenta: b[0], Gravada5: b[5], Gravada10: b[10],
    IVA5: round0(b[5] / 21), IVA10: round0(b[10] / 11), Vuelto: vuelto, Estado: 'Activa', Obs: p.obs || '', Operador: _op,
    Servicio: sv ? String(sv.titulo).trim() : '', Equipo: sv ? String(sv.equipo || '').trim().slice(0, 100) : '', Serie: sv ? String(sv.serie || '').trim().slice(0, 60) : '',
    Falla: sv ? String(sv.falla || '').trim().slice(0, 300) : '', ManoObra: mo
  };
  const detalles = lines.map(function (l) {
    return {
      VentaID: id, Codigo: l.prod.Codigo, Producto: l.prod.Nombre, Cant: l.cant, Precio: l.base,
      Descuento: l.gross - l.neto, Neto: l.neto, IVA: num(l.prod.IVA), Costo: num(l.prod.Costo), CantDev: 0, PrecioLista: l.delLista
    };
  });

  appendObjs('Ventas', [ventaObj]);
  appendObjs('DetalleVentas', detalles);
  appendObjs('Cobros', cobros);
  flush(ctx);
  return { venta: ventaObj, items: detalles, cobros: cobros };
}

function netoPorMetodo(cobros) {
  const m = {};
  cobros.forEach(function (c) { m[c.Metodo] = (m[c.Metodo] || 0) + num(c.Monto); });
  return m;
}

function anularVenta(p) {
  const v = readAll('Ventas').find(function (r) { return r.ID === p.id; });
  if (!v) throw new Error('Venta no encontrada');
  if (v.Estado === 'Anulada') throw new Error('La venta ya está anulada.');
  const items = readAll('DetalleVentas').filter(function (r) { return r.VentaID === p.id; });
  const ctx = stockCtx();
  items.forEach(function (it) {
    const resto = r3(num(it.Cant) - num(it.CantDev));
    if (resto > 0) mover(ctx, it.Codigo, resto, 'Anulación venta', p.id, p.motivo);
  });
  const cobros = readAll('Cobros').filter(function (r) { return r.VentaID === p.id; });
  const neto = netoPorMetodo(cobros);
  const fecha = now();
  const rev = Object.keys(neto).filter(function (m) { return neto[m] !== 0; }).map(function (m, i) {
    return { ID: p.id + '-A' + (i + 1), VentaID: p.id, Fecha: fecha, Metodo: m, Monto: -neto[m], Referencia: 'Anulación' };
  });
  v.Estado = 'Anulada';
  v.Obs = (v.Obs ? v.Obs + ' | ' : '') + 'Anulada' + (_op ? ' por ' + _op : '') + ': ' + (p.motivo || '');
  writeObj('Ventas', v);
  appendObjs('Cobros', rev);
  flush(ctx);
  return { id: p.id, estado: 'Anulada' };
}

function devolverVenta(p) {
  const v = readAll('Ventas').find(function (r) { return r.ID === p.id; });
  if (!v) throw new Error('Venta no encontrada');
  if (v.Estado === 'Anulada') throw new Error('La venta está anulada.');
  const det = readAll('DetalleVentas').filter(function (r) { return r.VentaID === p.id; });
  const ctx = stockCtx();
  let total = 0;
  const resumen = [];
  const cambiados = [];
  (p.items || []).forEach(function (x) {
    const cant = r3(num(x.cant));
    if (cant <= 0) return;
    const d = det.find(function (r) { return r.Codigo === x.codigo; });
    if (!d) throw new Error('El producto ' + x.codigo + ' no está en la venta.');
    if (cant > r3(num(d.Cant) - num(d.CantDev))) throw new Error('Devolución mayor a lo vendido de "' + d.Producto + '".');
    const monto = round0(num(d.Neto) * cant / num(d.Cant));
    total += monto;
    d.CantDev = r3(num(d.CantDev) + cant);
    resumen.push({ codigo: d.Codigo, producto: d.Producto, cant: cant, monto: monto });
    if (cambiados.indexOf(d) < 0) cambiados.push(d);
    mover(ctx, d.Codigo, cant, 'Devolución venta', p.id, p.motivo);
    // Mercadería que vuelve dañada: entra y sale como merma, así queda registrada la pérdida.
    if (p.reingresa === false) ajusteEn(ctx, { codigo: d.Codigo, tipo: 'Merma', cantidad: cant, motivo: 'Devolución ' + p.id + ' sin reingreso' + (p.motivo ? ': ' + p.motivo : '') });
  });
  if (!resumen.length) throw new Error('No hay cantidades para devolver.');
  cambiados.forEach(function (d) { writeObj('DetalleVentas', d); });
  const todo = det.every(function (d) { return num(d.CantDev) >= num(d.Cant); });
  v.Estado = todo ? 'Devuelta' : 'Devolución parcial';
  writeObj('Ventas', v);
  const fecha = now();
  const did = 'DV-' + pad(nextSeq('devolucion'), 5);
  const metodo = p.metodo || CASH;
  appendObjs('Devoluciones', [{ ID: did, Fecha: fecha, Tipo: 'Venta', Ref: p.id, Total: total, Metodo: metodo, Motivo: p.motivo || '', Detalle: JSON.stringify(resumen), Operador: _op }]);
  appendObjs('Cobros', [{ ID: did, VentaID: p.id, Fecha: fecha, Metodo: metodo, Monto: -total, Referencia: 'Devolución' }]);
  flush(ctx);
  return { id: did, total: total, estado: v.Estado };
}

// ---------------------------------------------------------------- compras y órdenes

/**
 * Línea comprada "por paquete": paq paquetes de porPaq unidades a costoPaq cada uno.
 * El stock y los costos siempre se guardan en unidades; paq/porPaq solo quedan anotados para mostrar "3 paq × 12".
 * Devuelve null si la línea es por unidad.
 */
function lineaPaquete(it, prod, costoDefault) {
  const paq = num(it.paq);
  if (!(paq > 0)) return null;
  const por = num(it.porPaq);
  if (paq !== Math.floor(paq) || paq > 100000) throw new Error('Los paquetes de "' + prod.Nombre + '" deben ser un número entero.');
  if (por < 2 || por !== Math.floor(por) || por > 100000) throw new Error('Indicá cuántas unidades trae el paquete de "' + prod.Nombre + '" (2 o más).');
  const cp = it.costoPaq !== undefined && it.costoPaq !== '' && it.costoPaq !== null ? round0(num(it.costoPaq)) : round0(num(costoDefault) * por);
  if (cp < 0) throw new Error('Costo inválido para ' + prod.Nombre);
  return { cant: paq * por, costo: round0(cp / por), sub: round0(paq * cp), paq: paq, porPaq: por };
}

function crearCompra(ctx, p) {
  const prov = readAll('Proveedores').find(function (x) { return x.ID === p.proveedorId; });
  if (!prov) throw new Error('Elegí un proveedor.');
  if (!p.items || !p.items.length) throw new Error('La compra no tiene productos.');
  const fac = String(p.factura || '').trim();
  if (fac && !p.confirmarFactura) {
    const rep = readAll('Compras').find(function (c) { return c.ProveedorID === prov.ID && c.Estado !== 'Anulada' && sameKey(String(c.Factura).trim(), fac); });
    // El navegador reconoce este aviso y pregunta antes de cargarla otra vez.
    if (rep) throw new Error('FACTURA_REPETIDA|' + rep.ID + '|La factura ' + fac + ' de ' + prov.Nombre + ' ya está cargada en la compra ' + rep.ID + '.');
  }
  const m0 = ctx.movs.length;
  let total = 0;
  const lineas = p.items.map(function (it) {
    const prod = ctx.byCode[it.codigo];
    if (!prod) throw new Error('Producto inexistente: ' + it.codigo);
    const lp = lineaPaquete(it, prod, prod.Costo);
    // Lo que se acaba de cargar queda en el producto, para no tener que escribirlo de nuevo la próxima vez.
    if (!prod.ProveedorID) prod.ProveedorID = prov.ID;
    if (lp && !num(prod.UnidPaq)) prod.UnidPaq = lp.porPaq;
    const cant = lp ? lp.cant : r3(num(it.cant));
    const costo = lp ? lp.costo : round0(num(it.costo));
    if (cant <= 0) throw new Error('Cantidad inválida para ' + prod.Nombre);
    if (costo < 0) throw new Error('Costo inválido para ' + prod.Nombre);
    const sub = lp ? lp.sub : round0(cant * costo);
    total += sub;
    prod.Costo = costoPonderado(prod, cant, costo);
    if (num(it.precio) > 0) {
      logPrecio(ctx, prod, prod.Precio, num(it.precio), 'Compra');
      prod.Precio = round0(num(it.precio));
    }
    mover(ctx, prod.Codigo, cant, 'Compra', '', p.factura);
    return { prod: prod, cant: cant, costo: costo, sub: sub, paq: lp ? lp.paq : 0, porPaq: lp ? lp.porPaq : 0 };
  });
  const id = 'C-' + pad(nextSeq('compra'), 6);
  setRef(ctx, m0, id);
  const detalles = lineas.map(function (l) {
    return { CompraID: id, Codigo: l.prod.Codigo, Producto: l.prod.Nombre, Cant: l.cant, Costo: l.costo, Subtotal: l.sub, CantDev: 0, Paq: l.paq, PorPaq: l.porPaq };
  });
  const compraObj = {
    ID: id, Fecha: now(), ProveedorID: prov.ID, Proveedor: prov.Nombre, Factura: p.factura || '',
    Total: total, Estado: 'Activa', OrdenID: p.ordenId || '', Obs: p.obs || '', Operador: _op
  };
  appendObjs('Compras', [compraObj]);
  appendObjs('DetalleCompras', detalles);
  return { compra: compraObj, items: detalles };
}

function compra(p) {
  const ctx = stockCtx();
  const r = crearCompra(ctx, p);
  flush(ctx);
  return r;
}

function anularCompra(p) {
  const c = readAll('Compras').find(function (r) { return r.ID === p.id; });
  if (!c) throw new Error('Compra no encontrada');
  if (c.Estado === 'Anulada') throw new Error('La compra ya está anulada.');
  const ctx = stockCtx();
  const devueltoOrden = {};
  readAll('DetalleCompras').filter(function (r) { return r.CompraID === p.id; }).forEach(function (d) {
    const resto = r3(num(d.Cant) - num(d.CantDev));
    if (resto > 0) mover(ctx, d.Codigo, -resto, 'Anulación compra', p.id, p.motivo);
    if (resto > 0 && c.OrdenID) devueltoOrden[d.Codigo] = r3((devueltoOrden[d.Codigo] || 0) + resto);
  });
  // Si la compra venía de una orden, lo anulado vuelve a quedar pendiente en esa orden.
  if (c.OrdenID) {
    const o = readAll('Ordenes').find(function (r) { return r.ID === c.OrdenID; });
    if (o && o.Estado !== 'Cancelada') {
      const dets = readAll('DetalleOrdenes').filter(function (r) { return r.OrdenID === o.ID; });
      dets.forEach(function (d) {
        const q = devueltoOrden[d.Codigo];
        if (!q) return;
        d.Recibido = Math.max(0, r3(num(d.Recibido) - q));
        writeObj('DetalleOrdenes', d);
        devueltoOrden[d.Codigo] = 0;
      });
      o.Estado = dets.some(function (d) { return num(d.Recibido) > 0; }) ? 'Parcial' : 'Pendiente';
      writeObj('Ordenes', o);
    }
  }
  c.Estado = 'Anulada';
  c.Obs = (c.Obs ? c.Obs + ' | ' : '') + 'Anulada' + (_op ? ' por ' + _op : '') + ': ' + (p.motivo || '');
  writeObj('Compras', c);
  flush(ctx);
  return { id: p.id, estado: 'Anulada' };
}

function devolverCompra(p) {
  const c = readAll('Compras').find(function (r) { return r.ID === p.id; });
  if (!c) throw new Error('Compra no encontrada');
  if (c.Estado === 'Anulada') throw new Error('La compra está anulada.');
  const det = readAll('DetalleCompras').filter(function (r) { return r.CompraID === p.id; });
  const ctx = stockCtx();
  let total = 0;
  const resumen = [];
  const cambiados = [];
  (p.items || []).forEach(function (x) {
    const cant = r3(num(x.cant));
    if (cant <= 0) return;
    const d = det.find(function (r) { return r.Codigo === x.codigo; });
    if (!d) throw new Error('El producto ' + x.codigo + ' no está en la compra.');
    if (cant > r3(num(d.Cant) - num(d.CantDev))) throw new Error('Devolución mayor a lo comprado de "' + d.Producto + '".');
    const monto = round0(cant * num(d.Costo));
    total += monto;
    d.CantDev = r3(num(d.CantDev) + cant);
    resumen.push({ codigo: d.Codigo, producto: d.Producto, cant: cant, monto: monto });
    if (cambiados.indexOf(d) < 0) cambiados.push(d);
    mover(ctx, d.Codigo, -cant, 'Devolución compra', p.id, p.motivo);
  });
  if (!resumen.length) throw new Error('No hay cantidades para devolver.');
  cambiados.forEach(function (d) { writeObj('DetalleCompras', d); });
  c.Estado = det.every(function (d) { return num(d.CantDev) >= num(d.Cant); }) ? 'Devuelta' : 'Devolución parcial';
  writeObj('Compras', c);
  const did = 'DC-' + pad(nextSeq('devolucion'), 5);
  appendObjs('Devoluciones', [{ ID: did, Fecha: now(), Tipo: 'Compra', Ref: p.id, Total: total, Metodo: '', Motivo: p.motivo || '', Detalle: JSON.stringify(resumen), Operador: _op }]);
  flush(ctx);
  return { id: did, total: total, estado: c.Estado };
}

function crearOrden(p) {
  const prov = readAll('Proveedores').find(function (x) { return x.ID === p.proveedorId; });
  if (!prov) throw new Error('Elegí un proveedor.');
  if (!p.items || !p.items.length) throw new Error('La orden no tiene productos.');
  const prods = {};
  readAll('Productos').forEach(function (x) { prods[x.Codigo] = x; });
  let total = 0;
  const lineas = p.items.map(function (it) {
    const prod = prods[it.codigo];
    if (!prod) throw new Error('Producto inexistente: ' + it.codigo);
    const lp = lineaPaquete(it, prod, prod.Costo);
    const cant = lp ? lp.cant : r3(num(it.cant));
    if (cant <= 0) throw new Error('Cantidad inválida para ' + prod.Nombre);
    const costo = lp ? lp.costo : (it.costo !== undefined && it.costo !== '' ? round0(num(it.costo)) : num(prod.Costo));
    if (costo < 0) throw new Error('Costo inválido para ' + prod.Nombre);
    const sub = lp ? lp.sub : round0(cant * costo);
    total += sub;
    return { prod: prod, cant: cant, costo: costo, sub: sub, paq: lp ? lp.paq : 0, porPaq: lp ? lp.porPaq : 0 };
  });
  const id = 'OC-' + pad(nextSeq('orden'), 5);
  const det = lineas.map(function (l) {
    return { OrdenID: id, Codigo: l.prod.Codigo, Producto: l.prod.Nombre, Cant: l.cant, Costo: l.costo, Subtotal: l.sub, Recibido: 0, Paq: l.paq, PorPaq: l.porPaq };
  });
  const o = { ID: id, Fecha: now(), ProveedorID: prov.ID, Proveedor: prov.Nombre, Estado: 'Pendiente', Total: total, Obs: p.obs || '', Operador: _op };
  appendObjs('Ordenes', [o]);
  appendObjs('DetalleOrdenes', det);
  return { orden: o, items: det };
}

function estadoOrden(p) {
  const o = readAll('Ordenes').find(function (r) { return r.ID === p.id; });
  if (!o) throw new Error('Orden no encontrada');
  if (o.Estado === 'Recibida') throw new Error('La orden ya fue recibida completa.');
  if (['Pendiente', 'Cancelada'].indexOf(p.estado) < 0) throw new Error('Estado inválido');
  if (p.estado === 'Pendiente') {
    const hayRecibido = readAll('DetalleOrdenes').some(function (d) { return d.OrdenID === o.ID && num(d.Recibido) > 0; });
    o.Estado = hayRecibido ? 'Parcial' : 'Pendiente';
  } else {
    o.Estado = 'Cancelada';
  }
  writeObj('Ordenes', o);
  return { id: o.ID, estado: o.Estado };
}

/** Recibe total o parcialmente. Si falta mercadería, la orden queda "Parcial" con el saldo pendiente. */
function recibirOrden(p) {
  const o = readAll('Ordenes').find(function (r) { return r.ID === p.id; });
  if (!o) throw new Error('Orden no encontrada');
  if (['Pendiente', 'Parcial'].indexOf(o.Estado) < 0) throw new Error('Solo se reciben órdenes pendientes o parciales.');
  const det = readAll('DetalleOrdenes').filter(function (r) { return r.OrdenID === o.ID; });
  const items = (p.items && p.items.length ? p.items : det.map(function (d) {
    return { codigo: d.Codigo, cant: Math.max(0, r3(num(d.Cant) - num(d.Recibido))), costo: d.Costo };
  })).filter(function (i) { return num(i.cant) > 0; });
  if (!items.length) throw new Error('No hay cantidades recibidas.');
  items.forEach(function (i) {
    if (!det.some(function (d) { return d.Codigo === i.codigo; })) throw new Error('El producto ' + i.codigo + ' no pertenece a la orden.');
  });
  const ctx = stockCtx();
  const r = crearCompra(ctx, { proveedorId: o.ProveedorID, factura: p.factura, confirmarFactura: p.confirmarFactura, items: items, ordenId: o.ID, obs: 'Recepción de ' + o.ID });
  const cambiados = [];
  r.items.forEach(function (i) { // cantidades ya en unidades (si se recibió por paquete)
    const d = det.find(function (x) { return x.Codigo === i.Codigo; });
    d.Recibido = r3(num(d.Recibido) + num(i.Cant));
    if (cambiados.indexOf(d) < 0) cambiados.push(d);
  });
  cambiados.forEach(function (d) { writeObj('DetalleOrdenes', d); });
  o.Estado = det.every(function (d) { return num(d.Recibido) >= num(d.Cant); }) ? 'Recibida' : 'Parcial';
  writeObj('Ordenes', o);
  flush(ctx);
  r.estado = o.Estado;
  return r;
}

// ---------------------------------------------------------------- inventario

function ajustar(p) {
  const ctx = stockCtx();
  ajusteEn(ctx, p);
  flush(ctx);
  return { ok: true };
}
function ajusteEn(ctx, p) {
  const prod = ctx.byCode[p.codigo];
  if (!prod) throw new Error('Producto inexistente: ' + p.codigo);
  const antes = num(prod.Stock);
  const cant = r3(num(p.cantidad));
  let delta;
  if (p.tipo === 'Merma' || p.tipo === 'Rotura') delta = -Math.abs(cant);
  else if (p.tipo === 'Conteo') { if (cant < 0) throw new Error('El conteo no puede ser negativo.'); delta = r3(cant - antes); }
  else if (p.tipo === 'Stock inicial') delta = Math.abs(cant);
  else if (p.tipo === 'Ajuste') delta = cant;
  else throw new Error('Tipo de ajuste inválido');
  if (delta === 0) return null;
  const m0 = ctx.movs.length;
  mover(ctx, p.codigo, delta, p.tipo, '', p.motivo);
  const id = 'AJ-' + pad(nextSeq('ajuste'), 5);
  setRef(ctx, m0, id);
  const fila = {
    ID: id, Fecha: now(), Codigo: prod.Codigo, Producto: prod.Nombre, Tipo: p.tipo,
    Antes: antes, Delta: delta, Despues: prod.Stock, Motivo: p.motivo || '', Operador: _op
  };
  ctx.ajustes.push(fila);
  return fila;
}
function conteoLote(p) {
  const ctx = stockCtx();
  let n = 0;
  (p.items || []).forEach(function (it) {
    if (it.contado === '' || it.contado === null || it.contado === undefined) return;
    if (ajusteEn(ctx, { codigo: it.codigo, tipo: 'Conteo', cantidad: it.contado, motivo: p.motivo || 'Conteo físico' })) n++;
  });
  flush(ctx);
  return { ajustados: n };
}

function transformar(p) {
  const ctx = stockCtx();
  const fin = ctx.byCode[p.codigoFinal];
  if (!fin) throw new Error('Producto final inexistente.');
  const cantidad = r3(num(p.cantidad));
  if (cantidad <= 0) throw new Error('Cantidad a producir inválida.');
  if (!p.insumos || !p.insumos.length) throw new Error('Indicá los insumos.');
  const m0 = ctx.movs.length;
  let costoTotal = 0;
  const detalle = p.insumos.map(function (i) {
    if (i.codigo === p.codigoFinal) throw new Error('El insumo no puede ser el mismo producto final.');
    const prod = ctx.byCode[i.codigo];
    if (!prod) throw new Error('Insumo inexistente: ' + i.codigo);
    const c = r3(num(i.cant));
    if (c <= 0) throw new Error('Cantidad inválida para ' + prod.Nombre);
    costoTotal += num(prod.Costo) * c;
    mover(ctx, i.codigo, -c, 'Transf. salida', '', p.obs);
    return { codigo: prod.Codigo, producto: prod.Nombre, cant: c };
  });
  const costoUnit = round0(costoTotal / cantidad);
  fin.Costo = costoPonderado(fin, cantidad, costoUnit);
  mover(ctx, fin.Codigo, cantidad, 'Transf. entrada', '', p.obs);
  const id = 'TR-' + pad(nextSeq('transformacion'), 5);
  setRef(ctx, m0, id);
  appendObjs('Transformaciones', [{ ID: id, Fecha: now(), CodigoFinal: fin.Codigo, Producto: fin.Nombre, Cantidad: cantidad, CostoUnit: costoUnit, Detalle: JSON.stringify(detalle), Operador: _op }]);
  flush(ctx);
  return { id: id, costoUnit: costoUnit };
}

// ---------------------------------------------------------------- ABM genérico

function validar(t, o, rows, ex) {
  if (t === 'Productos') {
    if (!String(o.Nombre).trim()) throw new Error('El nombre es obligatorio.');
    if ([0, 5, 10].indexOf(num(o.IVA)) < 0) throw new Error('IVA debe ser 0, 5 o 10.');
    if (num(o.Precio) < 0 || num(o.Costo) < 0 || num(o.StockMin) < 0) throw new Error('Precio, costo y stock mínimo no pueden ser negativos.');
    const up = num(o.UnidPaq);
    if (up !== 0 && (up < 2 || up !== Math.floor(up) || up > 100000)) throw new Error('"Unidades por paquete" debe ser un número entero de 2 o más (o vacío si no se compra por paquete).');
    if (num(o.Precio) > 1e11 || num(o.Costo) > 1e11 || num(o.StockMin) > 1e9) throw new Error('Alguno de los valores es demasiado grande.');
    if (o.CodigoBarras) {
      const dup = rows.find(function (r) { return r.Codigo !== o.Codigo && (r.CodigoBarras === o.CodigoBarras || r.Codigo === o.CodigoBarras); });
      if (dup) throw new Error('El código de barras ya lo usa "' + dup.Nombre + '".');
    }
    const dup2 = rows.find(function (r) { return r.Codigo !== o.Codigo && r.CodigoBarras && r.CodigoBarras === o.Codigo; });
    if (dup2) throw new Error('El código ya es código de barras de "' + dup2.Nombre + '".');
  } else if (t === 'Clientes' || t === 'Proveedores') {
    if (!String(o.Nombre).trim()) throw new Error('El nombre es obligatorio.');
    if (ex && ex.ID === 'CLI-0000' && o.Activo === 'NO') throw new Error('El cliente ocasional no se puede desactivar.');
  } else if (t === 'Servicios') {
    if (!String(o.Nombre).trim()) throw new Error('El nombre del trabajo es obligatorio.');
    if (num(o.Precio) < 0 || num(o.Precio) > 1e11) throw new Error('Precio inválido.');
  } else if (t === 'ListasPrecios') {
    if (!String(o.Nombre).trim()) throw new Error('El nombre es obligatorio.');
  } else if (t === 'PreciosLista') {
    if (!o.Lista || !o.Codigo || num(o.Precio) <= 0) throw new Error('Lista, producto y precio son obligatorios.');
  } else if (t === 'Promociones') {
    if (!String(o.Nombre).trim()) throw new Error('El nombre es obligatorio.');
    if (['Todo', 'Producto', 'Categoria'].indexOf(o.Alcance) < 0) throw new Error('Alcance inválido.');
    if (o.Alcance !== 'Todo' && !o.Valor) throw new Error('Indicá el producto o la categoría.');
    const lleva = num(o.Lleva);
    if (lleva > 0 && num(o.Paga) >= lleva) throw new Error('"Paga" debe ser menor que "Lleva".');
    if (!(lleva > 0) && !(num(o.Porcentaje) > 0 && num(o.Porcentaje) <= 100)) throw new Error('Indicá un porcentaje (1-100) o un Lleva/Paga.');
  } else if (t === 'Recetas') {
    if (!String(o.Nombre).trim() || !o.CodigoFinal) throw new Error('Nombre y producto final son obligatorios.');
    if (num(o.Rinde) <= 0) throw new Error('El rendimiento debe ser mayor a 0.');
  }
}

function upsertMany(t, list) {
  if (!KEYS[t]) throw new Error('Tabla no editable: ' + t);
  const rows = readAll(t);
  const keys = KEYS[t];
  const nuevos = [];
  const cambiados = [];
  const precioLog = [];
  const result = { creados: 0, actualizados: 0, errores: [], claves: [] };
  list.forEach(function (d, idx) {
    try {
      d = Object.assign({}, d);
      if (t === 'Recetas' && Array.isArray(d.Insumos)) d.Insumos = JSON.stringify(d.Insumos);
      if (t === 'Productos' && !d.Codigo) {
        d.Codigo = 'P' + pad(nextSeq('producto'), 5);
      }
      if (AUTOID[t] && !d[keys[0]]) d[keys[0]] = AUTOID[t][0] + pad(nextSeq(t), AUTOID[t][1]);
      const same = function (r) { return keys.every(function (k) { return String(r[k]) === String(d[k]); }); };
      const ex = rows.find(same);
      const o = {};
      COLS[t].forEach(function (c, j) {
        if (d[c] !== undefined && d[c] !== null) o[c] = TEXT[t][j] ? String(d[c]).trim().slice(0, c === 'Insumos' ? 20000 : 500) : num(d[c]);
        else if (ex) o[c] = ex[c];
        else if (GLOBAL_DEFAULTS[c] !== undefined) o[c] = GLOBAL_DEFAULTS[c];
        else o[c] = TEXT[t][j] ? '' : 0;
      });
      if (t === 'Productos') { o.Stock = ex ? ex.Stock : 0; o.Foto = ex ? ex.Foto : ''; } // el stock y la foto solo cambian por sus propias operaciones
      if (t === 'Clientes' && ex && ex.ID === 'CLI-0000') o.Nombre = ex.Nombre;
      if (['Productos', 'Clientes', 'Proveedores', 'Promociones', 'Recetas'].indexOf(t) >= 0 && !ex && !o[keys[0]]) throw new Error('Falta la clave');
      validar(t, o, rows.concat(nuevos), ex);
      if (ex) {
        if (t === 'Productos' && round0(num(ex.Precio)) !== round0(num(o.Precio))) {
          precioLog.push({ ID: 'CP' + Date.now() + '-' + precioLog.length, Fecha: now(), Codigo: ex.Codigo, Producto: o.Nombre, Antes: round0(num(ex.Precio)), Despues: round0(num(o.Precio)), Motivo: 'Edición', Operador: _op });
        }
        Object.keys(o).forEach(function (k) { ex[k] = o[k]; });
        if (cambiados.indexOf(ex) < 0) cambiados.push(ex);
        result.actualizados++;
      }
      else { rows.push(o); nuevos.push(o); result.creados++; }
      result.claves.push(o[keys[0]]);
    } catch (e) {
      result.errores.push('Fila ' + (idx + 1) + ': ' + e.message);
    }
  });
  if (cambiados.length + nuevos.length <= 20) {
    // Pocas filas (lo normal al guardar un formulario): se escriben solo esas, no toda la hoja.
    cambiados.forEach(function (o) { writeObj(t, o); });
    appendObjs(t, nuevos);
  } else if (result.creados || result.actualizados) writeTable(t, rows);
  appendObjs('CambiosPrecio', precioLog);
  return result;
}

function guardar(p) {
  const d = Object.assign({}, p.data);
  const stockInicial = num(d.StockInicial);
  delete d.StockInicial;
  const existe = p.tabla === 'Productos' && !!d.Codigo && readAll('Productos').some(function (x) { return x.Codigo === d.Codigo; });
  // Un producto nuevo con un código ya usado pisaría al existente: se avisa en vez de sobrescribir.
  if (p.nuevo && existe) throw new Error('Ya existe un producto con el código ' + d.Codigo + '. Buscalo en la lista o usá otro código.');
  const esNuevo = p.tabla === 'Productos' && !existe;
  if (p.tabla === 'Productos' && !d.Codigo) d.Codigo = 'P' + pad(nextSeq('producto'), 5);
  const r = upsertMany(p.tabla, [d]);
  if (r.errores.length) throw new Error(r.errores[0].replace(/^Fila 1: /, ''));
  if (p.tabla === 'Productos') {
    const prod = readAll('Productos').find(function (x) { return x.Codigo === d.Codigo; });
    if (prod) _sync[prod.Codigo] = strip([prod])[0];
    if (esNuevo && stockInicial > 0) {
      const ctx = stockCtx();
      ajusteEn(ctx, { codigo: d.Codigo, tipo: 'Stock inicial', cantidad: stockInicial, motivo: 'Alta de producto' });
      flush(ctx);
    }
  } else _syncT[p.tabla] = 1;
  return { codigo: d.Codigo || d.ID || r.claves[0] || '', creados: r.creados, actualizados: r.actualizados };
}

function eliminar(p) {
  const t = p.tabla;
  if (!KEYS[t]) throw new Error('Tabla no editable');
  const keys = KEYS[t];
  const rows = readAll(t);
  const same = function (r) { return keys.every(function (k) { return String(r[k]) === String(p.key[k]); }); };
  const ex = rows.find(same);
  if (!ex) throw new Error('Registro no encontrado');
  if (t === 'Clientes' && ex.ID === 'CLI-0000') throw new Error('El cliente ocasional no se puede eliminar.');
  if (t === 'ListasPrecios' && ex.Nombre === 'Minorista') throw new Error('La lista Minorista no se puede eliminar.');
  if (t === 'ListasPrecios') {
    const nCli = readAll('Clientes').filter(function (c) { return sameKey(c.Lista, ex.Nombre); }).length;
    const nPre = readAll('PreciosLista').filter(function (r) { return sameKey(r.Lista, ex.Nombre); }).length;
    if (nCli || nPre) throw new Error('La lista "' + ex.Nombre + '" está en uso (' + nCli + ' cliente(s), ' + nPre + ' precio(s) especiales). Cambiá esos clientes de lista y borrá sus precios antes de eliminarla.');
  }
  if (SOFT_DELETE[t]) {
    ex.Activo = p.activo === 'SI' ? 'SI' : 'NO';
    writeObj(t, ex);
    if (t === 'Productos') _sync[ex.Codigo] = strip([ex])[0]; else _syncT[t] = 1;
    return { estado: ex.Activo };
  }
  writeTable(t, rows.filter(function (r) { return !same(r); }));
  _syncT[t] = 1;
  return { estado: 'Eliminado' };
}

function importar(p) {
  if (['Productos', 'Clientes', 'Proveedores'].indexOf(p.tabla) < 0) throw new Error('Solo se importan Productos, Clientes y Proveedores.');
  if (!p.filas || !p.filas.length) throw new Error('El archivo no tiene filas.');
  if (p.filas.length > 3000) throw new Error('El archivo tiene más de 3000 filas: dividilo en partes para importarlo.');
  const existentes = readAll(p.tabla);
  const lista = p.filas.map(function (f) {
    f = Object.assign({}, f);
    delete f.Stock; // el stock se carga con compras o ajustes
    Object.keys(f).forEach(function (k) { if (f[k] === '' || f[k] === null) delete f[k]; }); // celda vacía = no cambiar
    if (p.tabla !== 'Productos' && !f.ID && f.Nombre) {
      const m = existentes.find(function (e) { return sameKey(e.Nombre, f.Nombre); });
      if (m) f.ID = m.ID;
    }
    // Productos sin código: se reconocen por código de barras o por nombre, para no duplicarlos al reimportar.
    if (p.tabla === 'Productos' && !f.Codigo) {
      const bc = f.CodigoBarras ? String(f.CodigoBarras).trim() : '';
      const m2 = (bc && existentes.find(function (e) { return e.CodigoBarras === bc || e.Codigo === bc; })) ||
        (f.Nombre && existentes.find(function (e) { return sameKey(String(e.Nombre).trim(), String(f.Nombre).trim()); }));
      if (m2) f.Codigo = m2.Codigo;
    }
    return f;
  });
  const res = upsertMany(p.tabla, lista);
  _syncT[p.tabla] = 1;
  return res;
}

function exportar(p) {
  if (p.tabla === 'Config' || !COLS[p.tabla]) throw new Error('Tabla no permitida');
  const rows = readAll(p.tabla);
  return { cols: COLS[p.tabla], rows: rows.map(function (r) { return COLS[p.tabla].map(function (c) { return r[c]; }); }) };
}

// ---------------------------------------------------------------- análisis

/** Líneas de venta netas (descontando devoluciones) de ventas no anuladas en el rango. */
function lineasVenta(desde, hasta) {
  const ventas = {};
  readAll('Ventas').forEach(function (v) {
    if (v.Estado !== 'Anulada' && enRango(v.Fecha, desde, hasta)) ventas[v.ID] = v;
  });
  const cat = {};
  readAll('Productos').forEach(function (p) { cat[p.Codigo] = p.Categoria || 'Sin categoría'; });
  const out = [];
  // La mano de obra no tiene costo de mercadería. Su tasa de IVA se deduce del propio ticket (lo gravado a cada tasa
  // menos los repuestos a esa tasa), así un cambio posterior de la configuración no altera los reportes viejos.
  const detalle = readAll('DetalleVentas');
  const ivaCfg = num(cfgMap().IVAManoObra);
  const porTasa = {};
  detalle.forEach(function (d) {
    if (!ventas[d.VentaID]) return;
    const t = num(d.IVA) === 5 || num(d.IVA) === 10 ? num(d.IVA) : 0;
    const k = d.VentaID + '|' + t;
    porTasa[k] = (porTasa[k] || 0) + num(d.Neto);
  });
  const tasaManoObra = function (v, mo) {
    const libre = function (t, col) { return num(v[col]) - (porTasa[v.ID + '|' + t] || 0); };
    if (libre(10, 'Gravada10') >= mo - 1) return 10;
    if (libre(5, 'Gravada5') >= mo - 1) return 5;
    if (libre(0, 'Exenta') >= mo - 1) return 0;
    return ivaCfg === 5 || ivaCfg === 10 ? ivaCfg : 0;
  };
  Object.keys(ventas).forEach(function (id) {
    const v = ventas[id];
    const mo = num(v.ManoObra);
    const tasaMO = mo > 0 ? tasaManoObra(v, mo) : 0;
    if (mo > 0) out.push({
      fecha: v.Fecha.slice(0, 10), ventaId: v.ID, cliente: v.Cliente, codigo: 'MANO-OBRA', producto: 'Mano de obra: ' + (v.Servicio || 'servicio'),
      categoria: 'Mano de obra', cant: 1, neto: mo, costo: 0, iva: round0(mo * tasaMO / (100 + tasaMO)), descuento: 0, ganancia: round0(mo * 100 / (100 + tasaMO))
    });
  });
  detalle.forEach(function (d) {
    const v = ventas[d.VentaID];
    if (!v) return;
    const cant = r3(num(d.Cant) - num(d.CantDev));
    if (cant <= 0) return;
    const neto = round0(num(d.Neto) * cant / num(d.Cant));
    const costo = round0(num(d.Costo) * cant);
    const tasa = num(d.IVA) === 5 || num(d.IVA) === 10 ? num(d.IVA) : 0;
    out.push({
      fecha: v.Fecha.slice(0, 10), ventaId: v.ID, cliente: v.Cliente, codigo: d.Codigo, producto: d.Producto,
      categoria: cat[d.Codigo] || 'Sin categoría', cant: cant, neto: neto, costo: costo,
      iva: round0(neto * tasa / (100 + tasa)),
      descuento: round0(num(d.Descuento) * cant / num(d.Cant)),
      ganancia: round0((neto - costo) * 100 / (100 + tasa)) // sin IVA: el impuesto no es ganancia
    });
  });
  return { ventas: ventas, lineas: out };
}

function agrupar(lineas, keyFn, init) {
  const m = {};
  lineas.forEach(function (l) {
    const k = keyFn(l);
    if (!m[k]) m[k] = Object.assign({ total: 0, margen: 0, cant: 0 }, init(l));
    m[k].total += l.neto;
    m[k].margen += l.ganancia;
    m[k].cant = r3(m[k].cant + l.cant);
  });
  return Object.keys(m).map(function (k) { return m[k]; });
}

function reporte(p) {
  const desde = p.desde || shiftDate(29);
  const hasta = p.hasta || shiftDate(0);
  return conCache('rep_' + desde + '_' + hasta, function () { return reporteCalc(desde, hasta); });
}
function reporteCalc(desde, hasta) {
  const r = lineasVenta(desde, hasta);
  const L = r.lineas;
  const tickets = {};
  L.forEach(function (l) { tickets[l.ventaId] = 1; });
  const porDia = agrupar(L, function (l) { return l.fecha; }, function (l) { return { fecha: l.fecha, tickets: 0 }; })
    .sort(function (a, b) { return a.fecha < b.fecha ? -1 : 1; });
  const ticketsDia = {};
  Object.keys(tickets).forEach(function (id) { const f = r.ventas[id].Fecha.slice(0, 10); ticketsDia[f] = (ticketsDia[f] || 0) + 1; });
  porDia.forEach(function (d) { d.tickets = ticketsDia[d.fecha] || 0; });
  const porProducto = agrupar(L, function (l) { return l.codigo; }, function (l) { return { codigo: l.codigo, producto: l.producto }; })
    .sort(function (a, b) { return b.total - a.total; });
  const porCategoria = agrupar(L, function (l) { return l.categoria; }, function (l) { return { categoria: l.categoria }; })
    .sort(function (a, b) { return b.total - a.total; });
  const porCliente = agrupar(L, function (l) { return l.cliente; }, function (l) { return { cliente: l.cliente, ids: {} }; })
    .sort(function (a, b) { return b.total - a.total; });
  const idsPorCliente = {};
  Object.keys(tickets).forEach(function (id) { const c = r.ventas[id].Cliente; idsPorCliente[c] = (idsPorCliente[c] || 0) + 1; });
  porCliente.forEach(function (c) { c.tickets = idsPorCliente[c.cliente] || 0; delete c.ids; });

  const metodos = {};
  readAll('Cobros').forEach(function (c) {
    if (enRango(c.Fecha, desde, hasta)) metodos[c.Metodo] = (metodos[c.Metodo] || 0) + num(c.Monto);
  });
  const total = L.reduce(function (a, l) { return a + l.neto; }, 0);
  const costo = L.reduce(function (a, l) { return a + l.costo; }, 0);
  const ganancia = L.reduce(function (a, l) { return a + l.ganancia; }, 0);
  // IVA y descuentos ya descuentan lo devuelto (antes salían de la venta original).
  const iva = L.reduce(function (a, l) { return a + l.iva; }, 0);
  const descuentos = L.reduce(function (a, l) { return a + l.descuento; }, 0);
  const devol = readAll('Devoluciones').filter(function (d) { return d.Tipo === 'Venta' && enRango(d.Fecha, desde, hasta); })
    .reduce(function (a, d) { return a + num(d.Total); }, 0);
  return {
    desde: desde, hasta: hasta,
    totales: { ventas: total, tickets: Object.keys(tickets).length, costo: costo, margen: ganancia, iva: iva, descuentos: descuentos, devoluciones: devol },
    porDia: porDia, porProducto: porProducto, porCategoria: porCategoria, porCliente: porCliente,
    porMetodo: Object.keys(metodos).map(function (m) { return { metodo: m, total: metodos[m] }; }).sort(function (a, b) { return b.total - a.total; })
  };
}

function dashboard() {
  return conCache('dash_' + shiftDate(0), dashboardCalc);
}
function dashboardCalc() {
  const hoy = shiftDate(0);
  const mes = hoy.slice(0, 7) + '-01';
  const ini14 = shiftDate(13);
  const desde = ini14 < mes ? ini14 : mes;
  const r = lineasVenta(desde, hoy);
  const suma = function (arr) { return arr.reduce(function (a, l) { return a + l.neto; }, 0); };
  const margen = function (arr) { return arr.reduce(function (a, l) { return a + l.ganancia; }, 0); };
  const cuenta = function (arr) { const s = {}; arr.forEach(function (l) { s[l.ventaId] = 1; }); return Object.keys(s).length; };
  const lHoy = r.lineas.filter(function (l) { return l.fecha === hoy; });
  const lMes = r.lineas.filter(function (l) { return l.fecha >= mes; });
  const serie = [];
  for (let i = 13; i >= 0; i--) {
    const f = shiftDate(i);
    serie.push({ fecha: f, total: suma(r.lineas.filter(function (l) { return l.fecha === f; })) });
  }
  const top = agrupar(lMes, function (l) { return l.codigo; }, function (l) { return { producto: l.producto }; })
    .sort(function (a, b) { return b.total - a.total; }).slice(0, 5);
  const prods = readAll('Productos').filter(function (x) { return x.Activo !== 'NO'; });
  return {
    hoy: { total: suma(lHoy), tickets: cuenta(lHoy), margen: margen(lHoy) },
    mes: { total: suma(lMes), tickets: cuenta(lMes), margen: margen(lMes) },
    serie: serie, top: top,
    stockBajo: prods.filter(function (x) { return num(x.StockMin) > 0 && num(x.Stock) <= num(x.StockMin); }).length,
    valorCosto: prods.reduce(function (a, x) { return a + Math.max(0, num(x.Stock)) * num(x.Costo); }, 0),
    valorVenta: prods.reduce(function (a, x) { return a + Math.max(0, num(x.Stock)) * num(x.Precio); }, 0),
    productos: prods.length
  };
}

/** Entradas y salidas por producto en los últimos N días (frecuencia y cantidades). */
function rotacion(p) {
  const dias = num(p.dias) || 90;
  const desde = shiftDate(dias);
  const prods = {};
  readAll('Productos').forEach(function (x) { prods[x.Codigo] = x; });
  const m = {};
  readAll('Movimientos').forEach(function (mv) {
    if (!enRango(mv.Fecha, desde, null)) return;
    if (['Venta', 'Compra', 'Transf. entrada', 'Transf. salida', 'Devolución venta', 'Devolución compra', 'Anulación venta', 'Anulación compra'].indexOf(mv.Tipo) < 0) return;
    const x = m[mv.Codigo] || (m[mv.Codigo] = { codigo: mv.Codigo, producto: mv.Producto, entradasN: 0, entradas: 0, salidasN: 0, salidas: 0 });
    if (num(mv.Cantidad) > 0) { x.entradasN++; x.entradas = r3(x.entradas + num(mv.Cantidad)); }
    else { x.salidasN++; x.salidas = r3(x.salidas + Math.abs(num(mv.Cantidad))); }
  });
  return Object.keys(m).map(function (k) { m[k].stock = prods[k] ? prods[k].Stock : 0; return m[k]; });
}

function alertas() {
  const cfg = cfgMap();
  const dias = num(cfg.DiasCobertura) || 30;
  const vend = {};
  lineasVenta(shiftDate(29), shiftDate(0)).lineas.forEach(function (l) { vend[l.codigo] = (vend[l.codigo] || 0) + l.cant; });
  // Lo que ya se pidió y todavía no llegó, para no duplicar pedidos.
  const abiertas = {};
  readAll('Ordenes').forEach(function (o) { if (o.Estado === 'Pendiente' || o.Estado === 'Parcial') abiertas[o.ID] = 1; });
  const enCamino = {};
  readAll('DetalleOrdenes').forEach(function (d) {
    if (abiertas[d.OrdenID]) enCamino[d.Codigo] = r3((enCamino[d.Codigo] || 0) + Math.max(0, num(d.Cant) - num(d.Recibido)));
  });
  const provs = {};
  readAll('Proveedores').forEach(function (x) { provs[x.ID] = x.Nombre; });
  return readAll('Productos')
    .filter(function (x) { return x.Activo !== 'NO' && num(x.StockMin) > 0 && num(x.Stock) <= num(x.StockMin); })
    .map(function (x) {
      const v30 = r3(vend[x.Codigo] || 0);
      const pedido = enCamino[x.Codigo] || 0;
      const objetivo = Math.max(num(x.StockMin) * 2, Math.ceil(v30 / 30 * dias));
      return {
        codigo: x.Codigo, producto: x.Nombre, categoria: x.Categoria, stock: x.Stock, minimo: x.StockMin,
        vendido30: v30, pedido: pedido, sugerida: Math.max(0, Math.ceil(objetivo - num(x.Stock) - pedido)), costo: x.Costo,
        proveedorId: x.ProveedorID, proveedor: provs[x.ProveedorID] || ''
      };
    })
    .sort(function (a, b) { return num(a.stock) - num(b.stock); });
}

/**
 * Pedido de compra armado desde la lista de productos: alternativa a cargar la orden a mano.
 * items: [{codigo, cant, costo?, proveedorId?}]. Si un producto no trae proveedor se usa el habitual
 * y, si tampoco lo tiene, "proveedorId" general. Crea una orden por proveedor.
 */
function pedidoCompra(p) {
  const items = p.items || [];
  if (!items.length) throw new Error('No hay productos en el pedido.');
  if (items.length > 300) throw new Error('El pedido tiene demasiados productos (máximo 300).');
  const prods = {};
  readAll('Productos').forEach(function (x) { prods[x.Codigo] = x; });
  const provs = {};
  readAll('Proveedores').forEach(function (x) { provs[x.ID] = x; });
  const grupos = {};
  const vistos = {};
  items.forEach(function (it) {
    const prod = prods[it.codigo];
    if (!prod) throw new Error('Producto inexistente: ' + it.codigo);
    if (vistos[prod.Codigo]) throw new Error('El producto "' + prod.Nombre + '" está repetido en el pedido.');
    vistos[prod.Codigo] = 1;
    if (!(num(it.paq) > 0) && num(it.cant) <= 0) throw new Error('Cantidad inválida para ' + prod.Nombre);
    const pid = String(it.proveedorId || prod.ProveedorID || p.proveedorId || '');
    if (!pid || !provs[pid]) throw new Error('Elegí un proveedor para "' + prod.Nombre + '".');
    if (provs[pid].Activo === 'NO') throw new Error('El proveedor "' + provs[pid].Nombre + '" está dado de baja.');
    (grupos[pid] = grupos[pid] || []).push({ codigo: prod.Codigo, cant: it.cant, costo: it.costo, paq: it.paq, porPaq: it.porPaq, costoPaq: it.costoPaq });
  });
  const ordenes = Object.keys(grupos).map(function (pid) {
    const r = crearOrden({ proveedorId: pid, items: grupos[pid], obs: String(p.obs || 'Pedido desde Productos').slice(0, 200) });
    return { id: r.orden.ID, proveedor: r.orden.Proveedor, total: r.orden.Total, lineas: r.items.length };
  });
  return { ordenes: ordenes };
}

/** Ventas del rango; con "q" busca por ticket, cliente, RUC, operador, observación o producto. */
function buscarVentas(p) {
  const q = String(p.q || '').toLowerCase().trim();
  let rows = readAll('Ventas').filter(function (v) { return enRango(v.Fecha, p.desde, p.hasta) && (!p.clienteId || v.ClienteID === p.clienteId); });
  if (q) {
    const ids = {};
    readAll('DetalleVentas').forEach(function (d) {
      if (String(d.Producto).toLowerCase().indexOf(q) >= 0 || String(d.Codigo).toLowerCase().indexOf(q) >= 0) ids[d.VentaID] = 1;
    });
    rows = rows.filter(function (v) {
      return ids[v.ID] || [v.ID, v.Cliente, v.RUC, v.Obs, v.Operador, v.Servicio, v.Equipo, v.Serie].some(function (x) { return String(x).toLowerCase().indexOf(q) >= 0; });
    });
  }
  rows.sort(function (a, b) { return a.Fecha < b.Fecha ? 1 : a.Fecha > b.Fecha ? -1 : b._row - a._row; });
  return { total: rows.length, ventas: strip(rows.slice(0, 300)) };
}

/** Compara el stock de cada producto con la suma de sus movimientos. */
function auditoriaStock() {
  const sumas = {};
  const movs = readAll('Movimientos');
  movs.forEach(function (m) { sumas[m.Codigo] = r3((sumas[m.Codigo] || 0) + num(m.Cantidad)); });
  const prods = readAll('Productos');
  const dif = [];
  prods.forEach(function (x) {
    const calc = sumas[x.Codigo] || 0;
    if (Math.abs(num(x.Stock) - calc) > 0.0005) dif.push({ codigo: x.Codigo, producto: x.Nombre, stock: num(x.Stock), calculado: calc, dif: r3(num(x.Stock) - calc) });
  });
  return { revisados: prods.length, movimientos: movs.length, diferencias: dif };
}
/** Deja el stock igual a lo que dicen los movimientos y lo anota en Ajustes (tipo "Auditoría"). */
function corregirStock(p) {
  const sel = {};
  (p.codigos || []).forEach(function (c) { sel[c] = 1; });
  const sumas = {};
  readAll('Movimientos').forEach(function (m) { sumas[m.Codigo] = r3((sumas[m.Codigo] || 0) + num(m.Cantidad)); });
  const prods = readAll('Productos');
  const filas = [];
  prods.forEach(function (x) {
    if (!sel[x.Codigo]) return;
    const calc = sumas[x.Codigo] || 0;
    if (Math.abs(num(x.Stock) - calc) <= 0.0005) return;
    filas.push({
      ID: 'AJ-' + pad(nextSeq('ajuste'), 5), Fecha: now(), Codigo: x.Codigo, Producto: x.Nombre, Tipo: 'Auditoría',
      Antes: num(x.Stock), Delta: r3(calc - num(x.Stock)), Despues: calc, Motivo: 'Corrección por auditoría', Operador: _op
    });
    x.Stock = calc;
    _sync[x.Codigo] = strip([x])[0];
  });
  if (!filas.length) throw new Error('No hay diferencias para corregir.');
  writeTable('Productos', prods);
  appendObjs('Ajustes', filas);
  return { corregidos: filas.length };
}

/** Sube o baja el precio de venta en un % a un grupo de productos, con redondeo opcional. */
function ajustarPrecios(p) {
  const pct = num(p.porcentaje);
  if (!pct || pct < -90 || pct > 500) throw new Error('Indicá un porcentaje entre -90 y 500 (distinto de 0).');
  const red = [0, 1, 100, 500, 1000].indexOf(num(p.redondeo)) >= 0 ? num(p.redondeo) : 0;
  const prods = readAll('Productos');
  const ctx = { precios: [] };
  let n = 0;
  prods.forEach(function (x) {
    if (x.Activo === 'NO') return;
    if (p.categoria && !sameKey(x.Categoria, p.categoria)) return;
    if (p.proveedorId && x.ProveedorID !== p.proveedorId) return;
    let nuevo = round0(num(x.Precio) * (1 + pct / 100));
    if (red > 1) nuevo = Math.round(nuevo / red) * red;
    if (nuevo < 0) nuevo = 0;
    if (nuevo === round0(num(x.Precio))) return;
    logPrecio(ctx, x, x.Precio, nuevo, 'Ajuste masivo ' + pct + '%');
    x.Precio = nuevo;
    n++;
  });
  if (!n) throw new Error('Ningún producto cambiaría de precio con esos filtros.');
  writeTable('Productos', prods);
  appendObjs('CambiosPrecio', ctx.precios);
  _syncT.Productos = 1;
  // Los precios fijos por lista no se tocan: se avisa cuántos productos los tienen para revisarlos a mano.
  const cambiadosCod = {};
  ctx.precios.forEach(function (c) { cambiadosCod[c.Codigo] = 1; });
  const fijos = {};
  readAll('PreciosLista').forEach(function (r) { if (cambiadosCod[r.Codigo]) fijos[r.Codigo] = 1; });
  return { cambiados: n, conPrecioFijo: Object.keys(fijos).length };
}

// ---------------------------------------------------------------- configuración y respaldos

function guardarConfig(p) {
  Object.keys(p.valores || {}).forEach(function (k) {
    if (CONFIG_EDITABLE.indexOf(k) >= 0) setCfg(k, p.valores[k]);
  });
  return publicCfg();
}
function cambiarCodigo(p) {
  const cfg = cfgMap();
  if (hashCode(String(p.actual || '').trim(), cfg.Salt) !== cfg.CodigoHash) throw new Error('El código actual no coincide.');
  guardarCodigo(p.nuevo);
  return { ok: true };
}

function respaldar() {
  const ss = getSS();
  const nombre = 'Respaldos Control de Stock';
  const it = DriveApp.getFoldersByName(nombre);
  const carpeta = it.hasNext() ? it.next() : DriveApp.createFolder(nombre);
  DriveApp.getFileById(ss.getId()).makeCopy('Respaldo ' + ss.getName() + ' ' + now(), carpeta);
  const files = [];
  const fi = carpeta.getFiles();
  while (fi.hasNext()) files.push(fi.next());
  files.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  files.slice(30).forEach(function (f) { f.setTrashed(true); });
  setCfg('UltimoRespaldo', now());
  return { fecha: now(), carpeta: nombre };
}
function respaldoAutomatico() { respaldar(); }
function activarRespaldoDiario() {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (t.getHandlerFunction() === 'respaldoAutomatico') ScriptApp.deleteTrigger(t);
  });
  ScriptApp.newTrigger('respaldoAutomatico').timeBased().everyDays(1).atHour(2).create();
  return 'Respaldo diario activado (2 a 3 AM).';
}
function respaldoDiario(p) {
  if (p.activar) return { mensaje: activarRespaldoDiario() };
  return {
    activo: ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'respaldoAutomatico'; })
  };
}


// ---------------------------------------------------------------- fotos de productos e inteligencia artificial

const APP_VERSION = '2.1.0';
const IA_MAX_DIA = 30; // tope de fotos mejoradas por día: evita gastos inesperados si la clave es de pago
const IA_PROMPT = 'Edit this product photo: keep the product exactly as it is (shape, colors, text and details) and place it centered on a clean pure white background with a soft natural shadow, professional e-commerce catalog style. Do not add, remove or change anything on the product.';
const IA = {
  gemini: { nombre: 'Google Gemini', modelo: 'gemini-2.5-flash-image', imagen: true },
  openai: { nombre: 'OpenAI (ChatGPT)', modelo: 'gpt-image-1', imagen: true },
  anthropic: { nombre: 'Anthropic (Claude)', modelo: 'claude-sonnet-5-5', imagen: false }
};
const FOTOS_CARPETA = 'Control de Stock - Fotos';

function iaProps() { return PropertiesService.getScriptProperties(); }

/** Estado público de la IA: nunca incluye las claves, solo si están cargadas. */
function iaEstado() {
  const pr = iaProps();
  const activo = pr.getProperty('IA_ACTIVO') || '';
  const out = { version: APP_VERSION, activo: activo, prompt: pr.getProperty('IA_PROMPT') || IA_PROMPT, maxDia: IA_MAX_DIA, proveedores: [] };
  Object.keys(IA).forEach(function (k) {
    out.proveedores.push({
      id: k, nombre: IA[k].nombre, imagen: IA[k].imagen, modeloDefault: IA[k].modelo,
      modelo: pr.getProperty('IA_MODEL_' + k) || IA[k].modelo, clave: !!pr.getProperty('IA_KEY_' + k)
    });
  });
  out.listo = !!(activo && IA[activo] && IA[activo].imagen && pr.getProperty('IA_KEY_' + activo));
  return out;
}
function iaPublico() {
  if (!iaHabilitada()) return { listo: false, activo: '', version: APP_VERSION, habilitada: false };
  const e = iaEstado();
  return { listo: e.listo, activo: e.activo, version: e.version, habilitada: true };
}
function guardarIA(p) {
  const pr = iaProps();
  const activo = String(p.activo || '');
  if (activo && !IA[activo]) throw new Error('Proveedor desconocido');
  if (activo && !IA[activo].imagen) throw new Error(IA[activo].nombre + ' no genera ni edita imágenes: elegí Gemini u OpenAI para mejorar fotos.');
  const prov = p.proveedores || {};
  Object.keys(IA).forEach(function (k) {
    const d = prov[k] || {};
    if (d.borrar) { pr.deleteProperty('IA_KEY_' + k); return; }
    const clave = String(d.clave || '').trim();
    if (clave) {
      if (clave.length < 10 || clave.length > 300 || /\s/.test(clave)) throw new Error('La clave de ' + IA[k].nombre + ' no parece válida.');
      pr.setProperty('IA_KEY_' + k, clave);
    }
    const modelo = String(d.modelo || '').trim();
    if (modelo) {
      if (!/^[A-Za-z0-9._:\-]{3,80}$/.test(modelo)) throw new Error('Nombre de modelo inválido para ' + IA[k].nombre);
      pr.setProperty('IA_MODEL_' + k, modelo);
    } else pr.deleteProperty('IA_MODEL_' + k);
  });
  if (activo && !pr.getProperty('IA_KEY_' + activo)) throw new Error('Cargá la clave de ' + IA[activo].nombre + ' antes de activarlo.');
  if (activo) pr.setProperty('IA_ACTIVO', activo); else pr.deleteProperty('IA_ACTIVO');
  const prompt = String(p.prompt || '').trim();
  if (prompt.length > 1500) throw new Error('El texto de instrucciones es demasiado largo.');
  if (prompt && prompt !== IA_PROMPT) pr.setProperty('IA_PROMPT', prompt); else pr.deleteProperty('IA_PROMPT');
  return iaEstado();
}

function iaLimpiar(texto, clave) {
  let t = String(texto || '').slice(0, 300);
  if (clave) t = t.split(clave).join('***');
  return t.replace(/\s+/g, ' ');
}
function iaPedir(url, opts, clave) {
  opts.muteHttpExceptions = true;
  const res = UrlFetchApp.fetch(url, opts);
  const code = res.getResponseCode();
  if (code < 200 || code >= 300) {
    let msg = 'El servicio respondió ' + code;
    if (code === 401 || code === 403) msg += ' (la clave no es válida o no tiene permiso)';
    else if (code === 429) msg += ' (se acabó la cuota o hay demasiados pedidos; si usás un plan gratuito, probablemente no incluya imágenes)';
    throw new Error(msg + ': ' + iaLimpiar(res.getContentText(), clave));
  }
  return res.getContentText();
}
function probarIA(p) {
  const id = String(p.proveedor || '');
  if (!IA[id]) throw new Error('Proveedor desconocido');
  const clave = iaProps().getProperty('IA_KEY_' + id);
  if (!clave) throw new Error('Todavía no hay una clave guardada para ' + IA[id].nombre + '.');
  if (id === 'gemini') iaPedir('https://generativelanguage.googleapis.com/v1beta/models?pageSize=1', { method: 'get', headers: { 'x-goog-api-key': clave } }, clave);
  else if (id === 'openai') iaPedir('https://api.openai.com/v1/models', { method: 'get', headers: { Authorization: 'Bearer ' + clave } }, clave);
  else iaPedir('https://api.anthropic.com/v1/models?limit=1', { method: 'get', headers: { 'x-api-key': clave, 'anthropic-version': '2023-06-01' } }, clave);
  return { mensaje: 'Conexión correcta con ' + IA[id].nombre + '.' + (IA[id].imagen ? '' : ' (Este proveedor no genera imágenes: la clave queda guardada para usos futuros).') };
}

function parseImagen(dataUrl, maxChars) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+\/=]+)$/.exec(String(dataUrl || ''));
  if (!m) throw new Error('La imagen debe ser JPG, PNG o WebP.');
  if (m[2].length > (maxChars || 2500000)) throw new Error('La imagen es demasiado grande. Probá con una más chica.');
  return { mime: m[1], b64: m[2] };
}
function mejorarFoto(p) {
  const e = iaEstado();
  if (!e.listo) throw new Error('La mejora de fotos con IA no está activada. Configurala en Configuración → Fotos e inteligencia artificial.');
  const cache = CacheService.getScriptCache();
  const ckey = 'iacnt_' + now().slice(0, 10);
  const usados = num(cache.get(ckey));
  if (usados >= IA_MAX_DIA) throw new Error('Se alcanzó el tope de ' + IA_MAX_DIA + ' fotos mejoradas por hoy.');
  const img = parseImagen(p.imagen, 2500000);
  const pr = iaProps();
  const clave = pr.getProperty('IA_KEY_' + e.activo);
  const modelo = pr.getProperty('IA_MODEL_' + e.activo) || IA[e.activo].modelo;
  let out;
  if (e.activo === 'gemini') {
    const body = { contents: [{ parts: [{ text: e.prompt }, { inline_data: { mime_type: img.mime, data: img.b64 } }] }], generationConfig: { responseModalities: ['TEXT', 'IMAGE'] } };
    const txt = iaPedir('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(modelo) + ':generateContent',
      { method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': clave }, payload: JSON.stringify(body) }, clave);
    const j = JSON.parse(txt);
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const part = parts.find(function (x) { return (x.inlineData || x.inline_data); });
    const d = part && (part.inlineData || part.inline_data);
    if (!d || !d.data) throw new Error('El servicio no devolvió una imagen. Probá de nuevo o con otra foto.');
    out = { mime: d.mimeType || d.mime_type || 'image/png', b64: d.data };
  } else {
    const blob = Utilities.newBlob(Utilities.base64Decode(img.b64), img.mime, 'foto.' + (img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg'));
    const txt = iaPedir('https://api.openai.com/v1/images/edits',
      { method: 'post', headers: { Authorization: 'Bearer ' + clave }, payload: { model: modelo, prompt: e.prompt, image: blob, size: '1024x1024' } }, clave);
    const d = (JSON.parse(txt).data || [])[0];
    if (!d || !d.b64_json) throw new Error('El servicio no devolvió una imagen. Probá de nuevo o con otra foto.');
    out = { mime: 'image/png', b64: d.b64_json };
  }
  cache.put(ckey, String(usados + 1), 86400);
  return { imagen: 'data:' + out.mime + ';base64,' + out.b64, restantes: IA_MAX_DIA - usados - 1 };
}

function carpetaFotos() {
  const it = DriveApp.getFoldersByName(FOTOS_CARPETA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(FOTOS_CARPETA);
}
function subirFoto(p) {
  const ctx = stockCtx();
  const prod = ctx.byCode[String(p.codigo || '')];
  if (!prod) throw new Error('Producto inexistente');
  const img = parseImagen(p.imagen, 2500000);
  const ext = img.mime === 'image/png' ? 'png' : img.mime === 'image/webp' ? 'webp' : 'jpg';
  const blob = Utilities.newBlob(Utilities.base64Decode(img.b64), img.mime, prod.Codigo + '.' + ext);
  const file = carpetaFotos().createFile(blob);
  let compartida = true;
  try { file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (e) { compartida = false; }
  const antes = String(prod.Foto || '');
  prod.Foto = file.getId();
  ctx.dirty[prod.Codigo] = prod;
  flush(ctx);
  if (antes) { try { DriveApp.getFileById(antes).setTrashed(true); } catch (e) { /* ya no existe */ } }
  return { foto: prod.Foto, compartida: compartida };
}
function quitarFoto(p) {
  const ctx = stockCtx();
  const prod = ctx.byCode[String(p.codigo || '')];
  if (!prod) throw new Error('Producto inexistente');
  const antes = String(prod.Foto || '');
  prod.Foto = '';
  ctx.dirty[prod.Codigo] = prod;
  flush(ctx);
  if (antes) { try { DriveApp.getFileById(antes).setTrashed(true); } catch (e) { /* ya no existe */ } }
  return { foto: '' };
}

// ---------------------------------------------------------------- verificación de la instalación

function fnv1a_(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
function lineasNormalizadas_(text) {
  const lines = String(text).replace(/\r\n?/g, '\n').split('\n').map(function (l) { return l.replace(/\/\*.*?\*\//g, '').replace(/<\?.*?\?>/g, '').replace(/\s+$/, ''); });
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines;
}
/**
 * Compara cada archivo HTML pegado en Apps Script con la versión esperada (Manifest.gs) y dice cuál no coincide y en qué líneas.
 * Ejecutar desde el editor (elegir "verificarInstalacion" y Ejecutar; el resultado queda en el registro de ejecución)
 * o desde el menú "Control de Stock → Verificar instalación" de la hoja.
 */
function verificarInstalacion() {
  const informe = [];
  Object.keys(MANIFEST).forEach(function (name) {
    let txt;
    try { txt = HtmlService.createHtmlOutputFromFile(name).getContent(); }
    catch (e) { informe.push('FALTA el archivo "' + name + '". En Apps Script debe llamarse exactamente ' + name + ' (sin ".html" repetido).'); return; }
    const lines = lineasNormalizadas_(txt);
    const esp = MANIFEST[name];
    const hs = esp.h.split(',');
    const dif = [];
    for (let i = 0; i < Math.max(lines.length, esp.n); i++) {
      if (i >= lines.length || i >= esp.n || fnv1a_(lines[i]) !== hs[i]) dif.push(i + 1);
    }
    if (!dif.length) { informe.push('OK ' + name + ' (' + esp.n + ' líneas)'); return; }
    let msg = 'DIFERENTE ' + name + ': tiene ' + lines.length + ' líneas y debería tener ' + esp.n + '. ';
    msg += 'Primeras líneas distintas: ' + dif.slice(0, 8).join(', ') + (dif.length > 8 ? ' … (' + dif.length + ' en total)' : '') + '. ';
    msg += lines.length < esp.n ? 'Parece que el archivo quedó incompleto o es una versión anterior: volvé a pegarlo entero.' : 'Revisá esas líneas contra el original o volvé a pegar el archivo entero.';
    informe.push(msg);
  });
  const todoOk = informe.every(function (l) { return l.indexOf('OK ') === 0; });
  const texto = (todoOk ? 'Instalación correcta: todos los archivos coinciden con la versión ' + APP_VERSION + '.\n' : 'Hay archivos que no coinciden:\n') + informe.join('\n');
  Logger.log(texto);
  return texto;
}
function verificarInstalacionMenu() {
  const t = verificarInstalacion();
  try { SpreadsheetApp.getUi().alert(t); } catch (e) { /* sin interfaz */ }
}
