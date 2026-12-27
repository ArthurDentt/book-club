// Pushes Code.gs to Apps Script and updates the web app, using clasp (see README).
//
//   npm run deploy:test                     push to the test copy and update its web app
//   npm run deploy:prod                     the same for the real one (commit Code.gs first)
//   npm run backend -- <command> <test|prod>   any other clasp command, e.g. "pull prod",
//                                              "status test" or "open-script prod"
//
// The deployment IDs come from TEST_API_URL and PROD_API_URL in app.js, so they live in one place.
// Redeploying an existing deployment keeps its URL.

const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const CLASP = path.join(ROOT, "node_modules", ".bin", "clasp");
const URL_CONSTANTS = { test: "TEST_API_URL", prod: "PROD_API_URL" };
const EXTERNAL_REQUEST_SCOPE = "https://www.googleapis.com/auth/script.external_request";

// The ID in https://script.google.com/macros/s/<ID>/exec
function deploymentId(env) {
  const app = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  const pattern = new RegExp(`const ${URL_CONSTANTS[env]} = "https://script\\.google\\.com/macros/s/([\\w-]+)/exec"`);
  const m = app.match(pattern);
  if (!m) throw new Error(`Couldn't find the deployment ID in ${URL_CONSTANTS[env]} in app.js.`);
  return m[1];
}

// clasp needs an absolute path: with a relative one it decides the project escapes its own folder.
function projectFile(env) {
  return path.join(ROOT, `.clasp.${env}.json`);
}

function checkScriptId(env) {
  const { scriptId } = JSON.parse(fs.readFileSync(projectFile(env), "utf8"));
  if (!scriptId || scriptId.startsWith("PASTE_")) {
    throw new Error(
      `Set scriptId in .clasp.${env}.json first. It's in the Apps Script editor under Project Settings → IDs.`
    );
  }
}

// The web app's access settings come from appsscript.json, so pushing a wrong one can cut the
// site off from the backend, or stop book import from reaching other websites.
function checkManifest() {
  const file = path.join(ROOT, "appsscript.json");
  if (!fs.existsSync(file)) {
    throw new Error("appsscript.json is missing. Fetch it once with `npm run backend -- pull prod` (see README).");
  }
  const manifest = JSON.parse(fs.readFileSync(file, "utf8"));
  const webapp = manifest.webapp || {};
  if (webapp.executeAs !== "USER_DEPLOYING" || webapp.access !== "ANYONE_ANONYMOUS") {
    throw new Error(
      'appsscript.json needs "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE_ANONYMOUS" }, ' +
        "or the site can't reach the backend."
    );
  }
  if (manifest.oauthScopes && !manifest.oauthScopes.includes(EXTERNAL_REQUEST_SCOPE)) {
    throw new Error(`appsscript.json lists oauthScopes without ${EXTERNAL_REQUEST_SCOPE}, which book import needs.`);
  }
}

function git(args) {
  return execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
}

// So what's live on the real backend is always in the git history.
function checkCommitted() {
  if (git(["status", "--porcelain", "--", "Code.gs", "appsscript.json"])) {
    throw new Error("Commit Code.gs and appsscript.json before deploying to prod.");
  }
}

function clasp(env, args) {
  execFileSync(CLASP, ["-P", projectFile(env), ...args], { cwd: ROOT, stdio: "inherit" });
}

function deploy(env) {
  checkScriptId(env);
  checkManifest();
  if (env === "prod") checkCommitted();
  clasp(env, ["push"]); // asks before overwriting a manifest that changed in the editor
  clasp(env, ["deploy", "--deploymentId", deploymentId(env), "--description", git(["describe", "--always", "--dirty"])]);
  console.log(`\nDeployed to ${env}. The web app URL in app.js is unchanged.`);
}

function main([command, env, ...rest]) {
  if (!command || !URL_CONSTANTS[env]) {
    console.error("Usage: node scripts/backend.js <deploy | clasp command> <test|prod>");
    process.exit(1);
  }
  try {
    if (command === "deploy") {
      deploy(env);
    } else {
      if (command !== "status" && command !== "show-file-status") checkScriptId(env);
      clasp(env, [command, ...rest]);
    }
  } catch (err) {
    // clasp has already printed its own error; ours (setup problems) haven't been shown yet.
    if (!err.status) console.error(err.message);
    process.exit(1);
  }
}

if (require.main === module) main(process.argv.slice(2));

module.exports = { deploymentId, projectFile };
