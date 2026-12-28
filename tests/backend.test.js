const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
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
    Comments: [["comment_id", "book_id", "timestamp", "author_name", "page_number", "comment_text", "name_color", "parent_id"]],
    Reviews: [
      ["review_id", "book_id", "timestamp", "author_name", "rating", "name_color"],
      ["r1", "b1", "2026-11-01T00:00:00.000Z", "Alex", 5, "red"]
    ],
    Progress: [["progress_id", "book_id", "timestamp", "author_name", "current_page", "name_color"]],
    Votes: [["vote_id", "book_id", "timestamp", "author_name", "name_color"]],
    Reactions: [["reaction_id", "comment_id", "timestamp", "author_name", "reaction_type"]],
    People: [["author_name", "name_color"]]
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
    assert.deepEqual(b.sheets.Reviews.rows[1].slice(4), [3, "", "Changed my mind"]);

    const { reviews } = b.post({ action: "fetchData", key: KEY });
    assert.equal(reviews[0].review_text, "Changed my mind");
  });

  test("rating-only reviews still work", () => {
    const res = backend().post({ action: "addReview", key: KEY, book_id: "b1", author_name: "Sam", rating: 2 });
    assert.equal(res.ok, true);
    assert.equal(res.review.review_text, "");
  });
});

// The tests below pin down every action's response and what it writes to the sheet, so the
// backend can be restructured without changing behavior.

function seeded() {
  const s = sheets();
  s.Comments.push(
    ["c1", "b1", "2026-11-02T00:00:00.000Z", "Alex", 10, "Top-level", "red", ""],
    ["c2", "b1", "2026-11-03T00:00:00.000Z", "Sam", 12, "A reply", "neon", " c1 "],
    ["", "", "", "", "", "", "", ""]
  );
  // Hand-edited oddities: a name twice in different case, an unknown type, a blank name.
  s.Reactions.push(
    ["x1", "c1", "2026-11-02T01:00:00.000Z", "Sam", "plus1"],
    ["x2", " c1 ", "", "sam ", "plus1"],
    ["x3", "c1", "", "Kim", "heart"],
    ["x4", "c1", "", "", "lol"],
    ["x5", "c2", "", "Alex", "bang"]
  );
  s.Progress.push(["p1", "b1", "2026-11-04T00:00:00.000Z", "Alex", 50.6, "blue"]);
  s.Votes.push(["v1", "b3", "2026-11-05T00:00:00.000Z", "Alex", "green"]);
  s.People.push([" Alex ", "red"], ["Sam", "neon"], ["", ""]);
  return loadBackend({ sheets: s, properties: { ACCESS_KEY: KEY } });
}

const post = (b, action, fields = {}) => b.post({ action, key: KEY, ...fields });
const ID = /^[0-9a-f]{8}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

describe("fetchData", () => {
  test("turns every sheet's rows into objects, skipping blank rows and the old name_color columns", () => {
    const res = post(seeded(), "fetchData");
    assert.deepEqual(res.books[0], { book_id: "b1", title: "Dune", author: "Frank Herbert", total_pages: 400, status: "Active", description: "" });
    assert.deepEqual(res.comments, [
      {
        comment_id: "c1", book_id: "b1", timestamp: "2026-11-02T00:00:00.000Z", author_name: "Alex", page_number: 10,
        comment_text: "Top-level", parent_id: "", reactions: { plus1: ["Sam"], bang: [], lol: [] }
      },
      {
        comment_id: "c2", book_id: "b1", timestamp: "2026-11-03T00:00:00.000Z", author_name: "Sam", page_number: 12,
        comment_text: "A reply", parent_id: "c1", reactions: { plus1: [], bang: ["Alex"], lol: [] }
      }
    ]);
    assert.deepEqual(res.reviews, [
      { review_id: "r1", book_id: "b1", timestamp: "2026-11-01T00:00:00.000Z", author_name: "Alex", rating: 5, review_text: "" }
    ]);
    assert.deepEqual(res.progress, [
      { progress_id: "p1", book_id: "b1", timestamp: "2026-11-04T00:00:00.000Z", author_name: "Alex", current_page: 51 }
    ]);
    assert.deepEqual(res.votes, [
      { vote_id: "v1", book_id: "b3", timestamp: "2026-11-05T00:00:00.000Z", author_name: "Alex" }
    ]);
    assert.deepEqual(res.people, [
      { author_name: "Alex", name_color: "red" },
      { author_name: "Sam", name_color: "" }
    ]);
  });

  test("clamps hand-edited ratings and pages", () => {
    const s = sheets();
    s.Reviews.push(["r2", "b1", "", "Sam", 9], ["r3", "b1", "", "Kim", "abc"]);
    s.Progress.push(["p1", "b1", "", "Sam", -4]);
    const res = loadBackend({ sheets: s, properties: { ACCESS_KEY: KEY } }).post({ action: "fetchData", key: KEY });
    assert.deepEqual(res.reviews.map((r) => r.rating), [5, 5, 0]);
    assert.equal(res.progress[0].current_page, 0);
  });
});

