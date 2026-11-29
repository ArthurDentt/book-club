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

  test("show under the title on the book page, and are hidden when empty", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    assert.equal(app.$("#active-book-description").textContent.trim(), "A desert planet.");
    assert.ok(!app.$("#active-book-description").classList.contains("hidden"));

    app.$("#btn-back-books").click();
    app.openBook("Beloved");
    assert.ok(app.$("#active-book-description").classList.contains("hidden"));
  });

  test("nominating a book with a description saves and shows it", async () => {
    app = await loadApp({ seed: seed() });
    app.$("#new-book-title").value = "Middlemarch";
    app.$("#new-book-author").value = "George Eliot";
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
    app.$("#new-book-description").value = "Village life";
    app.submit(app.$("#add-book-form"));
    await app.settle();

    assert.match(app.$("#global-msg").textContent, /didn't save the description/);
  });
});

describe("review final thoughts", () => {
  test("are hidden while you're mid-book, with a hint", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");

    assert.ok(!finalThoughts().classList.contains("hidden"));
    assert.doesNotMatch(finalThoughts().textContent, /ending was wild/);
    assert.match(finalThoughts().textContent, /1 final thought hidden/);
    assert.match(finalThoughts().textContent, /Reach page 400/);
  });

  test("'Show anyway' reveals them, but only until you leave the book", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$(".btn-reveal-final").click();
    assert.match(finalThoughts().textContent, /ending was wild/);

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
  });

  test("leaving your own review saves your text and unlocks everyone's", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$('.rating-btn[data-rating="4"]').click();
    app.$("#review-text").value = "Spice must flow";
    app.submit(app.$("#review-form"));
    await app.settle();

    const saved = app.backend.db.reviews.find((r) => r.author_name === "Kyle");
    assert.equal(saved.review_text, "Spice must flow");
    assert.match(finalThoughts().textContent, /ending was wild/);
    assert.match(finalThoughts().textContent, /Spice must flow/);
    assert.match(app.$("#global-msg").textContent, /saved!/);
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
