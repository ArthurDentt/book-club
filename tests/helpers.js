// Test harness: loads index.html + app.js into jsdom with an in-memory fake of the
// Apps Script backend, so tests can drive the real UI without touching Google Sheets.
const fs = require("node:fs");
const path = require("node:path");
const { JSDOM } = require("jsdom");

const ROOT = path.join(__dirname, "..");
const HTML = fs
  .readFileSync(path.join(ROOT, "index.html"), "utf8")
  .replace(/<script src="app.js"><\/script>/, "");
// `state` is a top-level const, which isn't reachable from outside the page, so expose it.
const APP_JS = fs.readFileSync(path.join(ROOT, "app.js"), "utf8") + "\nwindow.__state = state;";

const ACCESS_KEY = "test-key";

function sameName(a, b) {
  return String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
}

// Minimal stand-in for the Apps Script API. Mirrors the request/response shapes app.js expects.
function createFakeBackend(seed = {}) {
  const db = {
    books: [],
    comments: [],
    reviews: [],
    progress: [],
    votes: [],
    people: [],
    ...structuredClone(seed)
  };
  let nextId = 1;
  const id = (prefix) => `${prefix}-new${nextId++}`;

  const handlers = {
    fetchData: () => ({ ...structuredClone(db) }),

    // Canned answer; tests override it with loadApp({ handlers: { importBook } }) for other cases.
    importBook: () => ({
      found_by: "isbn",
      book: { title: "Project Hail Mary", author: "Andy Weir", total_pages: 496, description: "A lone astronaut." }
    }),

    addBook: (b) => {
      const book = { book_id: id("b"), title: b.title, author: b.author, total_pages: b.total_pages, description: b.description, status: b.status };
      db.books.push(book);
      return { book };
    },

    updateBookStatus: (b) => {
      db.books.find((x) => x.book_id === b.book_id).status = b.status;
      return {};
    },

    addComment: (b) => {
      const comment = {
        comment_id: id("c"),
        book_id: b.book_id,
        author_name: b.author_name,
        page_number: b.page_number,
        comment_text: b.comment_text,
        parent_id: b.parent_id || "",
        timestamp: new Date().toISOString(),
        reactions: { plus1: [], bang: [], lol: [] }
      };
      db.comments.push(comment);
      return { comment };
    },

    editComment: (b) => {
      const c = db.comments.find((x) => x.comment_id === b.comment_id);
      c.page_number = b.page_number;
      c.comment_text = b.comment_text;
      return { comment: structuredClone(c) };
    },

    // A comment with replies becomes a placeholder; otherwise it's removed, along with a
    // placeholder it was the last reply to.
    deleteComment: (b) => {
      const hasReplies = (id) => db.comments.some((x) => x.parent_id === id);
      const c = db.comments.find((x) => x.comment_id === b.comment_id);
      if (hasReplies(c.comment_id)) {
        Object.assign(c, { author_name: "", comment_text: "", reactions: { plus1: [], bang: [], lol: [] } });
        return { removed: [], placeholder: structuredClone(c) };
      }
      db.comments = db.comments.filter((x) => x !== c);
      const removed = [c.comment_id];
      const parent = db.comments.find((x) => x.comment_id === c.parent_id);
      if (parent && !parent.comment_text && !hasReplies(parent.comment_id)) {
        db.comments = db.comments.filter((x) => x !== parent);
        removed.push(parent.comment_id);
      }
      return { removed, placeholder: null };
    },

    toggleReaction: (b) => {
      const c = db.comments.find((x) => x.comment_id === b.comment_id);
      c.reactions = c.reactions || {};
      const list = c.reactions[b.reaction_type] || [];
      c.reactions[b.reaction_type] = list.some((n) => sameName(n, b.author_name))
        ? list.filter((n) => !sameName(n, b.author_name))
        : [...list, b.author_name];
      return { reactions: structuredClone(c.reactions) };
    },

    toggleVote: (b) => {
      const existing = db.votes.find((v) => v.book_id === b.book_id && sameName(v.author_name, b.author_name));
      if (existing) {
        db.votes = db.votes.filter((v) => v !== existing);
        return { voted: false };
      }
      const vote = { book_id: b.book_id, author_name: b.author_name };
      db.votes.push(vote);
      return { voted: true, vote };
    },

    setProgress: (b) => {
      db.progress = db.progress.filter((p) => !(p.book_id === b.book_id && sameName(p.author_name, b.author_name)));
      const progress = { book_id: b.book_id, author_name: b.author_name, current_page: b.current_page };
      db.progress.push(progress);
      return { progress };
    },

    addReview: (b) => {
      db.reviews = db.reviews.filter((r) => !(r.book_id === b.book_id && sameName(r.author_name, b.author_name)));
      const review = { book_id: b.book_id, author_name: b.author_name, rating: b.rating, review_text: b.review_text };
      db.reviews.push(review);
      return { review };
    },

    setNameColor: (b) => {
      const person = db.people.find((p) => sameName(p.author_name, b.author_name));
      if (person) {
        person.name_color = b.name_color;
        return { person: structuredClone(person) };
      }
      db.people.push({ author_name: b.author_name, name_color: b.name_color });
      return { person: { author_name: b.author_name, name_color: b.name_color } };
    }
  };

  return { db, handlers };
}

