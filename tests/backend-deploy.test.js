const { test } = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
const { deploymentId, projectFile } = require("../scripts/backend");

const CLASP = path.join(__dirname, "..", "node_modules", ".bin", "clasp");

for (const env of ["test", "prod"]) {
  // By default clasp pushes every .js and .html file, which here would include app.js and index.html.
  test(`clasp pushes only the backend to ${env}`, () => {
    const out = execFileSync(CLASP, ["-P", projectFile(env), "status", "--json"], { encoding: "utf8" });
    const { filesToPush } = JSON.parse(out);
    assert.ok(filesToPush.includes("Code.gs"));
    assert.deepEqual(filesToPush.filter((f) => f !== "Code.gs" && f !== "appsscript.json"), []);
  });
}

test("deploy targets the deployments in app.js, and test and prod differ", () => {
  const ids = ["test", "prod"].map(deploymentId);
  ids.forEach((id) => assert.match(id, /^AKfycb[\w-]+$/));
  assert.notEqual(ids[0], ids[1]);
});
