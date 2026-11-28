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