describe("books", () => {
  test("addBook writes a row and returns the book", () => {
    const b = seeded();
    const res = post(b, "addBook", { title: " Emma ", author: " Austen ", total_pages: "320", status: "up next" });
    assert.match(res.book.book_id, ID);
    assert.deepEqual(res, { ok: true, book: { book_id: res.book.book_id, title: "Emma", author: "Austen", total_pages: 320, status: "Up Next", description: "" } });
    assert.deepEqual(b.sheets.Books.rows.at(-1), [res.book.book_id, "Emma", "Austen", 320, "Up Next", ""]);
  });

  test("addBook needs a title and author", () => {
    assert.deepEqual(post(seeded(), "addBook", { title: "T" }), { ok: false, error: "Title and author are required." });
  });

  test("updateBookStatus returns the new status, or an error for an unknown book", () => {
    assert.deepEqual(post(seeded(), "updateBookStatus", { book_id: "b2", status: "Active" }), { ok: true, book_id: "b2", status: "Active" });
    assert.deepEqual(post(seeded(), "updateBookStatus", { book_id: "zz", status: "Active" }), { ok: false, error: "Book not found." });
  });
});

describe("votes", () => {
  test("toggleVote adds a vote, then removes it (names match in any case)", () => {
    const b = seeded();
    const added = post(b, "toggleVote", { book_id: "b3", author_name: " Sam ", name_color: "PURPLE" });
    assert.equal(added.voted, true);
    assert.match(added.vote.timestamp, ISO);
    assert.deepEqual(added.vote, { vote_id: added.vote.vote_id, book_id: "b3", timestamp: added.vote.timestamp, author_name: "Sam" });
    assert.deepEqual(b.sheets.Votes.rows.at(-1), [added.vote.vote_id, "b3", added.vote.timestamp, "Sam", ""]);

    const removed = post(b, "toggleVote", { book_id: "b3", author_name: "alex" });
    assert.deepEqual(removed, { ok: true, voted: false, vote_id: "v1", book_id: "b3", author_name: "alex" });
    assert.deepEqual(b.sheets.Votes.rows.map((r) => r[0]), ["vote_id", added.vote.vote_id]);
  });

  test("toggleVote needs a book and a name", () => {
    assert.deepEqual(post(seeded(), "toggleVote", { book_id: "b3" }), { ok: false, error: "Missing book ID or author name." });
  });
});