/**
 * Boots the app in jsdom.
 * @param {object} opts
 * @param {object} [opts.seed] initial backend data ({ books, comments, ... })
 * @param {object} [opts.storage] localStorage entries; values are JSON-stringified unless already strings
 * @param {boolean} [opts.loggedIn=true] pre-store a user name + access key so the app skips the login screen
 * @param {number} [opts.latency=5] fake network delay in ms (needed for double-click tests)
 * @param {string} [opts.url] page address; defaults to a non-local host so the app uses PROD_API_URL
 * @param {object} [opts.handlers] replace fake backend actions, e.g. to simulate an outdated backend
 * @param {function} [opts.setup] called with the window before app.js runs, e.g. to stub browser APIs
 */
async function loadApp({ seed, storage = {}, loggedIn = true, userName = "Kyle", latency = 5, url = "https://book-club.test/", handlers = {}, setup } = {}) {
  const backend = createFakeBackend(seed);
  Object.assign(backend.handlers, handlers);
  const calls = [];
  let pending = 0;

  const dom = new JSDOM(HTML, { runScripts: "outside-only", url });
  const window = dom.window;

  window.fetch = (apiUrl, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ ...body, apiUrl });
    pending++;
    return new Promise((resolve) => {
      setTimeout(() => {
        pending--;
        let result;
        if (body.key !== ACCESS_KEY) {
          result = { ok: false, error: "Invalid access key." };
        } else if (!backend.handlers[body.action]) {
          result = { ok: false, error: `Unknown action: ${body.action}` };
        } else {
          result = { ok: true, ...backend.handlers[body.action](body) };
        }
        resolve({ json: async () => result });
      }, latency);
    });
  };

  if (loggedIn) {
    window.localStorage.setItem("fbc_access_key", ACCESS_KEY);
    window.localStorage.setItem("fbc_user_name", userName);
  }
  for (const [k, v] of Object.entries(storage)) {
    window.localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
  }

  setup?.(window);
  window.eval(APP_JS);

  const app = {
    window,
    document: window.document,
    state: window.__state,
    backend,
    calls,
    callsTo: (action) => calls.filter((c) => c.action === action),

    // Waits until every in-flight request (including follow-up requests) has finished.
    async settle() {
      for (let i = 0; i < 2000; i++) {
        await new Promise((r) => setTimeout(r, 1));
        if (pending === 0) {
          await new Promise((r) => setTimeout(r, 1));
          if (pending === 0) return;
        }
      }
      throw new Error("Requests never settled");
    },

    $: (sel) => window.document.querySelector(sel),
    $$: (sel) => [...window.document.querySelectorAll(sel)],

    submit(formEl) {
      formEl.dispatchEvent(new window.Event("submit", { cancelable: true, bubbles: true }));
    },

    type(inputEl, value) {
      inputEl.value = value;
      inputEl.dispatchEvent(new window.Event("input", { bubbles: true }));
    },

    // Finds the rendered comment card whose body contains the given text.
    commentCard(text) {
      return app.$$("#comments-feed .comment-card").find((c) => c.querySelector(".comment-body")?.textContent.includes(text));
    },

    openBook(title) {
      const btn = app.$$("#books-view .book-title-btn").find((b) => b.textContent.includes(title));
      if (!btn) throw new Error(`No book button for "${title}"`);
      btn.click();
    },

    close: () => window.close()
  };

  await app.settle();
  return app;
}

module.exports = { loadApp, ACCESS_KEY };
