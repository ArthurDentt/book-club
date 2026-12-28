// ============================================================
// CONFIGURATION: Google Apps Script Web App URLs
// ============================================================
// The real backend, used by the hosted site.
const PROD_API_URL = "https://script.google.com/macros/s/AKfycbzmRVz-AlJRc8M9n0jZllyoxurK5Wyd2Rr7SpaM6OvKWNPrFusyeZ93isCoR5Fh68GcXg/exec";
// A copy of the backend for local previews, so testing never touches the real sheet (see README).
const TEST_API_URL = "https://script.google.com/macros/s/AKfycbw4KNMix7S1fDay9EBm3Tuop_Znjt8UHWauzgR1WYXVvhV2DOgtFAEV8h8Da9lEmxqxyw/exec";

// Local previews (localhost, or opening index.html directly) always use the test backend.
const IS_LOCAL = ["localhost", "127.0.0.1", "[::1]", ""].includes(location.hostname);
const API_URL = IS_LOCAL ? TEST_API_URL : PROD_API_URL;

// LocalStorage Keys
const STORAGE_KEY = "fbc_access_key";
const STORAGE_NAME = "fbc_user_name";
const STORAGE_COLOR = "fbc_name_color";
const STORAGE_PROGRESS = "fbc_page_progress";
const STORAGE_LAST_SEEN = "fbc_last_seen";
const STORAGE_LAST_SEEN_PAGE = "fbc_last_seen_page";
const STORAGE_SORT = "fbc_sort_newest";

const NAME_COLORS = ["yellow", "red", "blue", "green", "purple", "rainbow"];
const savedColor = localStorage.getItem(STORAGE_COLOR);

// App State
const state = {
  key: localStorage.getItem(STORAGE_KEY) || "",
  userName: localStorage.getItem(STORAGE_NAME) || "",
  nameColor: NAME_COLORS.includes(savedColor) ? savedColor : "yellow",
  books: [],
  comments: [],
  reviews: [],
  serverProgress: [],
  votes: [],
  people: [],
  activeBookId: null,
  newBookStatus: "Up Next",
  selectedRating: null,
  revealFinalThoughts: false,
  expandedDescriptions: new Set(),
  editingCommentId: null,
  replyingToCommentId: null,
  confirmDeleteId: null,
  replyDrafts: {},
  editDrafts: {},
  sessionCutoff: null,
  sortNewestFirst: localStorage.getItem(STORAGE_SORT) !== "false",
  progress: JSON.parse(localStorage.getItem(STORAGE_PROGRESS) || "{}"),
  lastSeen: JSON.parse(localStorage.getItem(STORAGE_LAST_SEEN) || "{}"),
  lastSeenPage: JSON.parse(localStorage.getItem(STORAGE_LAST_SEEN_PAGE) || "{}")
};

// DOM Elements
const el = {
  spinner: document.getElementById("status-spinner"),
  topNav: document.getElementById("top-nav"),
  navUser: document.getElementById("nav-user"),
  navUserText: document.getElementById("nav-user-text"),
  btnNameColor: document.getElementById("btn-name-color"),
  globalMsg: document.getElementById("global-msg"),

  loginView: document.getElementById("login-view"),
  loginForm: document.getElementById("login-form"),
  loginName: document.getElementById("login-name"),
  loginKey: document.getElementById("login-key"),

  booksView: document.getElementById("books-view"),
  activeBookList: document.getElementById("active-book-list"),
  upNextList: document.getElementById("up-next-list"),
  completedSection: document.getElementById("completed-section"),
  completedBookList: document.getElementById("completed-book-list"),
  addBookForm: document.getElementById("add-book-form"),
  statusChoiceButtons: document.querySelectorAll(".status-choice-btn"),
  btnSaveBook: document.getElementById("btn-save-book"),
  newBookTitle: document.getElementById("new-book-title"),
  newBookAuthor: document.getElementById("new-book-author"),
  newBookPages: document.getElementById("new-book-pages"),
  newBookDescription: document.getElementById("new-book-description"),
  importBookUrl: document.getElementById("import-book-url"),
  btnImportBook: document.getElementById("btn-import-book"),

  readingView: document.getElementById("reading-view"),
  activeBookTitle: document.getElementById("active-book-title"),
  activeBookMeta: document.getElementById("active-book-meta"),
  activeBookDescription: document.getElementById("active-book-description"),
  reviewsList: document.getElementById("reviews-list"),
  progressList: document.getElementById("progress-list"),
  pageFilterForm: document.getElementById("page-filter-form"),
  currentPageInput: document.getElementById("current-page-input"),
  spoilerStatus: document.getElementById("spoiler-status"),
  btnToggleSort: document.getElementById("btn-toggle-sort"),

  commentForm: document.getElementById("comment-form"),
  commentAuthorDisplay: document.getElementById("comment-author-display"),
  commentPage: document.getElementById("comment-page"),
  commentText: document.getElementById("comment-text"),
  commentsFeed: document.getElementById("comments-feed"),

  finalThoughtsSection: document.getElementById("final-thoughts-section"),
  finalThoughtsList: document.getElementById("final-thoughts-list"),

  reviewForm: document.getElementById("review-form"),
  reviewText: document.getElementById("review-text"),
  reviewAuthorDisplay: document.getElementById("review-author-display"),
  ratingButtons: document.querySelectorAll(".rating-btn"),
  btnSubmitReview: document.getElementById("btn-submit-review")
};

// --- Helpers ---
let spinnerInterval = null;
function setLoading(isLoading) {
  if (isLoading) {
    const frames = ["|", "/", "-", "\\"];
    let i = 0;
    el.spinner.classList.remove("hidden");
    el.spinner.textContent = `[${frames[0]}]`;
    clearInterval(spinnerInterval);
    spinnerInterval = setInterval(() => {
      i = (i + 1) % frames.length;
      el.spinner.textContent = `[${frames[i]}]`;
    }, 120);
  } else {
    clearInterval(spinnerInterval);
    el.spinner.classList.add("hidden");
  }
}

