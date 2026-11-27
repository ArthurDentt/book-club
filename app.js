// ============================================================
// CONFIGURATION: Paste your Google Apps Script Web App URL here
// ============================================================
const API_URL = "https://script.google.com/macros/s/AKfycbzmRVz-AlJRc8M9n0jZllyoxurK5Wyd2Rr7SpaM6OvKWNPrFusyeZ93isCoR5Fh68GcXg/exec";

// LocalStorage Keys
const STORAGE_KEY = "fbc_access_key";
const STORAGE_NAME = "fbc_user_name";
const STORAGE_PROGRESS = "fbc_page_progress";
const STORAGE_SORT = "fbc_sort_newest";

// App State
const state = {
  key: localStorage.getItem(STORAGE_KEY) || "",
  userName: localStorage.getItem(STORAGE_NAME) || "",
  books: [],
  comments: [],
  activeBookId: null,
  sortNewestFirst: localStorage.getItem(STORAGE_SORT) !== "false",
  progress: JSON.parse(localStorage.getItem(STORAGE_PROGRESS) || "{}")
};

// DOM Elements
const el = {
  spinner: document.getElementById("status-spinner"),
  topNav: document.getElementById("top-nav"),
  navUser: document.getElementById("nav-user"),
  globalMsg: document.getElementById("global-msg"),

  loginView: document.getElementById("login-view"),
  loginForm: document.getElementById("login-form"),
  loginName: document.getElementById("login-name"),
  loginKey: document.getElementById("login-key"),

  booksView: document.getElementById("books-view"),
  bookList: document.getElementById("book-list"),
  addBookForm: document.getElementById("add-book-form"),
  newBookTitle: document.getElementById("new-book-title"),
  newBookAuthor: document.getElementById("new-book-author"),
  newBookPages: document.getElementById("new-book-pages"),

  readingView: document.getElementById("reading-view"),
  activeBookTitle: document.getElementById("active-book-title"),
  activeBookMeta: document.getElementById("active-book-meta"),
  pageFilterForm: document.getElementById("page-filter-form"),
  currentPageInput: document.getElementById("current-page-input"),
  spoilerStatus: document.getElementById("spoiler-status"),
  btnToggleSort: document.getElementById("btn-toggle-sort"),

  commentForm: document.getElementById("comment-form"),
  commentAuthor: document.getElementById("comment-author"),
  commentPage: document.getElementById("comment-page"),
  commentText: document.getElementById("comment-text"),
  commentsFeed: document.getElementById("comments-feed")
};

