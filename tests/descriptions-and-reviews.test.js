const { test, describe, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers");

function seed() {
  return {
    books: [
      { book_id: "b1", title: "Dune", author: "Frank Herbert", total_pages: 400, status: "Active", description: "A desert planet." },
      { book_id: "b2", title: "Ulysses", author: "James Joyce", total_pages: 700, status: "Up Next", description: "**Long** but worth it" },
      { book_id: "b3", title: "Beloved", author: "Toni Morrison", total_pages: 320, status: "Up Next" }
    ],
    reviews: [
      { book_id: "b1", author_name: "Alex", rating: 5, review_text: "The ending was wild", name_color: "red" },
      { book_id: "b1", author_name: "Sam", rating: 3, review_text: "", name_color: "blue" }
    ],
    progress: [{ book_id: "b1", author_name: "Kyle", current_page: 100 }]
  };
}

// Simulates the Apps Script before it was updated to store the new columns.
const outdatedBackend = (app) => ({
  addBook: (b) => {
    const book = { book_id: "b-old", title: b.title, author: b.author, total_pages: b.total_pages, status: b.status };
    app().backend.db.books.push(book);
    return { book };
  },
  addReview: (b) => ({ review: { book_id: b.book_id, author_name: b.author_name, rating: b.rating, name_color: b.name_color } })
});

let app;
afterEach(() => app?.close());

const pollRow = (title) => app.$$("#up-next-list .book-item").find((li) => li.textContent.includes(title));
const finalThoughts = () => app.$("#final-thoughts-section");

describe("book descriptions", () => {
  test("show in the Up Next poll, rendered as markdown", async () => {
    app = await loadApp({ seed: seed() });
    const desc = pollRow("Ulysses").querySelector(".book-description");
    assert.equal(desc.querySelector("strong").textContent, "Long");
    assert.equal(pollRow("Beloved").querySelector(".book-description"), null);
  });

  test("show under the title on the book page, and are absent when empty", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    assert.equal(app.$("#active-book-description .desc-text").textContent.trim(), "A desert planet.");

    app.$("#btn-back-books").click();
    app.openBook("Beloved");
    assert.equal(app.$("#active-book-description .book-description"), null);
  });

  test("show in the Currently Reading list too", async () => {
    app = await loadApp({ seed: seed() });
    const row = app.$$("#active-book-list .book-item").find((li) => li.textContent.includes("Dune"));
    assert.equal(row.querySelector(".desc-text").textContent.trim(), "A desert planet.");
  });

  test("nominating a book with a description saves and shows it", async () => {
    app = await loadApp({ seed: seed() });
    app.$("#new-book-title").value = "Middlemarch";
    app.$("#new-book-author").value = "George Eliot";
    app.$("#new-book-pages").value = "880";
    app.$("#new-book-description").value = "  Village life, but *gripping*.  ";
    app.submit(app.$("#add-book-form"));
    await app.settle();

    assert.equal(app.callsTo("addBook")[0].description, "Village life, but *gripping*.");
    assert.equal(pollRow("Middlemarch").querySelector(".book-description em").textContent, "gripping");
    assert.equal(app.$("#new-book-description").value, "");
  });

  test("warns if the backend doesn't save the description", async () => {
    app = await loadApp({ seed: seed(), handlers: outdatedBackend(() => app) });
    app.$("#new-book-title").value = "Middlemarch";
    app.$("#new-book-author").value = "George Eliot";
    app.$("#new-book-pages").value = "880";
    app.$("#new-book-description").value = "Village life";
    app.submit(app.$("#add-book-form"));
    await app.settle();

    assert.match(app.$("#global-msg").textContent, /didn't save the description/);
  });
});

describe("collapsible descriptions", () => {
  const LONG = "A sweeping story about many things, told at great length. ".repeat(8).trim();

  function longSeed() {
    const s = seed();
    s.books[0].description = LONG; // Dune (Currently Reading)
    s.books[1].description = LONG; // Ulysses (Up Next)
    return s;
  }

  const descIn = (listId, title) =>
    app.$$(`#${listId} .book-item`).find((li) => li.textContent.includes(title)).querySelector(".book-description");

  for (const [listId, title] of [["active-book-list", "Dune"], ["up-next-list", "Ulysses"]]) {
    test(`in #${listId}: start collapsed; [show] expands and [hide] collapses`, async () => {
      app = await loadApp({ seed: longSeed() });
      const desc = descIn(listId, title);
      const toggle = desc.querySelector(".desc-toggle");
      assert.ok(desc.classList.contains("collapsed"));
      assert.equal(toggle.textContent, "...[show]");

      toggle.click();
      assert.ok(!desc.classList.contains("collapsed"));
      assert.equal(toggle.textContent, "[hide]");

      toggle.click();
      assert.ok(desc.classList.contains("collapsed"));
      assert.equal(toggle.textContent, "...[show]");
    });
  }

  test("the book page uses the same collapsible description", async () => {
    app = await loadApp({ seed: longSeed() });
    app.openBook("Dune");
    const desc = app.$("#active-book-description .book-description");
    assert.ok(desc.classList.contains("collapsed"));
    desc.querySelector(".desc-toggle").click();
    assert.ok(!desc.classList.contains("collapsed"));
  });

  test("an expanded description stays open when the list re-renders", async () => {
    app = await loadApp({ seed: longSeed() });
    descIn("up-next-list", "Ulysses").querySelector(".desc-toggle").click();

    pollRow("Ulysses").querySelector(".vote-btn").click(); // re-renders the book lists
    await app.settle();
    const desc = descIn("up-next-list", "Ulysses");
    assert.ok(!desc.classList.contains("collapsed"));
    assert.equal(desc.querySelector(".desc-toggle").textContent, "[hide]");
  });

  test("hides the [show] button when the text already fits in two lines", async () => {
    // jsdom has no layout, so fake it: long text is 90px tall, short is 30px,
    // and a collapsed box is capped at 45px (two lines).
    const setup = (w) => {
      w.ResizeObserver = class {
        constructor(cb) { this.cb = cb; }
        observe(el) { this.cb([{ target: el }]); }
        disconnect() {}
      };
      Object.defineProperty(w.HTMLElement.prototype, "scrollHeight", {
        get() { return this.textContent.length > 100 ? 90 : 30; }
      });
      Object.defineProperty(w.HTMLElement.prototype, "clientHeight", {
        get() { return this.closest(".collapsed") ? Math.min(this.scrollHeight, 45) : this.scrollHeight; }
      });
    };
    const s = seed();
    s.books[1].description = LONG; // Ulysses long, Dune stays short
    app = await loadApp({ seed: s, setup });

    assert.ok(descIn("active-book-list", "Dune").classList.contains("fits"));
    const long = descIn("up-next-list", "Ulysses");
    assert.ok(!long.classList.contains("fits"));

    // Expanding and collapsing again re-measures and keeps the button.
    long.querySelector(".desc-toggle").click();
    long.querySelector(".desc-toggle").click();
    assert.ok(!long.classList.contains("fits"));
  });
});

describe("review final thoughts", () => {
  test("are hidden while you're mid-book, with a hint", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");

    assert.ok(!finalThoughts().classList.contains("hidden"));
    assert.doesNotMatch(finalThoughts().textContent, /ending was wild/);
    assert.match(finalThoughts().textContent, /1 final thought from others hidden/);
    assert.match(finalThoughts().textContent, /Set "Show Comments Up To" to 400 \(the last page\)/);
  });

  test("stay hidden one page before the end", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$("#current-page-input").value = "399";
    app.submit(app.$("#page-filter-form"));
    await app.settle();
    assert.doesNotMatch(finalThoughts().textContent, /ending was wild/);
  });

  test("'Show anyway' reveals them, but only until you leave the book", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$(".btn-reveal-final").click();
    assert.match(finalThoughts().textContent, /ending was wild/);
    assert.doesNotMatch(finalThoughts().textContent, /hidden/);

    app.$("#btn-back-books").click();
    app.openBook("Dune");
    assert.doesNotMatch(finalThoughts().textContent, /ending was wild/);
  });

  test("unlock when you reach the last page", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$("#current-page-input").value = "400";
    app.submit(app.$("#page-filter-form"));
    await app.settle();

    assert.match(finalThoughts().textContent, /ending was wild/);
    assert.match(finalThoughts().textContent, /@Alex\s+\*\*\*\*\*/);
    assert.doesNotMatch(finalThoughts().textContent, /hidden/);
  });

  test("leaving your own review shows your text but doesn't unlock anyone else's", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$('.rating-btn[data-rating="4"]').click();
    app.$("#review-text").value = "Spice must flow";
    app.submit(app.$("#review-form"));
    await app.settle();

    const saved = app.backend.db.reviews.find((r) => r.author_name === "Kyle");
    assert.equal(saved.review_text, "Spice must flow");
    assert.match(finalThoughts().textContent, /Spice must flow/);
    assert.doesNotMatch(finalThoughts().textContent, /ending was wild/);
    assert.match(finalThoughts().textContent, /1 final thought from others hidden/);
    assert.match(app.$("#global-msg").textContent, /saved!/);
  });

  test("for an older book with no page count, only 'Show anyway' reveals them", async () => {
    const s = seed();
    s.books[2].total_pages = 0; // Beloved
    s.reviews.push({ book_id: "b3", author_name: "Alex", rating: 4, review_text: "Haunting ending" });
    app = await loadApp({ seed: s });
    app.openBook("Beloved");

    assert.doesNotMatch(finalThoughts().textContent, /Haunting ending/);
    assert.match(finalThoughts().textContent, /no page count/);
    app.$(".btn-reveal-final").click();
    assert.match(finalThoughts().textContent, /Haunting ending/);
  });

  test("reopening a book pre-fills your saved final thoughts", async () => {
    const s = seed();
    s.reviews.push({ book_id: "b1", author_name: "Kyle", rating: 4, review_text: "my take" });
    app = await loadApp({ seed: s });
    app.openBook("Dune");
    assert.equal(app.$("#review-text").value, "my take");

    app.$("#btn-back-books").click();
    app.openBook("Beloved");
    assert.equal(app.$("#review-text").value, "");
  });

  test("the section is hidden when no review has text", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Beloved");
    assert.ok(finalThoughts().classList.contains("hidden"));
  });

  test("warns if the backend doesn't save the text", async () => {
    app = await loadApp({ seed: seed(), handlers: outdatedBackend(() => app) });
    app.openBook("Dune");
    app.$('.rating-btn[data-rating="4"]').click();
    app.$("#review-text").value = "Spice must flow";
    app.submit(app.$("#review-form"));
    await app.settle();

    assert.match(app.$("#global-msg").textContent, /didn't save your final thoughts/);
  });
});