describe("comments", () => {
  test("addComment writes a row and returns the comment, with no reactions yet", () => {
    const b = seeded();
    const res = post(b, "addComment", { book_id: "b1", author_name: " Kim ", page_number: "33", comment_text: " Hi ", name_color: "nope", parent_id: " c1 " });
    const c = res.comment;
    assert.match(c.comment_id, ID);
    assert.match(c.timestamp, ISO);
    assert.deepEqual(c, {
      comment_id: c.comment_id, book_id: "b1", timestamp: c.timestamp, author_name: "Kim", page_number: 33,
      comment_text: "Hi", parent_id: "c1", reactions: { plus1: [], bang: [], lol: [] }
    });
    assert.deepEqual(b.sheets.Comments.rows.at(-1), [c.comment_id, "b1", c.timestamp, "Kim", 33, "Hi", "", "c1"]);
  });

  test("addComment defaults to page 1 and needs a book, author and text", () => {
    assert.equal(post(seeded(), "addComment", { book_id: "b1", author_name: "Kim", comment_text: "x" }).comment.page_number, 1);
    assert.deepEqual(post(seeded(), "addComment", { book_id: "b1", author_name: "Kim" }), { ok: false, error: "Missing required comment fields." });
  });

  test("toggleReaction adds a row to Reactions, then removes it (names match in any case)", () => {
    const b = seeded();
    const added = post(b, "toggleReaction", { comment_id: "c1", author_name: " Kim ", reaction_type: "lol" });
    assert.deepEqual(added, { ok: true, comment_id: "c1", reactions: { plus1: ["Sam"], bang: [], lol: ["Kim"] } });
    const row = b.sheets.Reactions.rows.at(-1);
    assert.match(row[0], ID);
    assert.match(row[2], ISO);
    assert.deepEqual(row.slice(1), ["c1", row[2], "Kim", "lol"]);

    assert.deepEqual(post(b, "toggleReaction", { comment_id: "c1", author_name: "kim", reaction_type: "lol" }).reactions, { plus1: ["Sam"], bang: [], lol: [] });
    assert.equal(b.sheets.Reactions.rows.length, 6);
  });

  test("toggleReaction only removes the row for that comment and reaction type", () => {
    const b = seeded();
    post(b, "toggleReaction", { comment_id: "c1", author_name: "Alex", reaction_type: "bang" });
    assert.deepEqual(post(b, "fetchData").comments.map((c) => c.reactions.bang), [["Alex"], ["Alex"]]);
    post(b, "toggleReaction", { comment_id: "c1", author_name: "Alex", reaction_type: "bang" });
    assert.deepEqual(post(b, "fetchData").comments.map((c) => c.reactions.bang), [[], ["Alex"]]);
  });

  test("toggleReaction errors", () => {
    assert.deepEqual(post(seeded(), "toggleReaction", { comment_id: "c1", author_name: "Kim", reaction_type: "heart" }), { ok: false, error: "Invalid reaction payload." });
    assert.deepEqual(post(seeded(), "toggleReaction", { comment_id: "zz", author_name: "Kim", reaction_type: "lol" }), { ok: false, error: "Comment not found." });
  });

  test("editComment changes the page and text of your own comment", () => {
    const b = seeded();
    const res = post(b, "editComment", { comment_id: "c2", author_name: "sam", page_number: 14.4, comment_text: " Edited " });
    assert.deepEqual(res, {
      ok: true,
      comment: {
        comment_id: "c2", book_id: "b1", timestamp: "2026-11-03T00:00:00.000Z", author_name: "Sam", page_number: 14,
        comment_text: "Edited", parent_id: "c1", reactions: { plus1: [], bang: ["Alex"], lol: [] }
      }
    });
    assert.deepEqual(b.sheets.Comments.rows[2].slice(4, 6), [14, "Edited"]);
  });

  test("editComment errors", () => {
    const edit = { comment_id: "c1", author_name: "Sam", page_number: 1, comment_text: "x" };
    assert.deepEqual(post(seeded(), "editComment", edit), { ok: false, error: "You can only edit your own comments." });
    assert.deepEqual(post(seeded(), "editComment", { ...edit, comment_id: "zz" }), { ok: false, error: "Comment not found." });
    assert.deepEqual(post(seeded(), "editComment", { ...edit, page_number: 0 }), { ok: false, error: "Invalid edit data." });
  });

  test("deleteComment keeps a comment with replies as a placeholder, without its name, text or reactions", () => {
    const b = seeded();
    assert.deepEqual(post(b, "deleteComment", { comment_id: "c1", author_name: "ALEX" }), {
      ok: true,
      comment_id: "c1",
      removed: [],
      placeholder: {
        comment_id: "c1", book_id: "b1", timestamp: "2026-11-02T00:00:00.000Z", author_name: "", page_number: 10,
        comment_text: "", parent_id: "", reactions: { plus1: [], bang: [], lol: [] }
      }
    });
    assert.deepEqual(b.sheets.Comments.rows[1], ["c1", "b1", "2026-11-02T00:00:00.000Z", "", 10, "", "red", ""]);
    assert.equal(b.sheets.Comments.rows[2][7], " c1 ", "the reply still points at it");
    assert.deepEqual(b.sheets.Reactions.rows.map((r) => r[0]), ["reaction_id", "x5"]);

    const { comments } = post(b, "fetchData");
    assert.deepEqual(comments.map((c) => [c.comment_id, c.author_name, c.comment_text]), [["c1", "", ""], ["c2", "Sam", "A reply"]]);
  });

  test("deleteComment removes a comment with no replies, and its reactions", () => {
    const b = seeded();
    assert.deepEqual(post(b, "deleteComment", { comment_id: "c2", author_name: "Sam" }), {
      ok: true, comment_id: "c2", removed: ["c2"], placeholder: null
    });
    assert.deepEqual(b.sheets.Comments.rows.map((r) => r[0]), ["comment_id", "c1", ""]);
    assert.deepEqual(b.sheets.Reactions.rows.map((r) => r[0]), ["reaction_id", "x1", "x2", "x3", "x4"]);
  });

  test("deleting the last reply to a placeholder removes the placeholder too", () => {
    const b = seeded();
    post(b, "deleteComment", { comment_id: "c1", author_name: "Alex" });
    assert.deepEqual(post(b, "deleteComment", { comment_id: "c2", author_name: "Sam" }), {
      ok: true, comment_id: "c2", removed: ["c2", "c1"], placeholder: null
    });
    assert.deepEqual(b.sheets.Comments.rows.map((r) => r[0]), ["comment_id", ""]);
  });

  test("a placeholder stays while it has other replies", () => {
    const b = seeded();
    const { comment } = post(b, "addComment", { book_id: "b1", author_name: "Kim", page_number: 12, comment_text: "Me too", parent_id: "c1" });
    post(b, "deleteComment", { comment_id: "c1", author_name: "Alex" });
    assert.deepEqual(post(b, "deleteComment", { comment_id: "c2", author_name: "Sam" }).removed, ["c2"]);
    assert.deepEqual(b.sheets.Comments.rows.map((r) => r[0]), ["comment_id", "c1", "", comment.comment_id]);
  });

  test("a placeholder can't be reacted to, edited or deleted", () => {
    const b = seeded();
    post(b, "deleteComment", { comment_id: "c1", author_name: "Alex" });
    assert.deepEqual(post(b, "toggleReaction", { comment_id: "c1", author_name: "Sam", reaction_type: "lol" }), { ok: false, error: "That comment was deleted." });
    assert.deepEqual(post(b, "editComment", { comment_id: "c1", author_name: "Alex", page_number: 1, comment_text: "back" }), { ok: false, error: "You can only edit your own comments." });
    assert.deepEqual(post(b, "deleteComment", { comment_id: "c1", author_name: "Alex" }), { ok: false, error: "You can only delete your own comments." });
  });

  test("deleteComment errors", () => {
    assert.deepEqual(post(seeded(), "deleteComment", { comment_id: "c1", author_name: "Sam" }), { ok: false, error: "You can only delete your own comments." });
    assert.deepEqual(post(seeded(), "deleteComment", { comment_id: "zz", author_name: "Sam" }), { ok: false, error: "Comment not found." });
    assert.deepEqual(post(seeded(), "deleteComment", { comment_id: "c1" }), { ok: false, error: "Missing comment ID or author." });
  });
});

