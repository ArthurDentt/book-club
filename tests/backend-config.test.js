const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers");

// file:// previews (hostname "") are also treated as local, but jsdom can't test them:
// it blocks localStorage on file:// pages, which real browsers allow.
const LOCAL_URLS = ["http://localhost:8000/", "http://127.0.0.1:8000/"];

let apps = [];
afterEach(() => {
  apps.forEach((a) => a.close());
  apps = [];
});

async function open(url) {
  const app = await loadApp({ url });
  apps.push(app);
  return app;
}

test("the hosted site uses the real backend and shows no TEST DB badge", async () => {
  const hosted = await open("https://arthurdentt.github.io/book-club/");
  assert.ok(hosted.calls.length > 0);
  assert.match(hosted.calls[0].apiUrl, /^https:\/\/script\.google\.com\//);
  assert.ok(hosted.$("#env-badge").classList.contains("hidden"));
});

for (const url of LOCAL_URLS) {
  test(`a local preview at ${url} never talks to the real backend`, async () => {
    const prodUrl = (await open("https://arthurdentt.github.io/book-club/")).calls[0].apiUrl;
    const local = await open(url);

    assert.ok(!local.$("#env-badge").classList.contains("hidden"));
    assert.ok(local.calls.every((c) => c.apiUrl !== prodUrl), "local preview sent a request to PROD_API_URL");
    if (local.calls.length === 0) {
      // TEST_API_URL not filled in yet: the app should say so instead of silently failing.
      assert.match(local.$("#global-msg").textContent, /TEST_API_URL/);
    }
  });
}
