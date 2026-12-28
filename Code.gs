/**
 * @OnlyCurrentDoc
 */

// ============================================================
// The shared family password is NOT stored in this file, so it can live on GitHub.
// Set it in the Apps Script editor: Project Settings -> Script Properties -> ACCESS_KEY.
// ============================================================
function getAccessKey() {
  return PropertiesService.getScriptProperties().getProperty("ACCESS_KEY");
}

// Column order for each sheet. The code reads and writes by position, so keep the sheets in this order.
// Rows from before a column was added have it blank.
// The name_color columns in Comments, Reviews, Progress and Votes are no longer used: each person's
// color is stored once, in People. They stay so the columns after them don't move. New rows leave them
// blank, and only migratePeople reads them.
const BOOK_COLUMNS = ["book_id", "title", "author", "total_pages", "status", "description"];
const COMMENT_COLUMNS = ["comment_id", "book_id", "timestamp", "author_name", "page_number", "comment_text", "name_color", "parent_id"];
// Reviews, Progress and Votes have at most one row per person per book.
const REVIEW_COLUMNS = ["review_id", "book_id", "timestamp", "author_name", "rating", "name_color", "review_text"];
const PROGRESS_COLUMNS = ["progress_id", "book_id", "timestamp", "author_name", "current_page", "name_color"];
const VOTE_COLUMNS = ["vote_id", "book_id", "timestamp", "author_name", "name_color"];
// One row per comment, person and reaction type.
const REACTION_COLUMNS = ["reaction_id", "comment_id", "timestamp", "author_name", "reaction_type"];
// One row per person.
const PEOPLE_COLUMNS = ["author_name", "name_color"];

const SHEETS = [
  ["Books", BOOK_COLUMNS], ["Comments", COMMENT_COLUMNS], ["Reviews", REVIEW_COLUMNS],
  ["Progress", PROGRESS_COLUMNS], ["Votes", VOTE_COLUMNS], ["Reactions", REACTION_COLUMNS],
  ["People", PEOPLE_COLUMNS]
];

const ALLOWED_COLORS = ["yellow", "red", "blue", "green", "purple", "rainbow"];
const ALLOWED_STATUSES = ["Active", "Up Next", "Completed"];
const ALLOWED_REACTIONS = ["plus1", "bang", "lol"];

// Run this from the Apps Script editor (choose setupSheets, then Run) to create the Books,
// Comments, Reviews, Progress, Votes, Reactions and People tabs with their header rows. The rest of the code
// assumes they exist. Run it again after an update adds columns or tabs: it fills in any blank header
// cells and leaves everything else alone.
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  SHEETS.forEach(function (pair) {
    const sheet = ss.getSheetByName(pair[0]) || ss.insertSheet(pair[0]);
    const header = sheet.getLastRow() ? sheet.getDataRange().getValues()[0] : [];
    pair[1].forEach(function (name, i) {
      if (!String(header[i] === undefined ? "" : header[i]).trim()) sheet.getRange(1, i + 1).setValue(name);
    });
    sheet.setFrozenRows(1);
  });
}

function sanitizeColor(raw) {
  const c = String(raw || "").trim().toLowerCase();
  return ALLOWED_COLORS.indexOf(c) !== -1 ? c : "yellow";
}

// Like sanitizeColor, but for colors read from the sheet: anything unrecognized is blank.
function storedColor(raw) {
  const c = String(raw || "").trim().toLowerCase();
  return ALLOWED_COLORS.indexOf(c) !== -1 ? c : "";
}

// Tolerates hand-edited cells like "completed " or "up next"; anything unrecognized is Active.
function normalizeStatus(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  for (let i = 0; i < ALLOWED_STATUSES.length; i++) {
    if (ALLOWED_STATUSES[i].toLowerCase() === s) return ALLOWED_STATUSES[i];
  }
  return "Active";
}

function emptyReactions() {
  return { plus1: [], bang: [], lol: [] };
}

function newId() {
  return Utilities.getUuid().slice(0, 8);
}

function sameName(a, b) {
  return String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();
}

// --- Reading and writing rows ---

function cellText(value) {
  if (value instanceof Date) return value.toISOString();
  return value === null || value === undefined ? "" : String(value);
}

function rowToObject(row, columns) {
  const obj = {};
  columns.forEach(function (name, i) {
    obj[name] = cellText(row[i]);
  });
  return obj;
}

// Columns `obj` doesn't have (like the unused name_color ones) are left blank.
function objectToRow(obj, columns) {
  return columns.map(function (name) { return obj[name] === undefined ? "" : obj[name]; });
}

// Values are written the way typed ones are, like appendRow (not forced to plain text).
function writeRow(sheet, rowNumber, columns, obj) {
  sheet.getRange(rowNumber, 1, 1, columns.length).setValues([objectToRow(obj, columns)]);
}

function setCell(sheet, rowNumber, columns, name, value) {
  sheet.getRange(rowNumber, columns.indexOf(name) + 1).setValue(value);
}

// Every data row as an object, skipping rows with neither an ID nor `contentColumn`.
// `clean` turns the row's text into the values the site expects.
function readRows(sheet, columns, contentColumn, clean) {
  const rows = sheet.getDataRange().getValues();
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const obj = rowToObject(rows[i], columns);
    if (obj[columns[0]] || obj[contentColumn]) out.push(clean(obj));
  }
  return out;
}