describe("reviews and progress", () => {
  test("addReview validates the rating", () => {
    assert.deepEqual(post(seeded(), "addReview", { book_id: "b1", author_name: "Sam", rating: 6 }), { ok: false, error: "Invalid review data (rating must be 0 to 5)." });
  });

  test("addReview returns the whole saved review", () => {
    const b = seeded();
    const res = post(b, "addReview", { book_id: "b2", author_name: "Sam", rating: 3.6, name_color: "blue" });
    const r = res.review;
    assert.match(r.review_id, ID);
    assert.deepEqual(res, { ok: true, updated: false, review: { review_id: r.review_id, book_id: "b2", timestamp: r.timestamp, author_name: "Sam", rating: 4, review_text: "" } });
    assert.deepEqual(b.sheets.Reviews.rows.at(-1), [r.review_id, "b2", r.timestamp, "Sam", 4, "", ""]);
    assert.deepEqual(post(b, "addReview", { book_id: "b1", author_name: "alex", rating: 1 }).review.review_id, "r1");
  });

  test("setProgress adds a row, then updates the same row for the same person and book", () => {
    const b = seeded();
    const added = post(b, "setProgress", { book_id: "b2", author_name: "Sam", current_page: "20", name_color: "red" });
    const p = added.progress;
    assert.match(p.progress_id, ID);
    assert.match(p.timestamp, ISO);
    assert.deepEqual(added, { ok: true, progress: { progress_id: p.progress_id, book_id: "b2", timestamp: p.timestamp, author_name: "Sam", current_page: 20 } });
    assert.deepEqual(b.sheets.Progress.rows.at(-1), [p.progress_id, "b2", p.timestamp, "Sam", 20, ""]);

    const updated = post(b, "setProgress", { book_id: "b1", author_name: "ALEX", current_page: 99.5 });
    assert.deepEqual(updated, { ok: true, progress: { progress_id: "p1", book_id: "b1", timestamp: updated.progress.timestamp, author_name: "ALEX", current_page: 100 } });
    assert.deepEqual(b.sheets.Progress.rows[1], ["p1", "b1", updated.progress.timestamp, "ALEX", 100, ""]);
    assert.equal(b.sheets.Progress.rows.length, 3);
  });

  test("setProgress rejects a negative page", () => {
    assert.deepEqual(post(seeded(), "setProgress", { book_id: "b1", author_name: "Sam", current_page: -1 }), { ok: false, error: "Invalid progress data." });
  });
});