function showMessage(text, isError = false) {
  if (!text) {
    el.globalMsg.classList.add("hidden");
    return;
  }
  el.globalMsg.textContent = `> ${text}`;
  el.globalMsg.classList.toggle("error", isError);
  el.globalMsg.classList.remove("hidden");
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function formatDate(isoStr) {
  if (!isoStr) return "";
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
}

function digitsOnly(inputEl) {
  inputEl.value = inputEl.value.replace(/[^0-9]/g, "");
}

function enforceIntegerInput(inputEl) {
  inputEl.addEventListener("input", () => digitsOnly(inputEl));
}

function applyNameColor() {
  const colorClass = `name-${state.nameColor}`;
  const allColorClasses = NAME_COLORS.map((c) => `name-${c}`);

  el.navUserText.classList.remove(...allColorClasses);
  el.navUserText.classList.add(colorClass);
  el.btnNameColor.textContent = `[${state.nameColor}]`;

  el.commentAuthorDisplay.classList.remove(...allColorClasses);
  el.commentAuthorDisplay.classList.add(colorClass);

  el.reviewAuthorDisplay.classList.remove(...allColorClasses);
  el.reviewAuthorDisplay.classList.add(colorClass);
}

// Each person's color is stored once (the People sheet) and looked up by name, so changing yours
// changes it on everything you've posted.
function colorOf(name) {
  const person = state.people.find((p) => sameName(p.author_name, name));
  return person && NAME_COLORS.includes(person.name_color) ? person.name_color : "";
}

function setMyColor(color) {
  state.nameColor = color;
  localStorage.setItem(STORAGE_COLOR, color);
  const me = state.people.find((p) => sameName(p.author_name, state.userName));
  if (me) {
    me.name_color = color;
  } else {
    state.people.push({ author_name: state.userName.trim(), name_color: color });
  }
  applyNameColor();
}

function cycleNameColor() {
  const currentIdx = NAME_COLORS.indexOf(state.nameColor);
  setMyColor(NAME_COLORS[(currentIdx + 1) % NAME_COLORS.length]);
  if (state.activeBookId) {
    renderReadingView();
  } else {
    renderBooks();
  }
  saveNameColor();
}

// Sends one request at a time while you click through colors, then saves the one you stopped on.
let savingColor = null;
async function saveNameColor() {
  if (savingColor || !state.userName.trim()) return;
  try {
    while (savingColor !== state.nameColor) {
      savingColor = state.nameColor;
      await apiRequest("setNameColor", { author_name: state.userName.trim(), name_color: savingColor });
    }
  } catch (err) {
    showMessage(err.message, true);
  } finally {
    savingColor = null;
  }
}

// Like progress, the server's copy of your color (the latest one picked on any device) wins.
// If the server doesn't have one for you yet, it gets this browser's.
function syncNameColorFromServer() {
  if (!state.userName.trim()) return;
  const saved = colorOf(state.userName);
  setMyColor(saved || state.nameColor);
  if (!saved) saveNameColor();
}

function updateRatingButtons() {
  el.ratingButtons.forEach((btn) => {
    const val = Number(btn.dataset.rating);
    btn.classList.toggle("selected", state.selectedRating === val);
  });
}

// Cutoff = when you last looked at a book, plus the furthest page you had unlocked then.
// Older entries may have no page recorded; those fall back to time-only.
function getSeenCutoff(bookId) {
  const id = String(bookId);
  const time = state.lastSeen[id];
  if (!time) return null;
  const page = state.lastSeenPage[id];
  return { time, page: page === undefined ? null : Number(page) };
}

function markBookSeen(bookId) {
  const id = String(bookId);
  const currentPage = Number(state.progress[id] ?? 0);
  state.lastSeen[id] = new Date().toISOString();
  state.lastSeenPage[id] = Math.max(Number(state.lastSeenPage[id] ?? 0), currentPage);
  localStorage.setItem(STORAGE_LAST_SEEN, JSON.stringify(state.lastSeen));
  localStorage.setItem(STORAGE_LAST_SEEN_PAGE, JSON.stringify(state.lastSeenPage));
}

// New = posted since your last visit, or past the page you had unlocked then
// (so comments that were hidden as spoilers still get flagged once you catch up).
function isCommentNew(comment, cutoff) {
  if (!cutoff || isDeleted(comment)) return false;
  if (sameName(comment.author_name, state.userName)) {
    return false;
  }
  const cTime = new Date(comment.timestamp).getTime();
  const cutTime = new Date(cutoff.time).getTime();
  if (!isNaN(cTime) && !isNaN(cutTime) && cTime > cutTime) return true;
  return cutoff.page !== null && Number(comment.page_number) > cutoff.page;
}

// Prevents double-submits: ignores repeat clicks for the same action while its request is in flight.
const pendingActions = new Set();
async function runOnce(actionKey, button, fn) {
  if (pendingActions.has(actionKey)) return;
  pendingActions.add(actionKey);
  if (button) button.disabled = true;
  try {
    await fn();
  } finally {
    pendingActions.delete(actionKey);
    if (button) button.disabled = false;
  }
}

function normalizeStatus(status) {
  const s = String(status || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (s === "completed") return "Completed";
  if (s === "up next") return "Up Next";
  return "Active";
}

// Names are matched the way the backend does: ignoring case and surrounding spaces.
function sameName(a, b) {
  return String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();
}

function hasText(value) {
  return String(value ?? "").trim() !== "";
}

// A deleted comment that still has replies is kept with no name or text, and shows as "[deleted]"
// so its thread still makes sense. It doesn't count as a thought.
function isDeleted(comment) {
  return !hasText(comment.comment_text);
}

function formatStars(rating) {
  const n = Math.max(0, Math.min(5, Number(rating) || 0));
  return n === 0 ? "0*" : "*".repeat(n);
}

function normalizeBook(book) {
  return { ...book, status: normalizeStatus(book.status) };
}

// --- Safe Markdown Renderer ---
function renderInlineMarkdown(escapedLine, inlineCodeTokens) {
  let s = escapedLine.replace(/`([^`\n]+)`/g, (_, code) => {
    const idx = inlineCodeTokens.length;
    inlineCodeTokens.push(`<code class="md-code">${code}</code>`);
    return `\u0000IC${idx}\u0000`;
  });

  s = s.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, label, url) => {
    return `<a class="md-link" href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  s = s.replace(/\*\*\*([^*\n]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  s = s.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/__([^_\n]+)__/g, "<strong>$1</strong>");
  s = s.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  s = s.replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
  s = s.replace(/(^|[\s(])_([^_\n]+)_([\s).,!?:;]|$)/g, "$1<em>$2</em>$3");

  s = s.replace(/\u0000IC(\d+)\u0000/g, (_, idx) => inlineCodeTokens[Number(idx)] || "");
  return s;
}

function renderMarkdown(rawText) {
  const cleaned = String(rawText || "").replace(/\u0000/g, "").replace(/\r\n/g, "\n");
  const codeBlocks = [];
  const inlineCodeTokens = [];

  const withBlockTokens = cleaned.replace(/```([a-zA-Z0-9_-]*)\n?([\s\S]*?)```/g, (_, _lang, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre class="md-codeblock"><code>${escapeHtml(code.replace(/\n$/, ""))}</code></pre>`);
    return `\n\u0000CB${idx}\u0000\n`;
  });

  const escapedLines = escapeHtml(withBlockTokens).split("\n");
  const out = [];
  let i = 0;

  while (i < escapedLines.length) {
    const line = escapedLines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    const cbMatch = trimmed.match(/^\u0000CB(\d+)\u0000$/);
    if (cbMatch) {
      out.push(codeBlocks[Number(cbMatch[1])] || "");
      i++;
      continue;
    }

    const hMatch = trimmed.match(/^#{1,3}\s+(.+)$/);
    if (hMatch) {
      out.push(`<div class="md-heading">${renderInlineMarkdown(hMatch[1], inlineCodeTokens)}</div>`);
      i++;
      continue;
    }

    if (/^&gt;\s?/.test(trimmed)) {
      const quoteLines = [];
      while (i < escapedLines.length && /^&gt;\s?/.test(escapedLines[i].trim())) {
        const qText = escapedLines[i].trim().replace(/^&gt;\s?/, "");
        quoteLines.push(renderInlineMarkdown(qText, inlineCodeTokens));
        i++;
      }
      out.push(`<blockquote class="md-quote">${quoteLines.join("<br>")}</blockquote>`);
      continue;
    }

    if (/^[-*]\s+/.test(trimmed)) {
      const items = [];
      while (i < escapedLines.length && /^[-*]\s+/.test(escapedLines[i].trim())) {
        const itemText = escapedLines[i].trim().replace(/^[-*]\s+/, "");
        items.push(`<li>${renderInlineMarkdown(itemText, inlineCodeTokens)}</li>`);
        i++;
      }
      out.push(`<ul class="md-list">${items.join("")}</ul>`);
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      const items = [];
      while (i < escapedLines.length && /^\d+\.\s+/.test(escapedLines[i].trim())) {
        const itemText = escapedLines[i].trim().replace(/^\d+\.\s+/, "");
        items.push(`<li>${renderInlineMarkdown(itemText, inlineCodeTokens)}</li>`);
        i++;
      }
      out.push(`<ol class="md-list">${items.join("")}</ol>`);
      continue;
    }

    const paraLines = [];
    while (i < escapedLines.length) {
      const cur = escapedLines[i].trim();
      if (
        !cur ||
        /^\u0000CB\d+\u0000$/.test(cur) ||
        /^#{1,3}\s+/.test(cur) ||
        /^&gt;\s?/.test(cur) ||
        /^[-*]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(renderInlineMarkdown(escapedLines[i], inlineCodeTokens));
      i++;
    }
    if (paraLines.length > 0) {
      out.push(`<p class="md-p">${paraLines.join("<br>")}</p>`);
    }
  }

  return out.join("");
}

// --- API Communication ---
async function apiRequest(action, data = {}) {
  if (!API_URL || API_URL.includes("PASTE_YOUR")) {
    throw new Error(
      IS_LOCAL
        ? "Local preview needs a test backend: set TEST_API_URL in app.js (see README)."
        : "PROD_API_URL is not configured yet in app.js."
    );
  }

  setLoading(true);
  showMessage("");

  try {
    const response = await fetch(API_URL, {
      method: "POST",
      redirect: "follow",
      headers: {
        "Content-Type": "text/plain;charset=utf-8"
      },
      body: JSON.stringify({
        action,
        key: state.key,
        ...data
      })
    });

    const result = await response.json();
    if (!result.ok) {
      throw new Error(result.error || "Unknown server error.");
    }
    return result;
  } finally {
    setLoading(false);
  }
}

// --- Navigation & Views ---
function showView(viewName) {
  el.loginView.classList.add("hidden");
  el.booksView.classList.add("hidden");
  el.readingView.classList.add("hidden");

  if (viewName === "login") {
    el.topNav.classList.add("hidden");
    el.loginView.classList.remove("hidden");
  } else {
    el.topNav.classList.remove("hidden");
    el.navUserText.textContent = `@${state.userName || "Reader"}`;
    applyNameColor();
    if (viewName === "books") {
      el.booksView.classList.remove("hidden");
    } else if (viewName === "reading") {
      el.readingView.classList.remove("hidden");
    }
  }
}

// --- Data Loading ---
async function loadAllData() {
  const data = await apiRequest("fetchData");
  state.books = (data.books || []).map(normalizeBook);
  state.comments = data.comments || [];
  state.reviews = data.reviews || [];
  state.serverProgress = data.progress || [];
  state.votes = data.votes || [];
  state.people = data.people || [];
  syncProgressFromServer();
  syncNameColorFromServer();
  renderBooks();
  if (state.activeBookId) {
    renderReadingView();
  }
}

// The server copy of your progress is the latest one saved from any device, so it wins over
// this browser's localStorage. Books with no server entry keep whatever is stored locally.
function syncProgressFromServer() {
  if (!state.userName.trim()) return;
  state.serverProgress.forEach((p) => {
    if (!sameName(p.author_name, state.userName)) return;
    const page = Number(p.current_page);
    if (isNaN(page) || page < 0) return;
    state.progress[String(p.book_id)] = page;
  });
  localStorage.setItem(STORAGE_PROGRESS, JSON.stringify(state.progress));
}

// --- Collapsible Book Descriptions ---
// Descriptions show two lines with "...[show]"; "[hide]" collapses them again. Expanded ones
// stay open across re-renders. The button only appears if the text runs past two lines, which
// needs real layout, so it's measured with a ResizeObserver (this also re-measures when a hidden
// view becomes visible or the window is resized).
function descriptionHtml(book) {
  if (!hasText(book.description)) return "";
  const expanded = state.expandedDescriptions.has(String(book.book_id));
  return `
    <div class="book-description${expanded ? "" : " collapsed"}" data-book-id="${escapeHtml(book.book_id)}">
      <div class="comment-body desc-text">${renderMarkdown(book.description)}</div>
      <button type="button" class="cmd-btn desc-toggle">${expanded ? "[hide]" : "...[show]"}</button>
    </div>
  `;
}

function updateDescriptionFit(wrap) {
  if (!wrap || !wrap.classList.contains("collapsed")) return;
  const text = wrap.querySelector(".desc-text");
  wrap.classList.toggle("fits", text.scrollHeight <= text.clientHeight + 1);
}

const descriptionObserver =
  typeof ResizeObserver === "undefined"
    ? null
    : new ResizeObserver((entries) => {
        entries.forEach((entry) => updateDescriptionFit(entry.target.closest(".book-description")));
      });

// Call after (re)rendering descriptions so the observer tracks the current elements only.
function watchDescriptions() {
  if (!descriptionObserver) return;
  descriptionObserver.disconnect();
  document.querySelectorAll(".book-description .desc-text").forEach((t) => descriptionObserver.observe(t));
}

// --- Render Books & Up Next Poll ---
function createStandardBookRow(book) {
  const bookComments = state.comments.filter((c) => String(c.book_id) === String(book.book_id) && !isDeleted(c));
  const bookReviews = state.reviews.filter((r) => String(r.book_id) === String(book.book_id));
  const savedPage = Number(state.progress[book.book_id] || 0);
  const isCompleted = book.status === "Completed";
  const cutoff = getSeenCutoff(book.book_id);

  const newCount = bookComments.filter(
    (c) => Number(c.page_number) <= savedPage && isCommentNew(c, cutoff)
  ).length;

  let ratingHtml = "";
  if (bookReviews.length > 0) {
    const sum = bookReviews.reduce((acc, r) => acc + (Number(r.rating) || 0), 0);
    const avg = sum / bookReviews.length;
    const avgText = Number.isInteger(avg) ? String(avg) : avg.toFixed(1);
    ratingHtml = `<span class="glow-gold bold">avg ${avgText}*</span> (${bookReviews.length}) | `;
  }

  const li = document.createElement("li");
  li.className = `book-item${isCompleted ? " book-completed" : ""}`;
  li.dataset.bookId = book.book_id;
  li.innerHTML = `
    <div>
      <button class="cmd-btn book-title-btn" data-action="open-book">
        * ${escapeHtml(book.title)}
      </button>
      ${newCount > 0 ? `<span class="new-badge"> [${newCount} NEW]</span>` : ""}
      <div class="dim">
        by ${escapeHtml(book.author)}
        ${book.total_pages ? `| ${escapeHtml(book.total_pages)} pages` : ""}
      </div>
      ${descriptionHtml(book)}
    </div>
    <div class="book-right-meta dim">
      <span>
        ${ratingHtml}${savedPage > 0 ? `<span class="glow-gold">p.${savedPage}</span> | ` : ""}${bookComments.length} thought${bookComments.length === 1 ? "" : "s"}
      </span>
      <button type="button" class="cmd-btn cmd-small cmd-dim btn-toggle-status" data-action="set-status" data-status="${isCompleted ? "Active" : "Completed"}">
        ${isCompleted ? "[ Reopen ]" : "[ Mark Completed ]"}
      </button>
    </div>
  `;
  return li;
}

function renderBooks() {
  el.activeBookList.innerHTML = "";
  el.upNextList.innerHTML = "";
  el.completedBookList.innerHTML = "";

  const activeBooks = state.books.filter((b) => b.status === "Active");
  const upNextBooks = state.books
    .filter((b) => b.status === "Up Next")
    .sort((a, b) => {
      const aVotes = state.votes.filter((v) => String(v.book_id) === String(a.book_id)).length;
      const bVotes = state.votes.filter((v) => String(v.book_id) === String(b.book_id)).length;
      return bVotes - aVotes;
    });
  const completedBooks = state.books.filter((b) => b.status === "Completed");

  if (activeBooks.length === 0) {
    el.activeBookList.innerHTML = `<li class="dim book-item">No active books yet. Start one from the Up Next poll!</li>`;
  } else {
    activeBooks.forEach((book) => el.activeBookList.appendChild(createStandardBookRow(book)));
  }

  if (upNextBooks.length === 0) {
    el.upNextList.innerHTML = `<li class="dim book-item">No nominations yet. Click [ + Add / Nominate Book ] to propose the next read!</li>`;
  } else {
    upNextBooks.forEach((book) => {
      const bookVotes = state.votes.filter((v) => String(v.book_id) === String(book.book_id));
      const hasVoted = bookVotes.some((v) => sameName(v.author_name, state.userName));

      const voterNamesHtml = bookVotes
        .map((v) => {
          const color = colorOf(v.author_name);
          const cls = color ? `name-${color}` : "glow-white";
          return `<span class="${cls}">${escapeHtml(v.author_name)}</span>`;
        })
        .join(", ");

      const li = document.createElement("li");
      li.className = "book-item";
      li.dataset.bookId = book.book_id;
      li.innerHTML = `
        <div>
          <button class="cmd-btn book-title-btn" data-action="open-book">? ${escapeHtml(book.title)}</button>
          <div class="dim">
            by ${escapeHtml(book.author)}
            ${book.total_pages ? `| ${escapeHtml(book.total_pages)} pages` : ""}
          </div>
          ${descriptionHtml(book)}
          <div class="dim">
            <span class="glow-gold bold">${bookVotes.length} vote${bookVotes.length === 1 ? "" : "s"}</span>
            ${bookVotes.length > 0 ? `(${voterNamesHtml})` : ""}
          </div>
        </div>
        <div class="book-right-meta">
          <button type="button" class="cmd-btn vote-btn${hasVoted ? " voted" : ""}" data-action="vote">
            ${hasVoted ? "[ Voted ✓ ]" : "[ + Vote ]"}
          </button>
          <button type="button" class="cmd-btn cmd-small cmd-dim btn-start-reading" data-action="set-status" data-status="Active">
            [ Start Reading ]
          </button>
        </div>
      `;
      el.upNextList.appendChild(li);
    });
  }

  if (completedBooks.length > 0) {
    el.completedSection.classList.remove("hidden");
    completedBooks.forEach((book) => el.completedBookList.appendChild(createStandardBookRow(book)));
  } else {
    el.completedSection.classList.add("hidden");
  }

  watchDescriptions();
}

// --- Book List Actions ---
// The lists share one click listener (see Event Listeners). Each row says which book it is
// (data-book-id) and each button what it does (data-action), so rows are plain HTML.
function handleBookAction(button) {
  const id = button.closest(".book-item").dataset.bookId;
  const book = state.books.find((b) => String(b.book_id) === id);
  if (!book) return;
  const action = button.dataset.action;

  if (action === "open-book") {
    navigate(bookHref(book.book_id));
  } else if (action === "set-status") {
    setBookStatus(book, button.dataset.status, button);
  } else if (action === "vote") {
    toggleVote(book, button);
  }
}

function setBookStatus(book, status, button) {
  runOnce(`status:${book.book_id}`, button, async () => {
    try {
      await apiRequest("updateBookStatus", { book_id: book.book_id, status });
      book.status = status;
      renderBooks();
      showMessage(`Moved "${book.title}" to ${status}.`);
    } catch (err) {
      showMessage(err.message, true);
    }
  });
}

function toggleVote(book, button) {
  runOnce(`vote:${book.book_id}`, button, async () => {
    try {
      const res = await apiRequest("toggleVote", {
        book_id: book.book_id,
        author_name: state.userName.trim()
      });
      if (res.voted) {
        state.votes.push(res.vote);
        showMessage(`Voted for "${book.title}"!`);
      } else {
        state.votes = state.votes.filter(
          (v) => !(String(v.book_id) === String(book.book_id) && sameName(v.author_name, state.userName))
        );
        showMessage(`Removed your vote for "${book.title}".`);
      }
      renderBooks();
    } catch (err) {
      showMessage(err.message, true);
    }
  });
}

function openBook(bookId) {
  const id = String(bookId);
  state.sessionCutoff = getSeenCutoff(id);
  markBookSeen(id);

  state.activeBookId = id;
  state.editingCommentId = null;
  state.replyingToCommentId = null;
  state.confirmDeleteId = null;

  const currentPage = Number(state.progress[state.activeBookId] ?? 0);
  el.commentPage.value = currentPage > 0 ? currentPage : 1;

  const existingReview = state.reviews.find(
    (r) => String(r.book_id) === state.activeBookId && sameName(r.author_name, state.userName)
  );
  state.selectedRating = existingReview ? Number(existingReview.rating) : null;
  el.reviewText.value = existingReview ? String(existingReview.review_text ?? "") : "";
  state.revealFinalThoughts = false;

  showView("reading");
  renderReadingView();
}

// --- Routing ---
// The page address says what to show (#/, #/book/<id>, #/nominate), so the phone's back button
// works, a book link can be shared, and refreshing stays on the same page.
function currentRoute() {
  const [page, rawId] = location.hash.replace(/^#\/?/, "").split("/");
  const id = rawId ? decodeURIComponent(rawId) : null;
  if (page === "book" && id) return { view: "reading", id };
  if (page === "nominate") return { view: "nominate", id: null };
  return { view: "books", id: null };
}

function bookHref(bookId) {
  return `#/book/${encodeURIComponent(bookId)}`;
}

// Changes the address and draws the new page right away. (Setting location.hash would go
// through the hashchange listener instead, but only after the current click handler finishes.)
function navigate(href) {
  if (location.hash !== href) history.pushState(null, "", href);
  enterRoute();
}

// Like navigate(), but replaces the current history entry, so Back skips the page being left.
function redirect(href) {
  history.replaceState(null, "", href);
  enterRoute();
}

// Runs when arriving at a page. Leaving a book marks it seen, so its "NEW" badges clear.
function enterRoute() {
  const route = currentRoute();
  if (state.activeBookId && state.activeBookId !== route.id) {
    markBookSeen(state.activeBookId);
  }

  if (route.view === "reading") {
    if (!state.books.some((b) => String(b.book_id) === route.id)) {
      state.activeBookId = null;
      redirect("#/");
      showMessage("That book wasn't found. It may have been removed from the sheet.", true);
      return;
    }
    openBook(route.id);
    return;
  }

  state.activeBookId = null;
  el.addBookForm.classList.toggle("hidden", route.view !== "nominate");
  renderBooks();
  showView("books");
}

// --- Render Reviews & Family Progress ---
function renderReviews(bookId) {
  const bookReviews = state.reviews.filter((r) => String(r.book_id) === String(bookId));
  el.reviewsList.innerHTML = "";

  if (bookReviews.length === 0) {
    el.reviewsList.innerHTML = `<span class="dim">none yet</span>`;
  } else {
    bookReviews.forEach((r) => {
      const color = colorOf(r.author_name);
      const nameClass = color ? `bold name-${color}` : "bold glow-white";

      const badge = document.createElement("span");
      badge.className = "meta-badge";
      badge.innerHTML = `[<span class="${nameClass}">${escapeHtml(r.author_name)}</span>: <span class="glow-gold bold">${formatStars(r.rating)}</span>]`;
      el.reviewsList.appendChild(badge);
    });
  }

  const userReview = bookReviews.find((r) => sameName(r.author_name, state.userName));
  el.btnSubmitReview.textContent = userReview ? "[ Update Review ]" : "[ Save Review ]";
  updateRatingButtons();
}

// Other people's written reviews tend to discuss the ending, so they stay hidden until your page
// ("Show Comments Up To") reaches the book's last page, or you click "Show anyway" (until you
// leave the book). Your own final thoughts always show.
function renderFinalThoughts(book) {
  const withText = state.reviews.filter(
    (r) => String(r.book_id) === String(book.book_id) && hasText(r.review_text)
  );

  el.finalThoughtsList.innerHTML = "";
  el.finalThoughtsSection.classList.toggle("hidden", withText.length === 0);
  if (withText.length === 0) return;

  const totalPages = Number(book.total_pages) || 0;
  const finished = totalPages > 0 && Number(state.progress[book.book_id] ?? 0) >= totalPages;
  const visible =
    finished || state.revealFinalThoughts
      ? withText
      : withText.filter((r) => sameName(r.author_name, state.userName));
  const hiddenCount = withText.length - visible.length;

  if (hiddenCount > 0) {
    const unlockHint =
      totalPages > 0
        ? `Set "Show Comments Up To" to ${totalPages} (the last page) to see them.`
        : "This book has no page count.";
    const hint = document.createElement("p");
    hint.className = "dim";
    hint.innerHTML = `
      &gt; ${hiddenCount} final thought${hiddenCount === 1 ? "" : "s"} from others hidden (may spoil the ending). ${escapeHtml(unlockHint)}
      <button type="button" class="cmd-btn cmd-small cmd-dim btn-reveal-final">[ Show anyway ]</button>
    `;
    hint.querySelector(".btn-reveal-final").addEventListener("click", () => {
      state.revealFinalThoughts = true;
      renderFinalThoughts(book);
    });
    el.finalThoughtsList.appendChild(hint);
  }

  visible.forEach((r) => {
    const color = colorOf(r.author_name);
    const card = document.createElement("article");
    card.className = "comment-card";
    card.innerHTML = `
      <div class="comment-header">
        <span class="${color ? `comment-author name-${color}` : "comment-author"}">@${escapeHtml(r.author_name)}</span>
        <span class="glow-gold bold">${formatStars(r.rating)}</span>
      </div>
      <div class="comment-body">${renderMarkdown(r.review_text)}</div>
    `;
    el.finalThoughtsList.appendChild(card);
  });
}

function renderFamilyProgress(book) {
  const totalPages = Number(book.total_pages) || 0;
  const entries = state.serverProgress
    .filter((p) => {
      if (String(p.book_id) !== String(book.book_id)) return false;
      const page = Number(p.current_page);
      return p.current_page !== "" && p.current_page !== null && p.current_page !== undefined && !isNaN(page) && page >= 0;
    })
    .sort((a, b) => Number(b.current_page) - Number(a.current_page));

  el.progressList.innerHTML = "";

  if (entries.length === 0) {
    el.progressList.innerHTML = `<span class="dim">none yet</span>`;
    return;
  }

  entries.forEach((p) => {
    const color = colorOf(p.author_name);
    const nameClass = color ? `bold name-${color}` : "bold glow-white";
    const page = Number(p.current_page);
    const isDone = totalPages > 0 && page >= totalPages;
    const statusHtml = isDone
      ? `<span class="glow-green bold">DONE</span>`
      : `<span class="glow-gold bold">p.${escapeHtml(page)}</span>`;

    const badge = document.createElement("span");
    badge.className = "meta-badge";
    badge.innerHTML = `[<span class="${nameClass}">${escapeHtml(p.author_name)}</span>: ${statusHtml}]`;
    el.progressList.appendChild(badge);
  });
}

// --- Render Single Comment Card (Top-level or Reply) ---
// Cards are plain HTML: the feed has one listener each for clicks, typing and submits (see
// Comment Feed Actions). Each card says which comment it is (data-comment-id) and which thread a
// reply to it goes in (data-root-id), and each button what it does (data-action).
function reactionsHtml(c) {
  const reactions = c.reactions || {};
  const button = (type, label, name) => {
    const names = Array.isArray(reactions[type]) ? reactions[type] : [];
    const mine = names.some((n) => sameName(n, state.userName));
    const title = names.length ? `${name} from: ${names.join(", ")}` : `React with ${name}`;
    return `
        <button type="button" class="react-btn react-${type}${mine ? " reacted" : ""}" data-action="react" data-react="${type}" title="${escapeHtml(title)}">
          ${label}${names.length > 0 ? `<span class="react-count">${names.length}</span>` : ""}
        </button>`;
  };
  return `
      <div class="reactions-group">
        ${button("plus1", "+1", "+1")}
        ${button("bang", "!", "!")}
        ${button("lol", `<span class="name-rainbow bold">lol</span>`, "lol")}
      </div>`;
}

function editFormHtml(c) {
  const draft = state.editDrafts[c.comment_id];
  return `
    <form class="inline-sub-form edit-comment-form" data-form="edit">
      <div class="form-row compact">
        <label class="dim">Page #:</label>
        <input type="text" name="page" class="short-input edit-page-input" inputmode="numeric" pattern="[0-9]*" value="${escapeHtml(draft ? draft.page : c.page_number)}" required />
      </div>
      <textarea name="text" class="edit-text-input" rows="3" required>${escapeHtml(draft ? draft.text : c.comment_text)}</textarea>
      <div class="form-actions">
        <button type="submit" class="cmd-btn bold">[ Save ]</button>
        <button type="button" class="cmd-btn cmd-dim btn-cancel-edit" data-action="cancel-edit">[ Cancel ]</button>
      </div>
    </form>
  `;
}

function replyFormHtml(c) {
  const draft = state.replyDrafts[c.comment_id];
  return `
    <form class="inline-sub-form reply-form" data-form="reply">
      <div class="inline-inputs">
        <span class="dim">Replying as <span class="bold name-${escapeHtml(state.nameColor)}">@${escapeHtml(state.userName)}</span></span>
        <div class="form-row compact">
          <label class="dim">Page #:</label>
          <input type="text" name="page" class="short-input reply-page-input" inputmode="numeric" pattern="[0-9]*" value="${escapeHtml(draft ? draft.page : c.page_number)}" required />
        </div>
      </div>
      <textarea name="text" class="reply-text-input" rows="2" required placeholder="Write a reply... (Markdown supported)">${escapeHtml(draft ? draft.text : "")}</textarea>
      <div class="form-actions">
        <button type="submit" class="cmd-btn bold">[ Post Reply ]</button>
        <button type="button" class="cmd-btn cmd-dim btn-cancel-reply" data-action="cancel-reply">[ Cancel ]</button>
      </div>
    </form>
  `;
}

function createCommentCardElement(c, isReply, rootId) {
  const color = colorOf(c.author_name);
  const authorClass = color ? `comment-author name-${color}` : "comment-author";
  const isOwner = sameName(c.author_name, state.userName);
  const showNew = isCommentNew(c, state.sessionCutoff);

  const card = document.createElement("article");
  card.className = isReply ? "comment-card comment-reply" : "comment-card";
  card.dataset.commentId = c.comment_id;
  card.dataset.rootId = rootId;

  if (isDeleted(c)) {
    card.innerHTML = `
      <div class="comment-header">
        <span class="comment-page">[p. ${escapeHtml(c.page_number)}]</span>
      </div>
      <div class="comment-body dim">[deleted]</div>
    `;
    return card;
  }

  const headerHtml = `
    <div class="comment-header">
      <span class="comment-page">[p. ${escapeHtml(c.page_number)}]</span>
      <span class="${authorClass}">@${escapeHtml(c.author_name)}</span>
      <span class="dim">${escapeHtml(formatDate(c.timestamp))}</span>
      ${showNew ? `<span class="new-badge">[NEW]</span>` : ""}
    </div>
  `;

  if (state.editingCommentId === c.comment_id) {
    card.innerHTML = headerHtml + editFormHtml(c);
    return card;
  }

  const isConfirmingDelete = state.confirmDeleteId === c.comment_id;
  card.innerHTML = `
    ${headerHtml}
    <div class="comment-body">${renderMarkdown(c.comment_text)}</div>
    <div class="comment-actions">
      ${reactionsHtml(c)}
      <button type="button" class="cmd-btn cmd-small btn-reply" data-action="reply">[ Reply ]</button>
      ${
        isOwner && !isConfirmingDelete
          ? `<button type="button" class="cmd-btn cmd-small cmd-dim btn-edit" data-action="edit">[ Edit ]</button>
             <button type="button" class="cmd-btn cmd-small cmd-danger btn-delete" data-action="delete">[ Delete ]</button>`
          : ""
      }
      ${
        isOwner && isConfirmingDelete
          ? `<button type="button" class="cmd-btn cmd-small cmd-danger bold btn-confirm-delete" data-action="confirm-delete">[ Confirm Delete? ]</button>
             <button type="button" class="cmd-btn cmd-small cmd-dim btn-cancel-delete" data-action="cancel-delete">[ Cancel ]</button>`
          : ""
      }
    </div>
    ${state.replyingToCommentId === c.comment_id ? replyFormHtml(c) : ""}
  `;
  return card;
}

// --- Comment Feed Actions ---
function findComment(commentId) {
  return state.comments.find((c) => String(c.comment_id) === String(commentId));
}

function handleCommentAction(button) {
  const c = findComment(button.closest(".comment-card").dataset.commentId);
  if (!c) return;
  const action = button.dataset.action;

  if (action === "react") {
    toggleReaction(c.comment_id, button.dataset.react, button);
    return;
  }
  if (action === "confirm-delete") {
    deleteComment(c.comment_id, button);
    return;
  }

  if (action === "reply") {
    state.editingCommentId = null;
    state.confirmDeleteId = null;
    state.replyingToCommentId = state.replyingToCommentId === c.comment_id ? null : c.comment_id;
  } else if (action === "cancel-reply") {
    delete state.replyDrafts[c.comment_id];
    state.replyingToCommentId = null;
  } else if (action === "edit") {
    state.replyingToCommentId = null;
    state.confirmDeleteId = null;
    state.editingCommentId = c.comment_id;
  } else if (action === "cancel-edit") {
    delete state.editDrafts[c.comment_id];
    state.editingCommentId = null;
  } else if (action === "delete") {
    state.confirmDeleteId = c.comment_id;
  } else if (action === "cancel-delete") {
    state.confirmDeleteId = null;
  }
  renderReadingView();
}

// Only redraws the reactions on that one card, so the rest of the feed (and any reply or edit
// being typed) is left alone.
function toggleReaction(commentId, reaction_type, button) {
  runOnce(`react:${commentId}:${reaction_type}`, button, async () => {
    try {
      const res = await apiRequest("toggleReaction", {
        comment_id: commentId,
        author_name: state.userName.trim(),
        reaction_type
      });
      const c = findComment(commentId);
      if (!c) return;
      c.reactions = res.reactions;
      const card = [...el.commentsFeed.querySelectorAll(".comment-card")].find(
        (item) => item.dataset.commentId === String(commentId)
      );
      const group = card && card.querySelector(".reactions-group");
      if (group) group.outerHTML = reactionsHtml(c);
    } catch (err) {
      showMessage(err.message, true);
    }
  });
}

function deleteComment(commentId, button) {
  runOnce(`delete:${commentId}`, button, async () => {
    try {
      const res = await apiRequest("deleteComment", {
        comment_id: commentId,
        author_name: state.userName.trim()
      });
      state.comments = state.comments
        .filter((item) => !res.removed.includes(item.comment_id))
        .map((item) => (res.placeholder && item.comment_id === res.placeholder.comment_id ? res.placeholder : item));
      delete state.replyDrafts[commentId];
      delete state.editDrafts[commentId];
      state.confirmDeleteId = null;
      renderReadingView();
      showMessage("Thought deleted.");
    } catch (err) {
      showMessage(err.message, true);
    }
  });
}

// Keep unsaved edits and replies in state so re-renders (refresh, posting, changing your page)
// don't wipe them.
function saveCommentDraft(form) {
  const { page, text } = form.elements;
  const drafts = form.dataset.form === "edit" ? state.editDrafts : state.replyDrafts;
  drafts[form.closest(".comment-card").dataset.commentId] = { page: page.value, text: text.value };
}

function saveEdit(form, commentId) {
  runOnce(`edit:${commentId}`, form.querySelector('[type="submit"]'), async () => {
    const newPage = parseInt(form.elements.page.value.trim(), 10);
    const newText = form.elements.text.value.trim();

    if (isNaN(newPage) || newPage < 1 || !newText) {
      showMessage("Please enter a valid page number (1 or higher) and text.", true);
      return;
    }

    try {
      const res = await apiRequest("editComment", {
        comment_id: commentId,
        author_name: state.userName.trim(),
        page_number: newPage,
        comment_text: newText
      });
      const idx = state.comments.findIndex((item) => item.comment_id === commentId);
      if (idx !== -1) state.comments[idx] = res.comment;
      delete state.editDrafts[commentId];
      state.editingCommentId = null;
      renderReadingView();
      showMessage("Thought updated.");
    } catch (err) {
      showMessage(err.message, true);
    }
  });
}

function postReply(form, commentId, rootId) {
  runOnce(`reply:${commentId}`, form.querySelector('[type="submit"]'), async () => {
    const page_number = parseInt(form.elements.page.value.trim(), 10);
    const comment_text = form.elements.text.value.trim();

    if (isNaN(page_number) || page_number < 1 || !comment_text) {
      showMessage("Please enter a valid page number (1 or higher) and a reply.", true);
      return;
    }

    try {
      const res = await apiRequest("addComment", {
        book_id: state.activeBookId,
        author_name: state.userName.trim(),
        page_number,
        comment_text,
        parent_id: rootId
      });
      state.comments.push(res.comment);
      delete state.replyDrafts[commentId];
      state.replyingToCommentId = null;

      const currentProgress = Number(state.progress[state.activeBookId] ?? 0);
      if (page_number > currentProgress) {
        await saveProgressEverywhere(state.activeBookId, page_number);
      }

      renderReadingView();
      showMessage(`Reply posted for page ${page_number}.`);
    } catch (err) {
      showMessage(err.message, true);
    }
  });
}

// --- Render Reading / Spoiler-Shield View ---
function renderReadingView() {
  const book = state.books.find((b) => String(b.book_id) === String(state.activeBookId));
  if (!book) {
    enterRoute();
    return;
  }

  el.activeBookTitle.textContent = `--- ${book.title} ---`;
  el.activeBookMeta.textContent = `by ${book.author}${book.total_pages ? ` (${book.total_pages} pages)` : ""} | Status: ${book.status || "Active"}`;
  el.activeBookDescription.innerHTML = descriptionHtml(book);
  watchDescriptions();

  const currentPage = Number(state.progress[book.book_id] ?? 0);
  el.currentPageInput.value = currentPage;
  el.commentAuthorDisplay.textContent = `@${state.userName || "Reader"}`;
  el.reviewAuthorDisplay.textContent = `@${state.userName || "Reader"}`;
  applyNameColor();

  renderReviews(book.book_id);
  renderFamilyProgress(book);
  renderFinalThoughts(book);

  if (!el.commentPage.value) {
    el.commentPage.value = currentPage > 0 ? currentPage : 1;
  }

  el.btnToggleSort.textContent = state.sortNewestFirst
    ? "[ Sort: Latest Page First ]"
    : "[ Sort: Page 1 -> End ]";

  const bookComments = state.comments.filter((c) => String(c.book_id) === String(book.book_id));
  const visible = bookComments.filter((c) => Number(c.page_number) <= currentPage);
  const shownCount = visible.filter((c) => !isDeleted(c)).length;
  const hiddenCount = bookComments.filter((c) => !isDeleted(c)).length - shownCount;

  el.spoilerStatus.textContent = `> Showing ${shownCount} thought${shownCount === 1 ? "" : "s"} up to page ${currentPage}. (${hiddenCount} future thought${hiddenCount === 1 ? "" : "s"} hidden)`;

  const visibleById = new Map(visible.map((c) => [c.comment_id, c]));
  const repliesByParent = new Map();
  let topLevel = [];

  visible.forEach((c) => {
    if (c.parent_id && visibleById.has(c.parent_id)) {
      if (!repliesByParent.has(c.parent_id)) {
        repliesByParent.set(c.parent_id, []);
      }
      repliesByParent.get(c.parent_id).push(c);
    } else {
      topLevel.push(c);
    }
  });
  // A deleted comment is only there for its replies, so it's left out until one of them shows.
  topLevel = topLevel.filter((c) => !isDeleted(c) || repliesByParent.has(c.comment_id));

  el.commentsFeed.innerHTML = "";

  if (topLevel.length === 0) {
    const hint = currentPage === 0
      ? "Set \"Show Comments Up To\" above to unlock thoughts!"
      : "No thoughts posted up to this page yet. Be the first!";
    el.commentsFeed.innerHTML = `<p class="dim">&gt; ${hint}</p>`;
    return;
  }

  topLevel.sort((a, b) => {
    const pageDiff = state.sortNewestFirst
      ? Number(b.page_number) - Number(a.page_number)
      : Number(a.page_number) - Number(b.page_number);
    if (pageDiff !== 0) return pageDiff;
    return new Date(b.timestamp) - new Date(a.timestamp);
  });

  topLevel.forEach((parent) => {
    const thread = document.createElement("div");
    thread.className = "comment-thread";
    thread.appendChild(createCommentCardElement(parent, false, parent.comment_id));

    const replies = (repliesByParent.get(parent.comment_id) || []).sort(
      (a, b) => new Date(a.timestamp) - new Date(b.timestamp)
    );
    replies.forEach((reply) => {
      thread.appendChild(createCommentCardElement(reply, true, parent.comment_id));
    });

    el.commentsFeed.appendChild(thread);
  });
}

// --- Sync Progress Helper ---
async function saveProgressEverywhere(bookId, page) {
  state.progress[bookId] = page;
  localStorage.setItem(STORAGE_PROGRESS, JSON.stringify(state.progress));
  if (String(bookId) === String(state.activeBookId)) {
    markBookSeen(bookId);
  }

  const author_name = state.userName.trim();
  if (!author_name) return;

  try {
    const res = await apiRequest("setProgress", {
      book_id: bookId,
      author_name,
      current_page: page
    });
    const idx = state.serverProgress.findIndex(
      (p) => String(p.book_id) === String(bookId) && sameName(p.author_name, author_name)
    );
    if (idx !== -1) {
      state.serverProgress[idx] = res.progress;
    } else {
      state.serverProgress.push(res.progress);
    }
  } catch (err) {
    showMessage(err.message, true);
  }
}

// --- Event Listeners ---
enforceIntegerInput(el.commentPage);
enforceIntegerInput(el.currentPageInput);

// Description "...[show]" / "[hide]" toggles. One listener for the whole page, since book rows
// are rebuilt often. Toggles in place (no re-render) and remembers expanded books in state.
document.addEventListener("click", (e) => {
  const btn = e.target.closest(".desc-toggle");
  if (!btn) return;
  const wrap = btn.closest(".book-description");
  const expand = wrap.classList.contains("collapsed");
  wrap.classList.toggle("collapsed", !expand);
  btn.textContent = expand ? "[hide]" : "...[show]";
  if (expand) {
    state.expandedDescriptions.add(wrap.dataset.bookId);
  } else {
    state.expandedDescriptions.delete(wrap.dataset.bookId);
    updateDescriptionFit(wrap);
  }
});

[el.activeBookList, el.upNextList, el.completedBookList].forEach((list) => {
  list.addEventListener("click", (e) => {
    const button = e.target.closest("[data-action]");
    if (button) handleBookAction(button);
  });
});

el.commentsFeed.addEventListener("click", (e) => {
  const button = e.target.closest("[data-action]");
  if (button) handleCommentAction(button);
});

el.commentsFeed.addEventListener("input", (e) => {
  const form = e.target.closest("form");
  if (!form) return;
  if (e.target === form.elements.page) digitsOnly(e.target);
  saveCommentDraft(form);
});

el.commentsFeed.addEventListener("submit", (e) => {
  e.preventDefault();
  const form = e.target;
  const card = form.closest(".comment-card");
  const c = findComment(card.dataset.commentId);
  if (!c) return;
  if (form.dataset.form === "edit") {
    saveEdit(form, c.comment_id);
  } else {
    postReply(form, c.comment_id, card.dataset.rootId);
  }
});

el.navUser.addEventListener("click", cycleNameColor);
el.btnNameColor.addEventListener("click", cycleNameColor);

el.statusChoiceButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.newBookStatus = btn.dataset.status === "Active" ? "Active" : "Up Next";
    el.statusChoiceButtons.forEach((b) =>
      b.classList.toggle("selected", b.dataset.status === state.newBookStatus)
    );
    el.btnSaveBook.textContent =
      state.newBookStatus === "Up Next" ? "[ Nominate Book ]" : "[ Save Book ]";
  });
});