// The first data row for which `matches(rowObject)` is true, as { rowNumber (1-based), row }, or null.
function findRow(sheet, columns, matches) {
  const rows = sheet.getDataRange().getValues();
  for (let i = 1; i < rows.length; i++) {
    const row = rowToObject(rows[i], columns);
    if (matches(row)) return { rowNumber: i + 1, row: row };
  }
  return null;
}

function findRowById(sheet, columns, id) {
  return findRow(sheet, columns, function (row) { return row[columns[0]] === String(id); });
}

function findPersonsRow(sheet, columns, book_id, author_name) {
  return findRow(sheet, columns, function (row) {
    return row.book_id === book_id && sameName(row.author_name, author_name);
  });
}

// Deletes the row `matches` finds, or adds `entry` if there isn't one. Returns the deleted row, or null.
function toggleRow(sheet, columns, matches, entry) {
  const found = findRow(sheet, columns, matches);
  if (found) {
    sheet.deleteRow(found.rowNumber);
    return found.row;
  }
  sheet.appendRow(objectToRow(entry, columns));
  return null;
}

// Saves `entry` over the person's row for the same book (keeping its ID), or as a new row.
// Fills in entry's ID and returns true if it replaced an existing row.
function saveOnePerPerson(sheet, columns, entry) {
  const idColumn = columns[0];
  const found = findPersonsRow(sheet, columns, entry.book_id, entry.author_name);
  entry[idColumn] = (found && found.row[idColumn]) || newId();
  if (found) {
    writeRow(sheet, found.rowNumber, columns, entry);
  } else {
    sheet.appendRow(objectToRow(entry, columns));
  }
  return Boolean(found);
}

function cleanBook(book) {
  book.total_pages = Number(book.total_pages) || 0;
  book.status = normalizeStatus(book.status);
  return book;
}

function cleanComment(comment) {
  comment.page_number = Number(comment.page_number) || 0;
  delete comment.name_color;
  comment.parent_id = comment.parent_id.trim();
  return comment;
}

// A deleted comment that still has replies stays as a placeholder with no name or text, so its
// thread still makes sense. Comments can't be posted or saved with empty text, so that marks it.
function isDeletedComment(comment) {
  return !String(comment.comment_text || "").trim();
}

function hasReplies(sheet, comment_id) {
  return readRows(sheet, COMMENT_COLUMNS, "comment_text", cleanComment).some(function (c) {
    return c.parent_id === comment_id;
  });
}

function cleanReaction(reaction) {
  reaction.comment_id = reaction.comment_id.trim();
  reaction.author_name = reaction.author_name.trim();
  reaction.reaction_type = reaction.reaction_type.trim();
  return reaction;
}

// The site gets each comment's reactions as { plus1: [names], bang: [names], lol: [names] }.
// This builds that for every comment from the Reactions sheet, listing each name once per type.
function reactionsByComment(ss) {
  const byComment = {};
  readRows(ss.getSheetByName("Reactions"), REACTION_COLUMNS, "comment_id", cleanReaction).forEach(function (r) {
    if (!r.author_name || ALLOWED_REACTIONS.indexOf(r.reaction_type) === -1) return;
    const reactions = byComment[r.comment_id] || (byComment[r.comment_id] = emptyReactions());
    const names = reactions[r.reaction_type];
    if (!names.some(function (name) { return sameName(name, r.author_name); })) names.push(r.author_name);
  });
  return byComment;
}

function commentReactions(ss, comment_id) {
  return reactionsByComment(ss)[comment_id] || emptyReactions();
}

function cleanReview(review) {
  const rating = Number(review.rating);
  review.rating = isNaN(rating) ? 0 : Math.max(0, Math.min(5, Math.round(rating)));
  delete review.name_color;
  return review;
}

function cleanProgress(entry) {
  const page = Number(entry.current_page);
  entry.current_page = isNaN(page) ? 0 : Math.max(0, Math.round(page));
  delete entry.name_color;
  return entry;
}

function cleanVote(vote) {
  delete vote.name_color;
  return vote;
}

function cleanPerson(person) {
  person.author_name = person.author_name.trim();
  person.name_color = storedColor(person.name_color);
  return person;
}

// --- Actions ---
// Each takes (spreadsheet, payload) and returns the response: { ok: true, ... } or { ok: false, error }.

const READ_ACTIONS = {
  fetchData: function (ss) {
    const reactions = reactionsByComment(ss);
    const comments = readRows(ss.getSheetByName("Comments"), COMMENT_COLUMNS, "comment_text", cleanComment);
    comments.forEach(function (c) {
      c.reactions = reactions[c.comment_id] || emptyReactions();
    });
    return {
      ok: true,
      books: readRows(ss.getSheetByName("Books"), BOOK_COLUMNS, "title", cleanBook),
      comments: comments,
      reviews: readRows(ss.getSheetByName("Reviews"), REVIEW_COLUMNS, "author_name", cleanReview),
      progress: readRows(ss.getSheetByName("Progress"), PROGRESS_COLUMNS, "author_name", cleanProgress),
      votes: readRows(ss.getSheetByName("Votes"), VOTE_COLUMNS, "author_name", cleanVote),
      people: readRows(ss.getSheetByName("People"), PEOPLE_COLUMNS, "author_name", cleanPerson)
    };
  },

  // Look up a book from a link (only fills in the site's form, saves nothing)
  importBook: function (ss, payload) {
    return importBookFromUrl(String(payload.url || "").trim());
  }
};