describe("people", () => {
  test("setNameColor adds a person, then changes their color (names match in any case)", () => {
    const b = seeded();
    assert.deepEqual(post(b, "setNameColor", { author_name: " Kim ", name_color: "GREEN" }), { ok: true, person: { author_name: "Kim", name_color: "green" } });
    assert.deepEqual(b.sheets.People.rows.at(-1), ["Kim", "green"]);

    assert.deepEqual(post(b, "setNameColor", { author_name: "alex", name_color: "purple" }), { ok: true, person: { author_name: "Alex", name_color: "purple" } });
    assert.deepEqual(b.sheets.People.rows[1], [" Alex ", "purple"]);
    assert.equal(b.sheets.People.rows.length, 5);
  });

  test("setNameColor turns an unknown color into yellow and needs a name", () => {
    assert.equal(post(seeded(), "setNameColor", { author_name: "Kim", name_color: "neon" }).person.name_color, "yellow");
    assert.deepEqual(post(seeded(), "setNameColor", { name_color: "red" }), { ok: false, error: "Missing author name." });
  });

  test("new rows don't copy a color, so the person's one color applies everywhere", () => {
    const b = seeded();
    post(b, "addComment", { book_id: "b1", author_name: "Alex", comment_text: "Hi", name_color: "blue" });
    post(b, "setNameColor", { author_name: "Alex", name_color: "green" });
    const res = post(b, "fetchData");
    assert.equal(res.comments.at(-1).name_color, undefined);
    assert.deepEqual(res.people[0], { author_name: "Alex", name_color: "green" });
  });
});