el.ratingButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    state.selectedRating = Number(btn.dataset.rating);
    updateRatingButtons();
  });
});

el.loginForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = el.loginName.value.trim();
  const key = el.loginKey.value.trim();
  if (!name || !key) return;

  state.userName = name;
  state.key = key;

  try {
    await loadAllData();
    localStorage.setItem(STORAGE_NAME, name);
    localStorage.setItem(STORAGE_KEY, key);
    enterRoute();
  } catch (err) {
    state.key = "";
    showMessage(err.message, true);
  }
});

document.getElementById("btn-logout").addEventListener("click", () => {
  localStorage.removeItem(STORAGE_KEY);
  state.key = "";
  state.activeBookId = null;
  el.loginKey.value = "";
  showMessage("");
  showView("login");
});

document.getElementById("btn-nav-books").addEventListener("click", () => navigate("#/"));
document.getElementById("btn-back-books").addEventListener("click", () => navigate("#/"));

window.addEventListener("hashchange", () => {
  if (state.key) enterRoute();
});

document.getElementById("btn-refresh-books").addEventListener("click", async () => {
  try {
    await loadAllData();
  } catch (err) {
    showMessage(err.message, true);
  }
});

document.getElementById("btn-refresh-comments").addEventListener("click", async () => {
  try {
    await loadAllData();
    if (state.activeBookId) {
      markBookSeen(state.activeBookId);
    }
  } catch (err) {
    showMessage(err.message, true);
  }
});

