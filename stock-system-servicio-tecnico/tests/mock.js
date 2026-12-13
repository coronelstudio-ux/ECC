'use strict';
/** Mock en memoria de SpreadsheetApp y servicios de Apps Script para probar Code.gs. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function makeSheet(name) {
  const grid = [];
  let maxRows = 1000; // igual que una hoja nueva de Google Sheets
  const sh = {
    name,
    getLastRow() { let n = 0; grid.forEach((r, i) => { if (r && r.some(v => v !== '' && v !== undefined)) n = i + 1; }); return n; },
    getMaxRows() { return maxRows; },
    insertRowsAfter(pos, n) { if (pos > maxRows) throw new Error('Posición fuera de rango'); maxRows += n; },
    setFrozenRows() {},
    appendRow(r) { grid[sh.getLastRow()] = r.slice(); },
    getRange(r, c, nr, nc) {
      nr = nr || 1; nc = nc || 1;
      if (r < 1 || c < 1 || r - 1 + nr > maxRows || c - 1 + nc > 26) throw new Error('The coordinates of the range are outside the dimensions of the sheet.');
      const rng = {
        getValues() { const out = []; for (let i = 0; i < nr; i++) { const row = []; for (let j = 0; j < nc; j++) { const v = (grid[r - 1 + i] || [])[c - 1 + j]; row.push(v === undefined ? '' : v); } out.push(row); } return out; },
        setValues(vals) { vals.forEach((row, i) => { grid[r - 1 + i] = grid[r - 1 + i] || []; row.forEach((v, j) => { grid[r - 1 + i][c - 1 + j] = v; }); }); return rng; },
        setValue(v) { grid[r - 1] = grid[r - 1] || []; grid[r - 1][c - 1] = v; return rng; },
        clearContent() { for (let i = 0; i < nr; i++) for (let j = 0; j < nc; j++) { if (grid[r - 1 + i]) grid[r - 1 + i][c - 1 + j] = ''; } return rng; },
        setFontWeight() { return rng; }, setBackground() { return rng; }, setNumberFormat() { return rng; }
      };
      return rng;
    }
  };
  return sh;
}

function makeContext(opts) {
  opts = opts || {};
  let creada = !opts.sinHoja;
  const sheets = { 'Hoja 1': makeSheet('Hoja 1') };
  const ss = {
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = makeSheet(n)),
    getSheets: () => Object.keys(sheets).map(k => sheets[k]),
    deleteSheet: s => { delete sheets[s.name]; },
    getId: () => 'x', getName: () => 'Control de Stock', getUrl: () => 'https://docs.google.com/spreadsheets/d/x'
  };
  const cacheStore = {};
  const propStore = {};
  const files = {};
  const driveMock = {
    Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' }, Permission: { VIEW: 'VIEW' },
    _files: files, _folders: [],
    getFoldersByName(n) { const f = driveMock._folders.filter(x => x.n === n); let i = 0; return { hasNext: () => i < f.length, next: () => f[i++] }; },
    createFolder(n) { const f = { n, createFile(blob) { const id = '1MockFotoDrive' + String(Object.keys(files).length).padStart(6, '0'); files[id] = { id, blob, trashed: false, sharing: null, getId: () => id, setSharing(a, p) { files[id].sharing = a + p; }, setTrashed(t) { files[id].trashed = t; } }; return files[id]; } }; driveMock._folders.push(f); return f; },
    getFileById(id) { if (!files[id]) throw new Error('No existe'); return files[id]; }
  };
  const ctx = {
    console,
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => (creada ? ss : null), create: () => { creada = true; return ss; } },
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in propStore ? propStore[k] : null), setProperty: (k, v) => { propStore[k] = String(v); }, deleteProperty: k => { delete propStore[k]; } }) },
    UrlFetchApp: { fetch: (url, opts) => { const r = ctx.__fetch ? ctx.__fetch(url, opts) : { code: 599, body: 'sin red' }; return { getResponseCode: () => r.code, getContentText: () => r.body }; } },
    DriveApp: driveMock,
    Logger: { log() {} },
    HtmlService: { createHtmlOutputFromFile: n => { const o = ctx.__html && ctx.__html[n]; if (o === null) throw new Error('No existe'); return { getContent: () => (o !== undefined ? o : fs.readFileSync(path.join(__dirname, '..', n + '.html'), 'utf8')) }; } },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: k => cacheStore[k] || null, put: (k, v) => { cacheStore[k] = v; }, remove: k => { delete cacheStore[k]; } }) },
    Utilities: {
      formatDate(d, tz, pat) {
        const p = n => String(n).padStart(2, '0');
        const s = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
        return pat === 'yyyy-MM-dd' ? s.slice(0, 10) : s;
      },
      getUuid: () => crypto.randomUUID(),
      base64Decode: b => Array.from(Buffer.from(b, 'base64')),
      newBlob: (bytes, mime, name) => ({ bytes, mime, name }),
      computeDigest: (alg, str) => Array.from(crypto.createHash('sha256').update(str).digest()).map(b => (b > 127 ? b - 256 : b)),
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' }
    }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Code.gs'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'Manifest.gs'), 'utf8').replace('const MANIFEST', 'var MANIFEST'), ctx);
  return ctx;
}


module.exports = { makeContext };