// --- Helpers ---
let spinnerInterval = null;
function setLoading(isLoading) {
  if (isLoading) {
    const frames = ["|", "/", "-", "\\"];
    let i = 0;
    el.spinner.classList.remove("hidden");
    el.spinner.textContent = `[${frames[0]}]`;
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

// --- API Communication ---
async function apiRequest(action, data = {}) {
  if (!API_URL || API_URL.includes("PASTE_YOUR")) {
    throw new Error("API_URL is not configured yet in app.js.");
  }

  setLoading(true);
  showMessage("");

  try {
    // Using text/plain avoids browser CORS preflight errors with Google Apps Script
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
    el.navUser.textContent = `@${state.userName || "Reader"}`;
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
  state.books = data.books || [];
  state.comments = data.comments || [];
  renderBooks();
  if (state.activeBookId) {
    renderReadingView();
  }
}

// --- Render Books ---
function renderBooks() {
  el.bookList.innerHTML = "";

  if (state.books.length === 0) {
    el.bookList.innerHTML = `<li class="dim">&gt; No books found. Click [ + Add Book ] to start!</li>`;
    return;
  }

  state.books.forEach((book) => {
    const commentCount = state.comments.filter((c) => String(c.book_id) === String(book.book_id)).length;
    const savedPage = state.progress[book.book_id] || 0;

    const li = document.createElement("li");
    li.className = "book-item";
    li.innerHTML = `
      <div>
        <button class="cmd-btn book-title-btn" data-book-id="${escapeHtml(book.book_id)}">
          * ${escapeHtml(book.title)}
        </button>
        <div class="dim">
          by ${escapeHtml(book.author)}
          ${book.total_pages ? `| ${escapeHtml(book.total_pages)} pages` : ""}
          | Status: ${escapeHtml(book.status || "Active")}
        </div>
      </div>
      <div class="dim">
        ${savedPage > 0 ? `<span class="glow-gold">p.${savedPage}</span> | ` : ""}
        ${commentCount} thought${commentCount === 1 ? "" : "s"}
      </div>
    `;

    li.querySelector(".book-title-btn").addEventListener("click", () => {
      openBook(book.book_id);
    });

    el.bookList.appendChild(li);
  });
}

function openBook(bookId) {
  state.activeBookId = String(bookId);
  showView("reading");
  renderReadingView();
}

// --- Render Reading / Spoiler-Shield View ---
function renderReadingView() {
  const book = state.books.find((b) => String(b.book_id) === String(state.activeBookId));
  if (!book) {
    showView("books");
    return;
  }

  el.activeBookTitle.textContent = `--- ${book.title} ---`;
  el.activeBookMeta.textContent = `by ${book.author}${book.total_pages ? ` (${book.total_pages} pages)` : ""}`;

  const currentPage = Number(state.progress[book.book_id] ?? 0);
  el.currentPageInput.value = currentPage;
  el.commentAuthor.value = state.userName;
  if (!el.commentPage.value) {
    el.commentPage.value = currentPage > 0 ? currentPage : 1;
  }

  el.btnToggleSort.textContent = state.sortNewestFirst
    ? "[ Sort: Latest Page First ]"
    : "[ Sort: Page 1 -> End ]";

  const bookComments = state.comments.filter((c) => String(c.book_id) === String(book.book_id));
  const visible = bookComments.filter((c) => Number(c.page_number) <= currentPage);
  const hiddenCount = bookComments.length - visible.length;

  el.spoilerStatus.textContent = `> Showing ${visible.length} thought${visible.length === 1 ? "" : "s"} up to page ${currentPage}. (${hiddenCount} future thought${hiddenCount === 1 ? "" : "s"} hidden)`;

  visible.sort((a, b) => {
    const pageDiff = state.sortNewestFirst
      ? Number(b.page_number) - Number(a.page_number)
      : Number(a.page_number) - Number(b.page_number);
    if (pageDiff !== 0) return pageDiff;
    return new Date(b.timestamp) - new Date(a.timestamp);
  });

  el.commentsFeed.innerHTML = "";

  if (visible.length === 0) {
    const hint = currentPage === 0
      ? "Set your Current Page Progress above to unlock thoughts!"
      : "No thoughts posted up to this page yet. Be the first!";
    el.commentsFeed.innerHTML = `<p class="dim">&gt; ${hint}</p>`;
    return;
  }

  visible.forEach((c) => {
    const card = document.createElement("article");
    card.className = "comment-card";
    card.innerHTML = `
      <div class="comment-header">
        <span class="comment-page">[p. ${escapeHtml(c.page_number)}]</span>
        <span class="comment-author">@${escapeHtml(c.author_name)}</span>
        <span class="dim">${escapeHtml(formatDate(c.timestamp))}</span>
      </div>
      <div class="comment-body">${escapeHtml(c.comment_text)}</div>
    `;
    el.commentsFeed.appendChild(card);
  });
}

// --- Event Listeners ---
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
    showView("books");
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

document.getElementById("btn-nav-books").addEventListener("click", () => {
  state.activeBookId = null;
  renderBooks();
  showView("books");
});

document.getElementById("btn-back-books").addEventListener("click", () => {
  state.activeBookId = null;
  renderBooks();
  showView("books");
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
  } catch (err) {
    showMessage(err.message, true);
  }
});

// Add Book Toggle & Submit
document.getElementById("btn-toggle-add-book").addEventListener("click", () => {
  el.addBookForm.classList.toggle("hidden");
});

document.getElementById("btn-cancel-add-book").addEventListener("click", () => {
  el.addBookForm.classList.add("hidden");
});

el.addBookForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const title = el.newBookTitle.value.trim();
  const author = el.newBookAuthor.value.trim();
  const total_pages = Number(el.newBookPages.value) || 0;
  if (!title || !author) return;

  try {
    const res = await apiRequest("addBook", { title, author, total_pages });
    state.books.push(res.book);
    el.addBookForm.reset();
    el.addBookForm.classList.add("hidden");
    renderBooks();
    showMessage(`Added "${title}" to the library.`);
  } catch (err) {
    showMessage(err.message, true);
  }
});

// Spoiler Page Filter
el.pageFilterForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!state.activeBookId) return;

  const page = Math.max(0, Number(el.currentPageInput.value) || 0);
  state.progress[state.activeBookId] = page;
  localStorage.setItem(STORAGE_PROGRESS, JSON.stringify(state.progress));
  el.commentPage.value = page > 0 ? page : 1;
  renderReadingView();
});

// Sort Toggle
el.btnToggleSort.addEventListener("click", () => {
  state.sortNewestFirst = !state.sortNewestFirst;
  localStorage.setItem(STORAGE_SORT, String(state.sortNewestFirst));
  renderReadingView();
});

// Post Comment
el.commentForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeBookId) return;

  const author_name = el.commentAuthor.value.trim();
  const page_number = Number(el.commentPage.value);
  const comment_text = el.commentText.value.trim();

  if (!author_name || !page_number || !comment_text) return;

  try {
    const res = await apiRequest("addComment", {
      book_id: state.activeBookId,
      author_name,
      page_number,
      comment_text
    });

    state.comments.push(res.comment);
    state.userName = author_name;
    localStorage.setItem(STORAGE_NAME, author_name);

    // Ensure user can immediately see the comment they just posted
    const currentProgress = Number(state.progress[state.activeBookId] ?? 0);
    if (page_number > currentProgress) {
      state.progress[state.activeBookId] = page_number;
      localStorage.setItem(STORAGE_PROGRESS, JSON.stringify(state.progress));
    }

    el.commentText.value = "";
    renderReadingView();
    showMessage(`Thought logged for page ${page_number}.`);
  } catch (err) {
    showMessage(err.message, true);
  }
});

// --- Boot ---
(async function init() {
  if (state.userName) {
    el.loginName.value = state.userName;
  }

  if (state.key) {
    try {
      await loadAllData();
      showView("books");
    } catch (err) {
      showView("login");
      showMessage(err.message, true);
    }
  } else {
    showView("login");
  }
})();