// Add / Nominate Book Toggle & Submit
document.getElementById("btn-toggle-add-book").addEventListener("click", () => {
  navigate(currentRoute().view === "nominate" ? "#/" : "#/nominate");
});

document.getElementById("btn-cancel-add-book").addEventListener("click", () => navigate("#/"));

// Fill in the form from a link (Amazon, Goodreads, ...). The backend looks the book up;
// nothing is saved until the person checks the form and presses Nominate / Save.
function comparableTitle(title) {
  return String(title ?? "").toLowerCase().split(":")[0].replace(/[^a-z0-9]+/g, "");
}

function importBookFromLink() {
  runOnce("importBook", el.btnImportBook, async () => {
    const url = el.importBookUrl.value.trim();
    if (!url) {
      showMessage("Paste a link to the book first.", true);
      return;
    }

    try {
      const { book, found_by } = await apiRequest("importBook", { url });
      if (book.title) el.newBookTitle.value = book.title;
      if (book.author) el.newBookAuthor.value = book.author;
      if (book.total_pages) el.newBookPages.value = book.total_pages;
      if (book.description) el.newBookDescription.value = book.description;

      const parts = [
        found_by === "title"
          ? "Found a likely match by title. Double-check it's the right book."
          : found_by === "page_title"
            ? "Only found the title on that page."
            : "Got it! Check it over."
      ];
      const missing = [!book.author && "author", !book.total_pages && "page count"].filter(Boolean);
      if (missing.length) parts.push(`Please fill in the ${missing.join(" and ")}.`);
      const duplicate = state.books.find((b) => comparableTitle(b.title) === comparableTitle(book.title));
      if (duplicate) parts.push(`Heads up: "${duplicate.title}" is already on the list.`);
      parts.push(`Then press ${el.btnSaveBook.textContent.trim()}.`);
      showMessage(parts.join(" "));
    } catch (err) {
      showMessage(err.message, true);
    }
  });
}