// These run while holding the script lock, so two people's changes can't overwrite each other.
const WRITE_ACTIONS = {
  addBook: function (ss, payload) {
    const book = {
      book_id: newId(),
      title: String(payload.title || "").trim(),
      author: String(payload.author || "").trim(),
      total_pages: Number(payload.total_pages) || 0,
      status: normalizeStatus(payload.status),
      description: String(payload.description || "").trim()
    };
    if (!book.title || !book.author) {
      return { ok: false, error: "Title and author are required." };
    }
    ss.getSheetByName("Books").appendRow(objectToRow(book, BOOK_COLUMNS));
    return { ok: true, book: book };
  },

  updateBookStatus: function (ss, payload) {
    const sheet = ss.getSheetByName("Books");
    const book_id = String(payload.book_id || "");
    const status = normalizeStatus(payload.status);
    const found = findRowById(sheet, BOOK_COLUMNS, book_id);
    if (!found) return { ok: false, error: "Book not found." };
    setCell(sheet, found.rowNumber, BOOK_COLUMNS, "status", status);
    return { ok: true, book_id: book_id, status: status };
  },

  toggleVote: function (ss, payload) {
    const book_id = String(payload.book_id || "");
    const author_name = String(payload.author_name || "").trim();
    if (!book_id || !author_name) {
      return { ok: false, error: "Missing book ID or author name." };
    }

    const vote = {
      vote_id: newId(),
      book_id: book_id,
      timestamp: new Date().toISOString(),
      author_name: author_name
    };
    const removed = toggleRow(ss.getSheetByName("Votes"), VOTE_COLUMNS, function (row) {
      return row.book_id === book_id && sameName(row.author_name, author_name);
    }, vote);
    if (removed) {
      return { ok: true, voted: false, vote_id: removed.vote_id, book_id: book_id, author_name: author_name };
    }
    return { ok: true, voted: true, vote: vote };
  },

  addComment: function (ss, payload) {
    const comment = {
      comment_id: newId(),
      book_id: String(payload.book_id || ""),
      timestamp: new Date().toISOString(),
      author_name: String(payload.author_name || "").trim(),
      page_number: Number(payload.page_number) || 1,
      comment_text: String(payload.comment_text || "").trim(),
      parent_id: String(payload.parent_id || "").trim()
    };
    if (!comment.book_id || !comment.author_name || !comment.comment_text) {
      return { ok: false, error: "Missing required comment fields." };
    }
    ss.getSheetByName("Comments").appendRow(objectToRow(comment, COMMENT_COLUMNS));
    comment.reactions = emptyReactions();
    return { ok: true, comment: comment };
  },

  toggleReaction: function (ss, payload) {
    const comment_id = String(payload.comment_id || "");
    const author_name = String(payload.author_name || "").trim();
    const reaction_type = String(payload.reaction_type || "");
    if (!comment_id || !author_name || ALLOWED_REACTIONS.indexOf(reaction_type) === -1) {
      return { ok: false, error: "Invalid reaction payload." };
    }
    const found = findRowById(ss.getSheetByName("Comments"), COMMENT_COLUMNS, comment_id);
    if (!found) return { ok: false, error: "Comment not found." };
    if (isDeletedComment(found.row)) return { ok: false, error: "That comment was deleted." };

    const reaction = {
      reaction_id: newId(),
      comment_id: comment_id,
      timestamp: new Date().toISOString(),
      author_name: author_name,
      reaction_type: reaction_type
    };
    toggleRow(ss.getSheetByName("Reactions"), REACTION_COLUMNS, function (row) {
      const r = cleanReaction(row);
      return r.comment_id === comment_id && r.reaction_type === reaction_type && sameName(r.author_name, author_name);
    }, reaction);
    return { ok: true, comment_id: comment_id, reactions: commentReactions(ss, comment_id) };
  },

  editComment: function (ss, payload) {
    const sheet = ss.getSheetByName("Comments");
    const comment_id = String(payload.comment_id || "");
    const author_name = String(payload.author_name || "").trim();
    const page_number = Number(payload.page_number);
    const comment_text = String(payload.comment_text || "").trim();
    if (!comment_id || !author_name || isNaN(page_number) || page_number < 1 || !comment_text) {
      return { ok: false, error: "Invalid edit data." };
    }

    const found = findRowById(sheet, COMMENT_COLUMNS, comment_id);
    if (!found) return { ok: false, error: "Comment not found." };
    if (!sameName(found.row.author_name, author_name)) {
      return { ok: false, error: "You can only edit your own comments." };
    }

    const comment = cleanComment(found.row);
    comment.page_number = Math.round(page_number);
    comment.comment_text = comment_text;
    setCell(sheet, found.rowNumber, COMMENT_COLUMNS, "page_number", comment.page_number);
    setCell(sheet, found.rowNumber, COMMENT_COLUMNS, "comment_text", comment.comment_text);
    comment.reactions = commentReactions(ss, comment_id);
    return { ok: true, comment: comment };
  },

  // A comment with replies becomes a placeholder (see isDeletedComment). One without is removed,
  // and so is a placeholder it was the last reply to. Either way its reactions are deleted.
  // Returns the IDs of the removed rows, and the placeholder if there is one.
  deleteComment: function (ss, payload) {
    const sheet = ss.getSheetByName("Comments");
    const comment_id = String(payload.comment_id || "");
    const author_name = String(payload.author_name || "").trim();
    if (!comment_id || !author_name) {
      return { ok: false, error: "Missing comment ID or author." };
    }

    const found = findRowById(sheet, COMMENT_COLUMNS, comment_id);
    if (!found) return { ok: false, error: "Comment not found." };
    if (!sameName(found.row.author_name, author_name)) {
      return { ok: false, error: "You can only delete your own comments." };
    }

    const reactionSheet = ss.getSheetByName("Reactions");
    const reactionRows = reactionSheet.getDataRange().getValues();
    for (let i = reactionRows.length - 1; i >= 1; i--) {
      if (cleanReaction(rowToObject(reactionRows[i], REACTION_COLUMNS)).comment_id === comment_id) {
        reactionSheet.deleteRow(i + 1);
      }
    }

    if (hasReplies(sheet, comment_id)) {
      setCell(sheet, found.rowNumber, COMMENT_COLUMNS, "author_name", "");
      setCell(sheet, found.rowNumber, COMMENT_COLUMNS, "comment_text", "");
      const placeholder = cleanComment(found.row);
      placeholder.author_name = "";
      placeholder.comment_text = "";
      placeholder.reactions = emptyReactions();
      return { ok: true, comment_id: comment_id, removed: [], placeholder: placeholder };
    }

    sheet.deleteRow(found.rowNumber);
    const removed = [comment_id];
    const parent_id = found.row.parent_id.trim();
    const parent = parent_id ? findRowById(sheet, COMMENT_COLUMNS, parent_id) : null;
    if (parent && isDeletedComment(parent.row) && !hasReplies(sheet, parent_id)) {
      sheet.deleteRow(parent.rowNumber);
      removed.push(parent_id);
    }
    return { ok: true, comment_id: comment_id, removed: removed, placeholder: null };
  },

  // Saving a second review for the same book replaces the first.
  addReview: function (ss, payload) {
    const sheet = ss.getSheetByName("Reviews");
    const book_id = String(payload.book_id || "");
    const author_name = String(payload.author_name || "").trim();
    const rating = Number(payload.rating);
    if (!book_id || !author_name || isNaN(rating) || rating < 0 || rating > 5) {
      return { ok: false, error: "Invalid review data (rating must be 0 to 5)." };
    }

    const review = {
      review_id: "",
      book_id: book_id,
      timestamp: new Date().toISOString(),
      author_name: author_name,
      rating: Math.round(rating),
      review_text: String(payload.review_text || "").trim()
    };
    const updated = saveOnePerPerson(sheet, REVIEW_COLUMNS, review);
    return { ok: true, updated: updated, review: review };
  },

  setProgress: function (ss, payload) {
    const sheet = ss.getSheetByName("Progress");
    const book_id = String(payload.book_id || "");
    const author_name = String(payload.author_name || "").trim();
    const page = Number(payload.current_page);
    if (!book_id || !author_name || isNaN(page) || page < 0) {
      return { ok: false, error: "Invalid progress data." };
    }

    const entry = {
      progress_id: "",
      book_id: book_id,
      timestamp: new Date().toISOString(),
      author_name: author_name,
      current_page: Math.round(page)
    };
    saveOnePerPerson(sheet, PROGRESS_COLUMNS, entry);
    return { ok: true, progress: entry };
  },

  // Your color shows on everything you've posted, so changing it changes them all.
  setNameColor: function (ss, payload) {
    const sheet = ss.getSheetByName("People");
    const author_name = String(payload.author_name || "").trim();
    if (!author_name) return { ok: false, error: "Missing author name." };

    const name_color = sanitizeColor(payload.name_color);
    const found = findRow(sheet, PEOPLE_COLUMNS, function (row) { return sameName(row.author_name, author_name); });
    if (found) {
      setCell(sheet, found.rowNumber, PEOPLE_COLUMNS, "name_color", name_color);
      return { ok: true, person: { author_name: found.row.author_name.trim(), name_color: name_color } };
    }
    const person = { author_name: author_name, name_color: name_color };
    sheet.appendRow(objectToRow(person, PEOPLE_COLUMNS));
    return { ok: true, person: person };
  }
};