describe("migratePeople", () => {
  // Colors copied onto rows, the way the site saved them before the People tab.
  function oldSheets() {
    const s = sheets();
    delete s.People;
    s.Comments.push(
      ["c1", "b1", "2026-11-02T00:00:00.000Z", "Alex", 10, "Old", "red", ""],
      ["c2", "b1", "2026-11-09T00:00:00.000Z", "alex ", 12, "Newer", "blue", ""],
      ["c3", "b1", "", "Sam", 12, "No time", "green", ""],
      ["c4", "b1", "2026-11-09T00:00:00.000Z", "Kim", 12, "Bad color", "neon", ""]
    );
    s.Progress.push(["p1", "b1", "2026-11-05T00:00:00.000Z", "Sam", 50, "purple"]);
    s.Votes.push(["v1", "b3", "2026-11-01T00:00:00.000Z", "Alex", "green"]);
    return s;
  }

  test("gives everyone the color of their newest row", () => {
    const b = loadBackend({ sheets: oldSheets(), properties: { ACCESS_KEY: KEY } });
    b.fn.migratePeople();
    assert.deepEqual(b.sheets.People.rows, [
      ["author_name", "name_color"],
      ["alex", "blue"],
      ["Sam", "purple"]
    ]);
    assert.match(b.logs.at(-1), /^Added 2 people/);
    assert.equal(b.sheets.Comments.rows[1][6], "red");
  });

  test("leaves people who are already there alone, so it's safe to run again", () => {
    const s = oldSheets();
    s.People = [["author_name", "name_color"], ["ALEX", "yellow"]];
    const b = loadBackend({ sheets: s, properties: { ACCESS_KEY: KEY } });
    b.fn.migratePeople();
    b.fn.migratePeople();
    assert.deepEqual(b.sheets.People.rows.slice(1), [["ALEX", "yellow"], ["Sam", "purple"]]);
    assert.match(b.logs.at(-1), /^Added 0 people/);
  });
});

