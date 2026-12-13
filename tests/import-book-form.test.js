const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers");

function seed() {
  return {
    books: [{ book_id: "b1", title: "Dune", author: "Frank Herbert", total_pages: 412, status: "Active" }]
  };
}

let app;
afterEach(() => app?.close());

const AMAZON = "https://www.amazon.com/dp/0593135202";
const field = (id) => app.$(`#${id}`).value;
const message = () => app.$("#global-msg").textContent;

async function importLink(url, handlers) {
  app = await loadApp({ seed: seed(), handlers });
  app.$("#import-book-url").value = url;
  app.$("#btn-import-book").click();
  await app.settle();
}

test("fills in the form from a link, but doesn't save anything", async () => {
  await importLink(AMAZON);

  assert.equal(app.callsTo("importBook")[0].url, AMAZON);
  assert.equal(field("new-book-title"), "Project Hail Mary");
  assert.equal(field("new-book-author"), "Andy Weir");
  assert.equal(field("new-book-pages"), "496");
  assert.equal(field("new-book-description"), "A lone astronaut.");
  assert.match(message(), /Got it! Check it over\. Then press \[ Nominate Book \]\./);
  assert.equal(app.callsTo("addBook").length, 0);
});

test("the filled-in form can then be saved as usual", async () => {
  await importLink(AMAZON);
  app.submit(app.$("#add-book-form"));
  await app.settle();

  const saved = app.callsTo("addBook")[0];
  assert.equal(saved.title, "Project Hail Mary");
  assert.equal(saved.total_pages, 496);
  assert.equal(field("import-book-url"), "", "the form (including the link) is cleared after saving");
});

test("pressing Enter in the link box fetches the book instead of submitting the form", async () => {
  app = await loadApp({ seed: seed() });
  app.$("#import-book-url").value = AMAZON;
  const enter = new app.window.KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
  app.$("#import-book-url").dispatchEvent(enter);
  await app.settle();

  assert.ok(enter.defaultPrevented);
  assert.equal(app.callsTo("importBook").length, 1);
  assert.equal(app.callsTo("addBook").length, 0);
});

test("asks you to double-check a match found by title, and to fill in anything missing", async () => {
  await importLink("https://www.goodreads.com/book/show/1-something", {
    importBook: () => ({ found_by: "title", book: { title: "Something", author: "", total_pages: 0, description: "" } })
  });

  assert.match(message(), /likely match by title/);
  assert.match(message(), /Please fill in the author and page count\./);
  assert.equal(field("new-book-pages"), "");
});

test("warns if the book is already on the list", async () => {
  await importLink(AMAZON, {
    importBook: () => ({ found_by: "isbn", book: { title: "Dune: Deluxe Edition", author: "Frank Herbert", total_pages: 600, description: "" } })
  });
  assert.match(message(), /"Dune" is already on the list/);
});

test("shows the backend's error and leaves the form alone", async () => {
  app = await loadApp({ seed: seed(), handlers: { importBook: () => ({ ok: false, error: "That website wouldn't share the page." }) } });
  app.$("#new-book-title").value = "Typed by hand";
  app.$("#import-book-url").value = "https://example.com/book";
  app.$("#btn-import-book").click();
  await app.settle();

  assert.match(message(), /wouldn't share the page/);
  assert.equal(field("new-book-title"), "Typed by hand");
});

test("asks for a link if the box is empty", async () => {
  await importLink("   ");
  assert.equal(app.callsTo("importBook").length, 0);
  assert.match(message(), /Paste a link/);
});

test("double-clicking only looks the book up once", async () => {
  app = await loadApp({ seed: seed() });
  app.$("#import-book-url").value = AMAZON;
  app.$("#btn-import-book").click();
  app.$("#btn-import-book").click();
  await app.settle();
  assert.equal(app.callsTo("importBook").length, 1);
});
