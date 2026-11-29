// Runs Code.gs in Node with minimal stand-ins for the Apps Script services it uses
// (SpreadsheetApp, ContentService, LockService, PropertiesService, Utilities).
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
  return {
    rows,
    getDataRange: () => ({ getValues: () => rows.map((r) => pad(r)) }),
    appendRow: (values) => rows.push([...values]),
    deleteRow: (n) => rows.splice(n - 1, 1),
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
}

/**
 * @param {object} opts
 * @param {object} opts.sheets  { SheetName: [[header...], [row...], ...] }
 * @param {object} [opts.properties]  script properties, e.g. { ACCESS_KEY: "pw" }
 */
function loadBackend({ sheets, properties = {} }) {
  const sheetObjs = Object.fromEntries(Object.entries(sheets).map(([name, rows]) => [name, createSheet(rows)]));

  const context = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSheetByName: (n) => sheetObjs[n] || null }) },
    ContentService: {
      MimeType: { JSON: "json", TEXT: "text" },
      createTextOutput: (content) => ({ setMimeType: () => ({ content }) })
    },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => properties[k] ?? null }) },
    Utilities: { getUuid: () => crypto.randomUUID() }
  };
  vm.createContext(context);
  vm.runInContext(CODE, context);

  return {
    sheets: sheetObjs,
    post(payload) {
      const out = context.doPost({ postData: { contents: JSON.stringify(payload) } });
      return JSON.parse(out.content);
    }
  };
}

module.exports = { loadBackend };