describe("setupSheets", () => {
  const HEADERS = {
    Books: ["book_id", "title", "author", "total_pages", "status", "description"],
    Comments: ["comment_id", "book_id", "timestamp", "author_name", "page_number", "comment_text", "name_color", "parent_id"],
    Reviews: ["review_id", "book_id", "timestamp", "author_name", "rating", "name_color", "review_text"],
    Progress: ["progress_id", "book_id", "timestamp", "author_name", "current_page", "name_color"],
    Votes: ["vote_id", "book_id", "timestamp", "author_name", "name_color"],
    Reactions: ["reaction_id", "comment_id", "timestamp", "author_name", "reaction_type"],
    People: ["author_name", "name_color"]
  };

  test("creates every tab with its header row, matching the README's columns", () => {
    const b = loadBackend({ sheets: {} });
    b.fn.setupSheets();
    for (const [name, header] of Object.entries(HEADERS)) {
      assert.deepEqual(b.sheets[name].rows, [header], name);
      assert.equal(b.sheets[name].frozenRows, 1, name);
    }
    const readme = fs.readFileSync(path.join(__dirname, "..", "README.md"), "utf8");
    for (const [name, header] of Object.entries(HEADERS)) {
      assert.ok(readme.includes(`| ${name.padEnd(9)} | ${header.map((c) => `\`${c}\``).join(", ")}`), name);
    }
  });

  test("running it again adds headers for new columns and tabs without touching anything else", () => {
    const s = sheets();
    delete s.Votes;
    s.Comments[0][5] = "Comment (my label)";
    s.Comments.push(["c1", "b1", "", "Alex", 3, "Hi"]);
    const b = loadBackend({ sheets: s });
    b.fn.setupSheets();
    assert.deepEqual(b.sheets.Books.rows[0], HEADERS.Books);
    assert.deepEqual(b.sheets.Books.rows[1], ["b1", "Dune", "Frank Herbert", 400, "Active"]);
    assert.deepEqual(b.sheets.Reviews.rows[0], HEADERS.Reviews);
    assert.deepEqual(b.sheets.Comments.rows[0], [...HEADERS.Comments.slice(0, 5), "Comment (my label)", ...HEADERS.Comments.slice(6)]);
    assert.deepEqual(b.sheets.Comments.rows[1], ["c1", "b1", "", "Alex", 3, "Hi"]);
    assert.deepEqual(b.sheets.Votes.rows, [HEADERS.Votes]);
  });
});

describe("migrateReactions", () => {
  // A sheet from before the Reactions tab: JSON in a ninth "reactions" column of Comments.
  function oldSheets() {
    const s = sheets();
    delete s.Reactions;
    s.Comments[0].push("reactions");
    s.Comments.push(
      ["c1", "b1", "", "Alex", 10, "Top-level", "red", "", '{"plus1":["Sam"," Kim "],"bang":[],"lol":["Alex"]}'],
      ["c2", "b1", "", "Sam", 12, "A reply", "", "c1", "not json"],
      ["c3", "b1", "", "Sam", 12, "No reactions", "", "", ""],
      ["c4", "b1", "", "Sam", 12, "Odd JSON", "", "", '{"plus1":"Sam","heart":["Kim"],"bang":[""]}']
    );
    return s;
  }

  test("copies the JSON into the Reactions tab, then empties the old cells", () => {
    const s = oldSheets();
    const oldComments = structuredClone(s.Comments);
    const b = loadBackend({ sheets: s, properties: { ACCESS_KEY: KEY } });
    b.fn.migrateReactions();

    assert.deepEqual(b.sheets.Reactions.rows.slice(1).map((r) => r.slice(1)), [
      ["c1", "", "Sam", "plus1"],
      ["c1", "", "Kim", "plus1"],
      ["c1", "", "Alex", "lol"]
    ]);
    b.sheets.Reactions.rows.slice(1).forEach((r) => assert.match(r[0], ID));
    assert.deepEqual(b.sheets.Comments.rows, oldComments.map((r, i) => (i === 0 ? r : [...r.slice(0, 8), ""])));
    assert.match(b.logs.at(-1), /^Added 3 reactions/);

    const res = b.post({ action: "fetchData", key: KEY });
    assert.deepEqual(res.comments[0].reactions, { plus1: ["Sam", "Kim"], bang: [], lol: ["Alex"] });
  });

  test("running it again doesn't bring back reactions removed since", () => {
    const b = loadBackend({ sheets: oldSheets(), properties: { ACCESS_KEY: KEY } });
    b.fn.migrateReactions();
    const toggle = (author_name, reaction_type) => b.post({ action: "toggleReaction", key: KEY, comment_id: "c1", author_name, reaction_type });
    toggle("Sam", "plus1");
    toggle("Sam", "bang");
    b.fn.migrateReactions();
    assert.match(b.logs.at(-1), /^Added 0 reactions/);
    assert.deepEqual(b.post({ action: "fetchData", key: KEY }).comments[0].reactions, { plus1: ["Kim"], bang: ["Sam"], lol: ["Alex"] });
  });

  test("picks up reactions the old site saved after a first run", () => {
    const b = loadBackend({ sheets: oldSheets(), properties: { ACCESS_KEY: KEY } });
    b.fn.migrateReactions();
    b.sheets.Comments.rows[3][8] = '{"plus1":["Sam"],"bang":[],"lol":[]}';
    b.fn.migrateReactions();
    assert.match(b.logs.at(-1), /^Added 1 reactions/);
    assert.deepEqual(b.post({ action: "fetchData", key: KEY }).comments[2].reactions.plus1, ["Sam"]);
  });

  test("does nothing on a sheet without the old column", () => {
    const b = seeded();
    b.fn.migrateReactions();
    assert.equal(b.sheets.Reactions.rows.length, 6);
    assert.match(b.logs.at(-1), /nothing to move/);
  });
});

describe("other requests", () => {
  test("an unknown action is an error", () => {
    assert.deepEqual(post(seeded(), "launchRocket"), { ok: false, error: "Unknown action." });
  });

  // Writing cells as plain text is deliberately put off for now, so formulas still go in as typed.
  test("text is written as is, so a comment starting with = is still a formula", () => {
    const b = seeded();
    post(b, "addComment", { book_id: "b1", author_name: "The Librarian", comment_text: "=1+1" });
    assert.equal(b.sheets.Comments.rows.at(-1)[5], "=1+1");
  });
});