// One-time move (2026-12): reactions used to be JSON in a "reactions" column at the end of Comments,
// like {"plus1":["Sam"],"bang":[],"lol":[]}. Run this from the Apps Script editor (like setupSheets)
// to copy them into the Reactions tab. It then empties the old cells, so running it again can't bring
// back a reaction removed since (it only adds what's missing). Delete the empty column by hand.
function migrateReactions() {
  setupSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const comments = ss.getSheetByName("Comments");
  const rows = comments.getDataRange().getValues();
  const column = rows[0].map(function (h) { return cellText(h).trim(); }).indexOf("reactions");
  if (column === -1) {
    Logger.log("Comments has no reactions column, so there's nothing to move.");
    return;
  }

  const sheet = ss.getSheetByName("Reactions");
  const existing = readRows(sheet, REACTION_COLUMNS, "comment_id", cleanReaction);
  const added = [];
  for (let i = 1; i < rows.length; i++) {
    const comment_id = cellText(rows[i][0]).trim();
    if (!comment_id) continue;
    const old = parseOldReactions(rows[i][column]);
    ALLOWED_REACTIONS.forEach(function (type) {
      old[type].forEach(function (name) {
        const author_name = name.trim();
        const known = existing.some(function (r) {
          return r.comment_id === comment_id && r.reaction_type === type && sameName(r.author_name, author_name);
        });
        if (!author_name || known) return;
        // When the reaction was added wasn't recorded, so the timestamp is blank.
        const reaction = { reaction_id: newId(), comment_id: comment_id, timestamp: "", author_name: author_name, reaction_type: type };
        existing.push(reaction);
        added.push(objectToRow(reaction, REACTION_COLUMNS));
      });
    });
  }
  if (added.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, added.length, REACTION_COLUMNS.length).setValues(added);
  }
  if (rows.length > 1) {
    comments.getRange(2, column + 1, rows.length - 1, 1).setValues(rows.slice(1).map(function () { return [""]; }));
  }
  Logger.log("Added " + added.length + " reactions to the Reactions tab and emptied the old reactions " +
    "column in Comments. Delete that column once the site shows the right reactions.");
}

