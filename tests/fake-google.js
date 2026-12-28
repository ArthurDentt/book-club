// Runs Code.gs in Node with minimal stand-ins for the Apps Script services it uses
// (SpreadsheetApp, ContentService, LockService, PropertiesService, Utilities, UrlFetchApp, Logger).
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const crypto = require("node:crypto");

const CODE = fs.readFileSync(path.join(__dirname, "..", "Code.gs"), "utf8");

// A sheet is a 2D array of rows; row 0 is the header. getValues() pads rows to the widest one,
// like the real getDataRange().
function createSheet(rows) {
  const width = () => Math.max(...rows.map((r) => r.length));
  const pad = (r) => [...r, ...Array(width() - r.length).fill("")];
  const ensure = (rowIdx, colIdx) => {
    while (rows.length <= rowIdx) rows.push([]);
    while (rows[rowIdx].length <= colIdx) rows[rowIdx].push("");
  };
  const sheet = {
    rows,
    frozenRows: 0,
    getDataRange: () => ({ getValues: () => rows.map((r) => pad(r)) }),
    getLastRow: () => rows.length,
    appendRow: (values) => rows.push([...values]),
    deleteRow: (n) => rows.splice(n - 1, 1),
    setFrozenRows: (n) => {
      sheet.frozenRows = n;
    },
    getRange: (row, col) => ({
      setValue: (v) => {
        ensure(row - 1, col - 1);
        rows[row - 1][col - 1] = v;
      },
      setValues: (grid) =>
        grid.forEach((r, i) =>
          r.forEach((v, j) => {
            ensure(row - 1 + i, col - 1 + j);
            rows[row - 1 + i][col - 1 + j] = v;
          })
        )
    })
  };
  return sheet;
}

/**
 * @param {object} opts
 * @param {object} opts.sheets  { SheetName: [[header...], [row...], ...] }
 * @param {object} [opts.properties]  script properties, e.g. { ACCESS_KEY: "pw" }
 * @param {object} [opts.pages]  what UrlFetchApp returns per URL: { url: { code, body, headers } },
 *   or { url: { throws: "message" } } to make it throw. A "*" entry matches any other URL.
 *   Unknown URLs throw, like a DNS failure. Redirects (3xx + Location) are followed unless the
 *   request sets followRedirects: false, like the real UrlFetchApp.
 */
function loadBackend({ sheets, properties = {}, pages = {} }) {
  const sheetObjs = Object.fromEntries(Object.entries(sheets).map(([name, rows]) => [name, createSheet(rows)]));
  const fetched = [];
  const logs = [];

  function fetchUrl(url, options = {}, hops = 0) {
    fetched.push(url);
    const page = pages[url] ?? pages["*"];
    if (!page) throw new Error(`DNS error: ${url}`);
    if (page.throws) throw new Error(page.throws);
    const code = page.code ?? 200;
    const location = page.headers?.Location;
    if (code >= 300 && code < 400 && location && options.followRedirects !== false && hops < 5) {
      return fetchUrl(location, options, hops + 1);
    }
    return {
      getResponseCode: () => code,
      getContentText: () => (typeof page.body === "object" ? JSON.stringify(page.body) : page.body ?? ""),
      getHeaders: () => page.headers ?? {}
    };
  }

  const context = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (n) => sheetObjs[n] || null,
        insertSheet: (n) => (sheetObjs[n] = createSheet([]))
      })
    },
    ContentService: {
      MimeType: { JSON: "json", TEXT: "text" },
      createTextOutput: (content) => ({ setMimeType: () => ({ content }) })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => properties[k] ?? null }) },
    Utilities: { getUuid: () => crypto.randomUUID() },
    UrlFetchApp: { fetch: (url, options) => fetchUrl(url, options) },
    Logger: { log: (message) => logs.push(String(message)) }
  };
  vm.createContext(context);
  vm.runInContext(CODE, context);

  return {
    sheets: sheetObjs,
    fetched, // every URL UrlFetchApp was asked for, in order
    logs, // every Logger.log message, in order
    // Top-level functions from Code.gs, e.g. setupSheets, for calling them directly.
    fn: context,
    post(payload) {
      const out = context.doPost({ postData: { contents: JSON.stringify(payload) } });
      return JSON.parse(out.content);
    }
  };
}

module.exports = { loadBackend };