el.btnImportBook.addEventListener("click", importBookFromLink);

// Enter in the link box fetches the book instead of submitting the whole form.
el.importBookUrl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    importBookFromLink();
  }
});

el.addBookForm.addEventListener("submit", (e) => {
  e.preventDefault();
  runOnce("addBook", el.btnSaveBook, async () => {
    const title = el.newBookTitle.value.trim();
    const author = el.newBookAuthor.value.trim();
    const total_pages = Number(el.newBookPages.value);
    const description = el.newBookDescription.value.trim();
    if (!title || !author) return;
    // Page count is required: the spoiler shield and final thoughts depend on the last page.
    if (!Number.isInteger(total_pages) || total_pages < 1) {
      showMessage("Please enter the book's total page count (a whole number, 1 or more).", true);
      return;
    }

    try {
      const res = await apiRequest("addBook", {
        title,
        author,
        total_pages,
        description,
        status: state.newBookStatus
      });
      state.books.push(normalizeBook(res.book));
      el.addBookForm.reset();
      redirect("#/");
      showMessage(
        state.newBookStatus === "Up Next"
          ? `Nominated "${title}" for the Up Next poll.`
          : `Added "${title}" to Active Books.`
      );
    } catch (err) {
      showMessage(err.message, true);
    }
  });
});