// One-time move (2026-12): each person's name color used to be copied onto every comment, review,
// progress and vote row. Run this from the Apps Script editor (like setupSheets) to give everyone who
// has posted a row in the People tab, with the color of their newest row. It only adds people who
// aren't there yet, so it's safe to run again. The old name_color columns are left as they are.
function migratePeople() {
  setupSheets();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const newest = {}; // lowercased name -> { author_name, name_color, time }
  [["Comments", COMMENT_COLUMNS], ["Reviews", REVIEW_COLUMNS], ["Progress", PROGRESS_COLUMNS], ["Votes", VOTE_COLUMNS]].forEach(function (pair) {
    const rows = ss.getSheetByName(pair[0]).getDataRange().getValues();
    for (let i = 1; i < rows.length; i++) {
      const row = rowToObject(rows[i], pair[1]);
      const author_name = row.author_name.trim();
      const name_color = storedColor(row.name_color);
      if (!author_name || !name_color) continue;
      // Rows without a readable timestamp count as oldest. Among equal times, the lower row wins.
      const time = new Date(row.timestamp).getTime() || 0;
      const key = author_name.toLowerCase();
      if (!newest[key] || time >= newest[key].time) newest[key] = { author_name: author_name, name_color: name_color, time: time };
    }
  });

  const sheet = ss.getSheetByName("People");
  const existing = readRows(sheet, PEOPLE_COLUMNS, "author_name", cleanPerson);
  const added = Object.keys(newest)
    .filter(function (key) { return !existing.some(function (p) { return sameName(p.author_name, key); }); })
    .map(function (key) { return objectToRow(newest[key], PEOPLE_COLUMNS); });
  if (added.length) {
    sheet.getRange(sheet.getLastRow() + 1, 1, added.length, PEOPLE_COLUMNS.length).setValues(added);
  }
  Logger.log("Added " + added.length + " people to the People tab.");
}

function parseOldReactions(raw) {
  const reactions = emptyReactions();
  let parsed;
  try {
    parsed = JSON.parse(String(raw || "{}"));
  } catch (e) {
    return reactions;
  }
  ALLOWED_REACTIONS.forEach(function (type) {
    if (parsed && Array.isArray(parsed[type])) reactions[type] = parsed[type].map(String);
  });
  return reactions;
}

function doGet() {
  return ContentService
    .createTextOutput("Family Book Club API is active.")
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);

    // Fails closed if the ACCESS_KEY script property isn't set
    const accessKey = getAccessKey();
    if (!accessKey) {
      return jsonResponse({ ok: false, error: "Server setup: the ACCESS_KEY script property is not set." });
    }
    if (!payload || payload.key !== accessKey) {
      return jsonResponse({ ok: false, error: "Invalid access key." });
    }

    const action = payload.action;
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    if (Object.prototype.hasOwnProperty.call(READ_ACTIONS, action)) {
      return jsonResponse(READ_ACTIONS[action](ss, payload));
    }
    if (!Object.prototype.hasOwnProperty.call(WRITE_ACTIONS, action)) {
      return jsonResponse({ ok: false, error: "Unknown action." });
    }

    const lock = LockService.getScriptLock();
    lock.waitLock(10000);
    try {
      return jsonResponse(WRITE_ACTIONS[action](ss, payload));
    } finally {
      lock.releaseLock();
    }
  } catch (err) {
    return jsonResponse({ ok: false, error: err.message });
  }
}

