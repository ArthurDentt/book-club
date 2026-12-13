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

const ALLOWED_COLORS = ["yellow", "red", "blue", "green", "purple", "rainbow"];
const ALLOWED_STATUSES = ["Active", "Up Next", "Completed"];
const ALLOWED_REACTIONS = ["plus1", "bang", "lol"];

function sanitizeColor(raw) {
  const c = String(raw || "").trim().toLowerCase();
  return ALLOWED_COLORS.indexOf(c) !== -1 ? c : "yellow";
}

// Tolerates hand-edited cells like "completed " or "up next"; anything unrecognized is Active.
function normalizeStatus(raw) {
  const s = String(raw || "").trim().toLowerCase().replace(/\s+/g, " ");
  for (let i = 0; i < ALLOWED_STATUSES.length; i++) {
    if (ALLOWED_STATUSES[i].toLowerCase() === s) return ALLOWED_STATUSES[i];
  }
  return "Active";
}

function parseReactions(raw) {
  const empty = { plus1: [], bang: [], lol: [] };
  if (!raw) return empty;
  try {
    const parsed = JSON.parse(String(raw));
    return {
      plus1: Array.isArray(parsed.plus1) ? parsed.plus1.map(String) : [],
      bang: Array.isArray(parsed.bang) ? parsed.bang.map(String) : [],
      lol: Array.isArray(parsed.lol) ? parsed.lol.map(String) : []
    };
  } catch (e) {
    return empty;
  }
}