// Spoiler Page Filter + Sync Family Progress
el.pageFilterForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeBookId) return;

  const parsed = parseInt(el.currentPageInput.value.trim(), 10);
  const page = isNaN(parsed) ? 0 : Math.max(0, parsed);
  el.commentPage.value = page > 0 ? page : 1;

  state.progress[state.activeBookId] = page;
  localStorage.setItem(STORAGE_PROGRESS, JSON.stringify(state.progress));
  renderReadingView();

  await saveProgressEverywhere(state.activeBookId, page);
  renderReadingView();
});

// Sort Toggle
el.btnToggleSort.addEventListener("click", () => {
  state.sortNewestFirst = !state.sortNewestFirst;
  localStorage.setItem(STORAGE_SORT, String(state.sortNewestFirst));
  renderReadingView();
});

// Post Comment
el.commentForm.addEventListener("submit", (e) => {
  e.preventDefault();
  runOnce("addComment", el.commentForm.querySelector('[type="submit"]'), async () => {
    if (!state.activeBookId) return;

    const author_name = state.userName.trim();
    const page_number = parseInt(el.commentPage.value.trim(), 10);
    const comment_text = el.commentText.value.trim();

    if (!author_name || isNaN(page_number) || page_number < 1 || !comment_text) {
      showMessage("Please enter a valid page number (1 or higher) and a thought.", true);
      return;
    }

    try {
      const res = await apiRequest("addComment", {
        book_id: state.activeBookId,
        author_name,
        page_number,
        comment_text,
        parent_id: ""
      });

      state.comments.push(res.comment);

      const currentProgress = Number(state.progress[state.activeBookId] ?? 0);
      if (page_number > currentProgress) {
        await saveProgressEverywhere(state.activeBookId, page_number);
      }

      el.commentText.value = "";
      renderReadingView();
      showMessage(`Thought logged for page ${page_number}.`);
    } catch (err) {
      showMessage(err.message, true);
    }
  });
});