function jsonResponse(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

// ============================================================
// Book import (fills in the "Add / Nominate a Book" form from a link; saves nothing)
// The browser can't read other sites, so the backend fetches what it needs:
// - Amazon pages are often behind a robot check, so they're never fetched. The link itself has
//   the book's ID: print editions use their ISBN-10, which Open Library looks up; Kindle IDs
//   (B0...) are looked up in Open Library's Amazon IDs.
// - Goodreads and most other book sites describe the book as schema.org "Book" JSON-LD. The
//   page's title, author and page count win (they're for the edition linked); Open Library fills
//   in anything missing (Goodreads has no description in its data) by ISBN.
// - Short links (a.co, amzn.to, ...) are followed to the full link first.
// - If all else fails, the title words in the link (Amazon and Goodreads include them) are
//   searched for. found_by is then "title", and the site asks the person to double-check.
// ============================================================

const OPEN_LIBRARY = "https://openlibrary.org";
const OPEN_LIBRARY_SEARCH_FIELDS = "key,title,author_name,number_of_pages_median";
const AMAZON_SHORT_HOSTS = /^(a\.co|amzn\.to|amzn\.eu|amzn\.asia|amzn\.com)$/i;
const BLOCKED_PAGE_TITLES = /^(just a moment|attention required|access denied|robot check|are you a robot|amazon\.com$|page not found|404\b|403\b)/i;

// Returns { ok, found_by, book: { title, author, total_pages, description } } or { ok: false, error }.
// found_by: "isbn", "amazon_id", "page" (the page's own book data), "page_title" (only the page's
// title was found) or "title" (a search by the title words in the link).
function importBookFromUrl(url) {
  if (!/^https?:\/\/\S+$/i.test(url)) {
    return { ok: false, error: "That doesn't look like a web link. It should start with http:// or https://." };
  }
  try {
    return lookUpBook(url);
  } catch (err) {
    if (isPermissionError(err)) {
      // "Specified permissions are not sufficient" means appsscript.json lists its permissions
      // (oauthScopes) without this one; otherwise it just hasn't been approved yet.
      const fix = /not sufficient/i.test(String(err.message))
        ? "Add https://www.googleapis.com/auth/script.external_request to oauthScopes in appsscript.json, then run authorizeExternalRequests"
        : "In the Apps Script editor, run authorizeExternalRequests once and approve the permission";
      return { ok: false, error: "The backend isn't allowed to make web requests yet. " + fix + " (see README)." };
    }
    throw err;
  }
}

// Run this once from the Apps Script editor (pick it in the function menu next to Debug, then press
// Run) to grant "Connect to an external service", which book import needs. When a script gains a
// new permission, redeploying doesn't always ask for it, and web requests fail until it's granted.
function authorizeExternalRequests() {
  const code = UrlFetchApp.fetch(OPEN_LIBRARY + "/search.json?q=test&limit=1", { muteHttpExceptions: true }).getResponseCode();
  console.log("Web requests work: Open Library answered with status " + code + ".");
}

// UrlFetchApp throws this (rather than returning an error status) when the permission is missing.
function isPermissionError(err) {
  return /permission|authoriz/i.test(String(err && err.message));
}

function lookUpBook(url) {
  let link = url;
  if (AMAZON_SHORT_HOSTS.test(urlHost(link))) {
    link = followRedirects(link);
    if (!link) {
      return { ok: false, error: "Couldn't open that Amazon link. Try copying the full link from the book's page." };
    }
  }

  let found = isAmazonHost(urlHost(link)) ? bookFromAmazonLink(link) : bookFromPage(link);
  if (found.book) fillFromOpenLibrary(found.book, found.found_by === "page");

  // Nothing yet (an ISBN Open Library doesn't know, a blocked page...): try the title words in the link.
  if (!found.book || !found.book.title) {
    const doc = searchByLinkWords(link);
    if (doc) {
      found = { book: bookFromSearchDoc(doc), found_by: "title" };
      fillFromOpenLibrary(found.book, false);
    }
  }

  if (!found.book || !found.book.title) {
    return { ok: false, error: found.error || "Couldn't find that book. You can type it in instead." };
  }
  const b = found.book;
  return {
    ok: true,
    found_by: found.found_by,
    book: { title: b.title, author: b.author, total_pages: b.total_pages, description: b.description }
  };
}

function emptyBook(fields) {
  return Object.assign({ title: "", author: "", total_pages: 0, description: "", isbn: "", work_key: "" }, fields);
}

// --- Amazon ---

function isAmazonHost(host) {
  return /(^|\.)amazon\.[a-z.]+$/i.test(host);
}

// The 10-character product ID in links like /dp/0593135202, /gp/product/B08FHBV4ZX or /gp/aw/d/...
function amazonId(link) {
  const m = link.match(/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN|o\/ASIN)\/([A-Z0-9]{10})(?:[/?#]|$)/i);
  return m ? m[1].toUpperCase() : "";
}

function bookFromAmazonLink(link) {
  const id = amazonId(link);
  if (/^\d{9}[\dX]$/.test(id)) {
    return { book: emptyBook({ isbn: id }), found_by: "isbn" }; // print books: the ID is the ISBN-10
  }
  if (id) {
    const doc = openLibrarySearch("q=" + encodeURIComponent("id_amazon:" + id));
    if (doc) return { book: bookFromSearchDoc(doc), found_by: "amazon_id" };
  }
  return { error: "Couldn't work out which book that Amazon link is for. Try the paperback or hardcover page, or type it in." };
}

// Follows a short link's redirects (without loading the final page) and returns the full link.
function followRedirects(url) {
  let current = url;
  for (let hop = 0; hop < 5; hop++) {
    let res;
    try {
      res = UrlFetchApp.fetch(current, { muteHttpExceptions: true, followRedirects: false });
    } catch (err) {
      if (isPermissionError(err)) throw err;
      return "";
    }
    const code = res.getResponseCode();
    if (code < 300 || code >= 400) return code < 300 ? current : "";
    const headers = res.getHeaders();
    const location = headers.Location || headers.location || "";
    if (!location) return "";
    current = absoluteUrl(location, current);
    if (isAmazonHost(urlHost(current))) return current;
  }
  return "";
}

// --- Other book sites (Goodreads etc.) ---

function bookFromPage(link) {
  let html = "";
  let error = "";
  try {
    const res = UrlFetchApp.fetch(link, { muteHttpExceptions: true, followRedirects: true });
    const code = res.getResponseCode();
    if (code >= 400) {
      error = "That website wouldn't share the page (error " + code + "). You can type the book in instead.";
    } else {
      html = res.getContentText();
    }
  } catch (err) {
    if (isPermissionError(err)) throw err;
    error = "Couldn't reach that website. Check the link, or type the book in instead.";
  }

  if (html && looksBlocked(html)) {
    html = "";
    error = "That website wouldn't share the page. You can type the book in instead.";
  }

  if (html) {
    const node = findJsonLdBook(html);
    if (node) {
      const book = bookFromJsonLd(node);
      if (book.title || book.isbn) return { book: book, found_by: "page" };
    }
    const isbn = cleanIsbn(metaContent(html, "books:isbn") || metaContent(html, "book:isbn") || isbnInLink(link));
    if (isbn) return { book: emptyBook({ isbn: isbn }), found_by: "isbn" };
    const title = metaContent(html, "og:title") || pageTitle(html);
    if (title) return { book: emptyBook({ title: title }), found_by: "page_title" };
    return { error: "Couldn't find a book on that page. You can type it in instead." };
  }

  const isbn = isbnInLink(link);
  if (isbn) return { book: emptyBook({ isbn: isbn }), found_by: "isbn" };
  return { error: error };
}

// Bot-check pages sometimes come back looking like a normal page.
function looksBlocked(html) {
  return BLOCKED_PAGE_TITLES.test(pageTitle(html)) || (html.length < 20000 && /captcha/i.test(html));
}

function findJsonLdBook(html) {
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    let data;
    try {
      // Some pages wrap the JSON in an HTML comment or //<![CDATA[ ... //]]>.
      data = JSON.parse(match[1]
        .replace(/^\s*(\/\/\s*)?(<!--|<!\[CDATA\[)/, "")
        .replace(/(\/\/\s*)?(-->|\]\]>)\s*$/, ""));
    } catch (err) {
      continue;
    }
    const book = findBookNode(data, 0);
    if (book) return book;
  }
  return null;
}

function nodeTypes(node) {
  const t = node["@type"];
  return (Array.isArray(t) ? t : [t]).map(function (x) { return String(x || ""); });
}

// Books can sit at the top level, in an array, in "@graph", or under mainEntity.
function findBookNode(data, depth) {
  if (!data || typeof data !== "object" || depth > 6) return null;
  if (Array.isArray(data)) {
    for (let i = 0; i < data.length; i++) {
      const found = findBookNode(data[i], depth + 1);
      if (found) return found;
    }
    return null;
  }
  const types = nodeTypes(data);
  if (types.indexOf("Book") !== -1 || types.indexOf("Audiobook") !== -1) return data;
  return findBookNode(data["@graph"], depth + 1) || findBookNode(data.mainEntity, depth + 1);
}

// Page counts and ISBNs are sometimes only on the editions listed in workExample.
function bookFromJsonLd(node) {
  const editions = asArray(node.workExample);
  function fromEditions(key) {
    for (let i = 0; i < editions.length; i++) {
      if (editions[i] && editions[i][key]) return editions[i][key];
    }
    return "";
  }
  return emptyBook({
    title: cleanText(node.name),
    author: asArray(node.author)
      .map(function (a) { return cleanText(a && typeof a === "object" ? a.name : a); })
      .filter(Boolean)
      .join(", "),
    total_pages: Number(node.numberOfPages || fromEditions("numberOfPages")) || 0,
    description: descriptionText(node.description),
    isbn: cleanIsbn(node.isbn || fromEditions("isbn"))
  });
}

// --- Open Library (free, no key needed) ---

// Fills in whatever the book is missing. Uses its ISBN if known; otherwise, if allowed, searches
// by title and author (only trusting a result with the same title).
function fillFromOpenLibrary(book, allowTitleSearch) {
  let extra = null;
  if (book.isbn) {
    extra = openLibraryByIsbn(book.isbn);
  } else if (allowTitleSearch && book.title && !(book.author && book.total_pages && book.description)) {
    const doc = openLibrarySearch("q=" + encodeURIComponent((book.title + " " + book.author).trim()));
    if (doc && comparableTitle(doc.title) === comparableTitle(book.title)) extra = bookFromSearchDoc(doc);
  }
  if (extra) {
    ["title", "author", "total_pages", "description", "work_key"].forEach(function (key) {
      if (!book[key] && extra[key]) book[key] = extra[key];
    });
  }
  if (!book.description && book.work_key) {
    book.description = openLibraryWorkDescription(book.work_key);
  }
}

function openLibraryByIsbn(isbn) {
  const edition = fetchJson(OPEN_LIBRARY + "/isbn/" + isbn + ".json");
  const doc = openLibrarySearch("isbn=" + isbn);
  if (!edition && !doc) return null;

  const book = doc ? bookFromSearchDoc(doc) : emptyBook({});
  if (edition) {
    book.title = cleanText(edition.title) || book.title;
    book.total_pages = Number(edition.number_of_pages) || book.total_pages; // this exact edition
    book.description = descriptionText(edition.description) || book.description;
    if (!book.work_key && edition.works && edition.works[0]) book.work_key = String(edition.works[0].key || "");
  }
  return book;
}

function openLibrarySearch(params) {
  const data = fetchJson(OPEN_LIBRARY + "/search.json?" + params + "&fields=" + OPEN_LIBRARY_SEARCH_FIELDS + "&limit=1");
  return data && data.docs && data.docs[0] ? data.docs[0] : null;
}

function bookFromSearchDoc(doc) {
  return emptyBook({
    title: cleanText(doc.title),
    author: asArray(doc.author_name).map(cleanText).filter(Boolean).join(", "),
    total_pages: Number(doc.number_of_pages_median) || 0,
    work_key: String(doc.key || "")
  });
}

function openLibraryWorkDescription(workKey) {
  if (!/^\/works\/OL\w+W$/.test(workKey)) return "";
  const work = fetchJson(OPEN_LIBRARY + workKey + ".json");
  return work ? descriptionText(work.description) : "";
}

function searchByLinkWords(link) {
  const words = titleWordsFromLink(link);
  return words ? openLibrarySearch("q=" + encodeURIComponent(words)) : null;
}

// Amazon and Goodreads links usually include the title:
// amazon.com/Project-Hail-Mary-Andy-Weir/dp/..., goodreads.com/book/show/54493401-project-hail-mary
function titleWordsFromLink(link) {
  const path = link.replace(/^https?:\/\/[^/]+/i, "").split(/[?#]/)[0];
  const m = path.match(/^\/([^/]+)\/(?:dp|gp\/product)\//i) || path.match(/\/book\/show\/\d+[-.]([^/]+)/i);
  if (!m) return "";
  let words = m[1];
  try {
    words = decodeURIComponent(words);
  } catch (err) {
    // keep the raw text
  }
  words = words
    .replace(/[-_.+]+/g, " ")
    .replace(/\b(ebook|kindle|edition|hardcover|paperback)\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /[a-z]/i.test(words) ? words : "";
}

function fetchJson(url) {
  try {
    const res = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true });
    if (res.getResponseCode() !== 200) return null;
    return JSON.parse(res.getContentText());
  } catch (err) {
    if (isPermissionError(err)) throw err;
    return null;
  }
}

// --- Small helpers ---

function urlHost(url) {
  const m = String(url).match(/^https?:\/\/([^/?#:]+)/i);
  return m ? m[1].toLowerCase() : "";
}

function cleanIsbn(value) {
  const isbn = String(asArray(value)[0] || "").replace(/[\s-]/g, "").toUpperCase();
  return /^(97[89]\d{10}|\d{9}[\dX])$/.test(isbn) ? isbn : "";
}

// A 13-digit ISBN in the link itself, e.g. bookshop.org/p/books/.../9780593135204
function isbnInLink(link) {
  const m = String(link).match(/(?:^|\D)(97[89]\d{10})(?:\D|$)/);
  return m ? m[1] : "";
}

function comparableTitle(title) {
  return cleanText(title).toLowerCase().split(":")[0].replace(/[^a-z0-9]+/g, "");
}

function asArray(value) {
  if (value === undefined || value === null || value === "") return [];
  return Array.isArray(value) ? value : [value];
}

function absoluteUrl(value, pageUrl) {
  const url = decodeEntities(String(value || "").trim());
  if (/^https?:\/\//i.test(url)) return url;
  if (/^\/\//.test(url)) return "https:" + url;
  const origin = String(pageUrl || "").match(/^https?:\/\/[^/]+/i);
  if (origin && /^\//.test(url)) return origin[0] + url;
  return "";
}

function metaContent(html, name) {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (let i = 0; i < tags.length; i++) {
    const key = tags[i].match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i);
    if (!key || key[1].toLowerCase() !== name) continue;
    const content = tags[i].match(/\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i);
    if (content) return cleanText(content[1] !== undefined ? content[1] : content[2]);
  }
  return "";
}

function pageTitle(html) {
  const m = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
  return m ? cleanText(m[1]) : "";
}

// Decodes entities (twice, since some sites double-encode), strips tags, and collapses whitespace.
function cleanText(value) {
  if (value === undefined || value === null) return "";
  return decodeEntities(decodeEntities(String(value)))
    .replace(/<[^>]*>/g, " ")
    .replace(/[\s ]+/g, " ")
    .trim();
}

// Like cleanText, but keeps paragraphs. Open Library descriptions can be a string or { value }.
function descriptionText(value) {
  const raw = value && typeof value === "object" ? value.value : value;
  if (!raw) return "";
  return decodeEntities(decodeEntities(String(raw)))
    .replace(/\r\n?/g, "\n")
    .replace(/<\s*br\b[^>]*>/gi, "\n")
    .replace(/<\s*\/\s*p\s*>/gi, "\n\n")
    .replace(/<[^>]*>/g, "")
    .split("\n")
    .map(function (line) { return line.replace(/[ \t ]+/g, " ").trim(); })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", hellip: "…"
};

function decodeEntities(text) {
  return String(text).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, function (whole, code) {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    const named = NAMED_ENTITIES[code.toLowerCase()];
    return named === undefined ? whole : named;
  });
}