function doGet() {
  return ContentService
    .createTextOutput("Family Book Club API is active.")
    .setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  try {
    const payload = JSON.parse(e.postData.contents);

    // 1. Validate Password (fails closed if the ACCESS_KEY script property isn't set)
    const accessKey = getAccessKey();
    if (!accessKey) {
      return jsonResponse({ ok: false, error: "Server setup: the ACCESS_KEY script property is not set." });
    }
    if (!payload || payload.key !== accessKey) {
      return jsonResponse({ ok: false, error: "Invalid access key." });
    }

    const action = payload.action;
    const ss = SpreadsheetApp.getActiveSpreadsheet();

    // 2. Read Books, Comments, Reviews, Progress & Votes
    if (action === "fetchData") {
      const booksSheet = ss.getSheetByName("Books");
      const commentsSheet = ss.getSheetByName("Comments");
      const reviewsSheet = ss.getSheetByName("Reviews");
      const progressSheet = ss.getSheetByName("Progress");
      const votesSheet = ss.getSheetByName("Votes");

      const booksRows = booksSheet.getDataRange().getValues();
      const books = [];
      for (let i = 1; i < booksRows.length; i++) {
        const row = booksRows[i];
        if (!row[0] && !row[1]) continue;
        books.push({
          book_id: String(row[0]),
          title: String(row[1]),
          author: String(row[2]),
          total_pages: Number(row[3]) || 0,
          status: normalizeStatus(row[4]),
          description: String(row[5] || "")
        });
      }

      const commentsRows = commentsSheet.getDataRange().getValues();
      const comments = [];
      for (let i = 1; i < commentsRows.length; i++) {
        const row = commentsRows[i];
        if (!row[0] && !row[5]) continue;
        const rowColor = String(row[6] || "").trim().toLowerCase();
        comments.push({
          comment_id: String(row[0]),
          book_id: String(row[1]),
          timestamp: row[2] instanceof Date ? row[2].toISOString() : String(row[2]),
          author_name: String(row[3]),
          page_number: Number(row[4]) || 0,
          comment_text: String(row[5]),
          name_color: ALLOWED_COLORS.indexOf(rowColor) !== -1 ? rowColor : "",
          parent_id: String(row[7] || "").trim(),
          reactions: parseReactions(row[8])
        });
      }

      const reviews = [];
      if (reviewsSheet) {
        const reviewsRows = reviewsSheet.getDataRange().getValues();
        for (let i = 1; i < reviewsRows.length; i++) {
          const row = reviewsRows[i];
          if (!row[0] && !row[3]) continue;
          const parsedRating = Number(row[4]);
          const rowColor = String(row[5] || "").trim().toLowerCase();
          reviews.push({
            review_id: String(row[0]),
            book_id: String(row[1]),
            timestamp: row[2] instanceof Date ? row[2].toISOString() : String(row[2]),
            author_name: String(row[3]),
            rating: isNaN(parsedRating) ? 0 : Math.max(0, Math.min(5, Math.round(parsedRating))),
            name_color: ALLOWED_COLORS.indexOf(rowColor) !== -1 ? rowColor : "",
            review_text: String(row[6] || "")
          });
        }
      }

      const progress = [];
      if (progressSheet) {
        const progressRows = progressSheet.getDataRange().getValues();
        for (let i = 1; i < progressRows.length; i++) {
          const row = progressRows[i];
          if (!row[0] && !row[3]) continue;
          const parsedPage = Number(row[4]);
          const rowColor = String(row[5] || "").trim().toLowerCase();
          progress.push({
            progress_id: String(row[0]),
            book_id: String(row[1]),
            timestamp: row[2] instanceof Date ? row[2].toISOString() : String(row[2]),
            author_name: String(row[3]),
            current_page: isNaN(parsedPage) ? 0 : Math.max(0, Math.round(parsedPage)),
            name_color: ALLOWED_COLORS.indexOf(rowColor) !== -1 ? rowColor : ""
          });
        }
      }

      const votes = [];
      if (votesSheet) {
        const votesRows = votesSheet.getDataRange().getValues();
        for (let i = 1; i < votesRows.length; i++) {
          const row = votesRows[i];
          if (!row[0] && !row[3]) continue;
          const rowColor = String(row[4] || "").trim().toLowerCase();
          votes.push({
            vote_id: String(row[0]),
            book_id: String(row[1]),
            timestamp: row[2] instanceof Date ? row[2].toISOString() : String(row[2]),
            author_name: String(row[3]),
            name_color: ALLOWED_COLORS.indexOf(rowColor) !== -1 ? rowColor : ""
          });
        }
      }

      return jsonResponse({ ok: true, books, comments, reviews, progress, votes });
    }

    // Look up a book from a link (read-only: only fills in the site's form, saves nothing)
    if (action === "importBook") {
      return jsonResponse(importBookFromUrl(String(payload.url || "").trim()));
    }

    // 3. Write Actions
    const lock = LockService.getScriptLock();
    lock.waitLock(10000);

    try {
      if (action === "addBook") {
        const booksSheet = ss.getSheetByName("Books");
        const book = {
          book_id: Utilities.getUuid().slice(0, 8),
          title: String(payload.title || "").trim(),
          author: String(payload.author || "").trim(),
          total_pages: Number(payload.total_pages) || 0,
          status: normalizeStatus(payload.status),
          description: String(payload.description || "").trim()
        };

        if (!book.title || !book.author) {
          return jsonResponse({ ok: false, error: "Title and author are required." });
        }

        booksSheet.appendRow([
          book.book_id,
          book.title,
          book.author,
          book.total_pages,
          book.status,
          book.description
        ]);

        return jsonResponse({ ok: true, book });
      }

      if (action === "updateBookStatus") {
        const booksSheet = ss.getSheetByName("Books");
        const book_id = String(payload.book_id || "");
        const status = normalizeStatus(payload.status);

        const rows = booksSheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0]) === book_id) {
            booksSheet.getRange(i + 1, 5).setValue(status);
            return jsonResponse({ ok: true, book_id, status });
          }
        }
        return jsonResponse({ ok: false, error: "Book not found." });
      }

      if (action === "toggleVote") {
        const votesSheet = ss.getSheetByName("Votes");
        if (!votesSheet) {
          return jsonResponse({ ok: false, error: "Votes sheet not found. Please add a 'Votes' tab." });
        }

        const book_id = String(payload.book_id || "");
        const author_name = String(payload.author_name || "").trim();
        const name_color = sanitizeColor(payload.name_color);

        if (!book_id || !author_name) {
          return jsonResponse({ ok: false, error: "Missing book ID or author name." });
        }

        const rows = votesSheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          const rowBookId = String(rows[i][1]);
          const rowAuthor = String(rows[i][3]).trim().toLowerCase();
          if (rowBookId === book_id && rowAuthor === author_name.toLowerCase()) {
            const removedId = String(rows[i][0]);
            votesSheet.deleteRow(i + 1);
            return jsonResponse({ ok: true, voted: false, vote_id: removedId, book_id, author_name });
          }
        }

        const vote = {
          vote_id: Utilities.getUuid().slice(0, 8),
          book_id,
          timestamp: new Date().toISOString(),
          author_name,
          name_color
        };

        votesSheet.appendRow([
          vote.vote_id,
          vote.book_id,
          vote.timestamp,
          vote.author_name,
          vote.name_color
        ]);

        return jsonResponse({ ok: true, voted: true, vote });
      }

      if (action === "addComment") {
        const commentsSheet = ss.getSheetByName("Comments");
        const emptyReactions = { plus1: [], bang: [], lol: [] };
        const comment = {
          comment_id: Utilities.getUuid().slice(0, 8),
          book_id: String(payload.book_id || ""),
          timestamp: new Date().toISOString(),
          author_name: String(payload.author_name || "").trim(),
          page_number: Number(payload.page_number) || 1,
          comment_text: String(payload.comment_text || "").trim(),
          name_color: sanitizeColor(payload.name_color),
          parent_id: String(payload.parent_id || "").trim(),
          reactions: emptyReactions
        };

        if (!comment.book_id || !comment.author_name || !comment.comment_text) {
          return jsonResponse({ ok: false, error: "Missing required comment fields." });
        }

        commentsSheet.appendRow([
          comment.comment_id,
          comment.book_id,
          comment.timestamp,
          comment.author_name,
          comment.page_number,
          comment.comment_text,
          comment.name_color,
          comment.parent_id,
          JSON.stringify(emptyReactions)
        ]);

        return jsonResponse({ ok: true, comment });
      }

      if (action === "toggleReaction") {
        const commentsSheet = ss.getSheetByName("Comments");
        const comment_id = String(payload.comment_id || "");
        const author_name = String(payload.author_name || "").trim();
        const reaction_type = String(payload.reaction_type || "");

        if (!comment_id || !author_name || ALLOWED_REACTIONS.indexOf(reaction_type) === -1) {
          return jsonResponse({ ok: false, error: "Invalid reaction payload." });
        }

        const rows = commentsSheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0]) === comment_id) {
            const reactions = parseReactions(rows[i][8]);
            const list = reactions[reaction_type] || [];
            const lowerAuthor = author_name.toLowerCase();
            let exists = false;
            const nextList = [];
            for (let j = 0; j < list.length; j++) {
              if (String(list[j]).trim().toLowerCase() === lowerAuthor) {
                exists = true;
              } else {
                nextList.push(list[j]);
              }
            }
            if (!exists) {
              nextList.push(author_name);
            }
            reactions[reaction_type] = nextList;

            commentsSheet.getRange(i + 1, 9).setValue(JSON.stringify(reactions));
            return jsonResponse({ ok: true, comment_id, reactions });
          }
        }
        return jsonResponse({ ok: false, error: "Comment not found." });
      }

      if (action === "editComment") {
        const commentsSheet = ss.getSheetByName("Comments");
        const comment_id = String(payload.comment_id || "");
        const author_name = String(payload.author_name || "").trim();
        const page_number = Number(payload.page_number);
        const comment_text = String(payload.comment_text || "").trim();

        if (!comment_id || !author_name || isNaN(page_number) || page_number < 1 || !comment_text) {
          return jsonResponse({ ok: false, error: "Invalid edit data." });
        }

        const rows = commentsSheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0]) === comment_id) {
            const rowAuthor = String(rows[i][3]).trim().toLowerCase();
            if (rowAuthor !== author_name.toLowerCase()) {
              return jsonResponse({ ok: false, error: "You can only edit your own comments." });
            }

            const sheetRow = i + 1;
            commentsSheet.getRange(sheetRow, 5).setValue(Math.round(page_number));
            commentsSheet.getRange(sheetRow, 6).setValue(comment_text);

            const rowColor = String(rows[i][6] || "").trim().toLowerCase();
            return jsonResponse({
              ok: true,
              comment: {
                comment_id,
                book_id: String(rows[i][1]),
                timestamp: rows[i][2] instanceof Date ? rows[i][2].toISOString() : String(rows[i][2]),
                author_name: String(rows[i][3]),
                page_number: Math.round(page_number),
                comment_text,
                name_color: ALLOWED_COLORS.indexOf(rowColor) !== -1 ? rowColor : "",
                parent_id: String(rows[i][7] || "").trim(),
                reactions: parseReactions(rows[i][8])
              }
            });
          }
        }
        return jsonResponse({ ok: false, error: "Comment not found." });
      }

      if (action === "deleteComment") {
        const commentsSheet = ss.getSheetByName("Comments");
        const comment_id = String(payload.comment_id || "");
        const author_name = String(payload.author_name || "").trim();

        if (!comment_id || !author_name) {
          return jsonResponse({ ok: false, error: "Missing comment ID or author." });
        }

        const rows = commentsSheet.getDataRange().getValues();
        let targetRow = -1;
        for (let i = 1; i < rows.length; i++) {
          if (String(rows[i][0]) === comment_id) {
            const rowAuthor = String(rows[i][3]).trim().toLowerCase();
            if (rowAuthor !== author_name.toLowerCase()) {
              return jsonResponse({ ok: false, error: "You can only delete your own comments." });
            }
            targetRow = i + 1;
            break;
          }
        }

        if (targetRow === -1) {
          return jsonResponse({ ok: false, error: "Comment not found." });
        }

        commentsSheet.deleteRow(targetRow);

        const updatedRows = commentsSheet.getDataRange().getValues();
        for (let i = 1; i < updatedRows.length; i++) {
          if (String(updatedRows[i][7] || "").trim() === comment_id) {
            commentsSheet.getRange(i + 1, 8).setValue("");
          }
        }

        return jsonResponse({ ok: true, comment_id });
      }

      if (action === "addReview") {
        const reviewsSheet = ss.getSheetByName("Reviews");
        if (!reviewsSheet) {
          return jsonResponse({ ok: false, error: "Reviews sheet not found. Please add a 'Reviews' tab." });
        }

        const book_id = String(payload.book_id || "");
        const author_name = String(payload.author_name || "").trim();
        const parsedRating = Number(payload.rating);
        const name_color = sanitizeColor(payload.name_color);
        const review_text = String(payload.review_text || "").trim();

        if (!book_id || !author_name || isNaN(parsedRating) || parsedRating < 0 || parsedRating > 5) {
          return jsonResponse({ ok: false, error: "Invalid review data (rating must be 0 to 5)." });
        }

        const rating = Math.round(parsedRating);
        const timestamp = new Date().toISOString();

        const rows = reviewsSheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          const rowBookId = String(rows[i][1]);
          const rowAuthor = String(rows[i][3]).trim().toLowerCase();
          if (rowBookId === book_id && rowAuthor === author_name.toLowerCase()) {
            const existingId = String(rows[i][0] || Utilities.getUuid().slice(0, 8));
            reviewsSheet.getRange(i + 1, 1, 1, 7).setValues([[
              existingId,
              book_id,
              timestamp,
              author_name,
              rating,
              name_color,
              review_text
            ]]);

            return jsonResponse({
              ok: true,
              updated: true,
              review: {
                review_id: existingId,
                book_id,
                timestamp,
                author_name,
                rating,
                name_color,
                review_text
              }
            });
          }
        }

        const review = {
          review_id: Utilities.getUuid().slice(0, 8),
          book_id,
          timestamp,
          author_name,
          rating,
          name_color,
          review_text
        };

        reviewsSheet.appendRow([
          review.review_id,
          review.book_id,
          review.timestamp,
          review.author_name,
          review.rating,
          review.name_color,
          review.review_text
        ]);

        return jsonResponse({ ok: true, updated: false, review });
      }

      if (action === "setProgress") {
        const progressSheet = ss.getSheetByName("Progress");
        if (!progressSheet) {
          return jsonResponse({ ok: false, error: "Progress sheet not found. Please add a 'Progress' tab." });
        }

        const book_id = String(payload.book_id || "");
        const author_name = String(payload.author_name || "").trim();
        const parsedPage = Number(payload.current_page);
        const name_color = sanitizeColor(payload.name_color);

        if (!book_id || !author_name || isNaN(parsedPage) || parsedPage < 0) {
          return jsonResponse({ ok: false, error: "Invalid progress data." });
        }

        const current_page = Math.round(parsedPage);
        const timestamp = new Date().toISOString();

        const rows = progressSheet.getDataRange().getValues();
        for (let i = 1; i < rows.length; i++) {
          const rowBookId = String(rows[i][1]);
          const rowAuthor = String(rows[i][3]).trim().toLowerCase();
          if (rowBookId === book_id && rowAuthor === author_name.toLowerCase()) {
            const existingId = String(rows[i][0] || Utilities.getUuid().slice(0, 8));
            progressSheet.getRange(i + 1, 1, 1, 6).setValues([[
              existingId,
              book_id,
              timestamp,
              author_name,
              current_page,
              name_color
            ]]);

            return jsonResponse({
              ok: true,
              progress: {
                progress_id: existingId,
                book_id,
                timestamp,
                author_name,
                current_page,
                name_color
              }
            });
          }
        }

        const entry = {
          progress_id: Utilities.getUuid().slice(0, 8),
          book_id,
          timestamp,
          author_name,
          current_page,
          name_color
        };

        progressSheet.appendRow([
          entry.progress_id,
          entry.book_id,
          entry.timestamp,
          entry.author_name,
          entry.current_page,
          entry.name_color
        ]);

        return jsonResponse({ ok: true, progress: entry });
      }

      return jsonResponse({ ok: false, error: "Unknown action." });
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