// Post / Update Review
el.reviewForm.addEventListener("submit", (e) => {
  e.preventDefault();
  runOnce("addReview", el.btnSubmitReview, async () => {
    if (!state.activeBookId) return;

    const author_name = state.userName.trim();
    const rating = state.selectedRating;
    const review_text = el.reviewText.value.trim();

    if (!author_name || rating === null || rating === undefined || rating < 0 || rating > 5) {
      showMessage("Please select a star rating from 0* to ***** before saving.", true);
      return;
    }

    try {
      const res = await apiRequest("addReview", {
        book_id: state.activeBookId,
        author_name,
        rating,
        review_text
      });

      const idx = state.reviews.findIndex(
        (r) => String(r.book_id) === String(state.activeBookId) && sameName(r.author_name, author_name)
      );
      if (idx !== -1) {
        state.reviews[idx] = res.review;
      } else {
        state.reviews.push(res.review);
      }

      renderReadingView();
      showMessage(`Review (${formatStars(rating)}) saved!`);
    } catch (err) {
      showMessage(err.message, true);
    }
  });
});

// --- Boot ---
(async function init() {
  applyNameColor();
  document.getElementById("env-badge").classList.toggle("hidden", !IS_LOCAL);

  if (state.userName) {
    el.loginName.value = state.userName;
  }

  if (state.key) {
    try {
      await loadAllData();
      enterRoute();
    } catch (err) {
      showView("login");
      showMessage(err.message, true);
    }
  } else {
    showView("login");
  }
})();