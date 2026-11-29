const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const { loadBackend } = require("./fake-google");

const KEY = "family-pw";

// Existing rows deliberately lack the newer columns (description, review_text),
// like a sheet created before those features existed.
function sheets() {
  return {
    Books: [
      ["book_id", "title", "author", "total_pages", "status"],
      ["b1", "Dune", "Frank Herbert", 400, "Active"],
      ["b2", "Emma", "Jane Austen", 300, "completed "],
      ["b3", "Ulysses", "James Joyce", 700, "up next"],
      ["b4", "Typo", "X", 1, "actve"]
    ],
    Comments: [["comment_id", "book_id", "timestamp", "author_name", "page_number", "comment_text", "name_color", "parent_id", "reactions"]],
    Reviews: [
      ["review_id", "book_id", "timestamp", "author_name", "rating", "name_color"],
      ["r1", "b1", "2026-11-01T00:00:00.000Z", "Alex", 5, "red"]
    ],
    Progress: [["progress_id", "book_id", "timestamp", "author_name", "current_page", "name_color"]],
    Votes: [["vote_id", "book_id", "timestamp", "author_name", "name_color"]]
  };
}

const backend = () => loadBackend({ sheets: sheets(), properties: { ACCESS_KEY: KEY } });

describe("access key", () => {
  test("rejects everything if the ACCESS_KEY script property is missing", () => {
    const b = loadBackend({ sheets: sheets() });
    const res = b.post({ action: "fetchData", key: "" });
    assert.equal(res.ok, false);
    assert.match(res.error, /ACCESS_KEY script property is not set/);
    assert.equal(b.post({ action: "fetchData", key: null }).ok, false);
  });

  test("rejects a wrong key", () => {
    const res = backend().post({ action: "fetchData", key: "nope" });
    assert.deepEqual(res, { ok: false, error: "Invalid access key." });
  });

  test("accepts the key from script properties", () => {
    assert.equal(backend().post({ action: "fetchData", key: KEY }).ok, true);
  });
});

describe("book status", () => {
  test("cleans up hand-edited statuses when reading", () => {
    const { books } = backend().post({ action: "fetchData", key: KEY });
    assert.deepEqual(
      books.map((b) => b.status),
      ["Active", "Completed", "Up Next", "Active"]
    );
  });

  test("accepts any capitalization when updating", () => {
    const b = backend();
    b.post({ action: "updateBookStatus", key: KEY, book_id: "b1", status: "completed" });
    assert.equal(b.sheets.Books.rows[1][4], "Completed");
  });
});

describe("book descriptions", () => {
  test("old rows without the column come back with an empty description", () => {
    const { books } = backend().post({ action: "fetchData", key: KEY });
    assert.equal(books[0].description, "");
  });

  test("addBook saves the description in column F and returns it", () => {
    const b = backend();
    const res = b.post({ action: "addBook", key: KEY, title: "Middlemarch", author: "George Eliot", status: "Up Next", description: "  Village life  " });

    assert.equal(res.book.description, "Village life");
    assert.equal(b.sheets.Books.rows.at(-1)[5], "Village life");
    const fetched = b.post({ action: "fetchData", key: KEY }).books.find((x) => x.title === "Middlemarch");
    assert.equal(fetched.description, "Village life");
  });

  test("addBook without a description still works", () => {
    const res = backend().post({ action: "addBook", key: KEY, title: "T", author: "A", status: "Active" });
    assert.equal(res.ok, true);
    assert.equal(res.book.description, "");
  });
});

describe("review final thoughts", () => {
  test("old rows without the column come back with empty review_text", () => {
    const { reviews } = backend().post({ action: "fetchData", key: KEY });
    assert.equal(reviews[0].review_text, "");
  });

  test("a new review saves review_text in column G and returns it", () => {
    const b = backend();
    const res = b.post({ action: "addReview", key: KEY, book_id: "b1", author_name: "Kyle", rating: 4, review_text: " Spice must flow " });

    assert.equal(res.updated, false);
    assert.equal(res.review.review_text, "Spice must flow");
    assert.equal(b.sheets.Reviews.rows.at(-1)[6], "Spice must flow");
  });

  test("updating a review overwrites the text on the same row", () => {
    const b = backend();
    const res = b.post({ action: "addReview", key: KEY, book_id: "b1", author_name: "alex", rating: 3, review_text: "Changed my mind" });

    assert.equal(res.updated, true);
    assert.equal(res.review.review_text, "Changed my mind");
    assert.equal(b.sheets.Reviews.rows.length, 2);
    assert.deepEqual(b.sheets.Reviews.rows[1].slice(4), [3, "yellow", "Changed my mind"]);

    const { reviews } = b.post({ action: "fetchData", key: KEY });
    assert.equal(reviews[0].review_text, "Changed my mind");
  });

  test("rating-only reviews still work", () => {
    const res = backend().post({ action: "addReview", key: KEY, book_id: "b1", author_name: "Sam", rating: 2 });
    assert.equal(res.ok, true);
    assert.equal(res.review.review_text, "");
  });
});
