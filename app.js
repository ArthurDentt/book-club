// ============================================================
// CONFIGURATION: Paste your Google Apps Script Web App URL here
// ============================================================
const API_URL = "https://script.google.com/macros/s/AKfycbzmRVz-AlJRc8M9n0jZllyoxurK5Wyd2Rr7SpaM6OvKWNPrFusyeZ93isCoR5Fh68GcXg/exec";

// LocalStorage Keys
const STORAGE_KEY = "fbc_access_key";
const STORAGE_NAME = "fbc_user_name";
const STORAGE_COLOR = "fbc_name_color";
const STORAGE_PROGRESS = "fbc_page_progress";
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
  activeBookId: null,
  selectedRating: null,
  sortNewestFirst: localStorage.getItem(STORAGE_SORT) !== "false",
  progress: JSON.parse(localStorage.getItem(STORAGE_PROGRESS) || "{}")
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
  bookList: document.getElementById("book-list"),
  addBookForm: document.getElementById("add-book-form"),
  newBookTitle: document.getElementById("new-book-title"),
  newBookAuthor: document.getElementById("new-book-author"),
  newBookPages: document.getElementById("new-book-pages"),

  readingView: document.getElementById("reading-view"),
  activeBookTitle: document.getElementById("active-book-title"),
  activeBookMeta: document.getElementById("active-book-meta"),
  reviewsList: document.getElementById("reviews-list"),
  pageFilterForm: document.getElementById("page-filter-form"),
  currentPageInput: document.getElementById("current-page-input"),
  spoilerStatus: document.getElementById("spoiler-status"),
  btnToggleSort: document.getElementById("btn-toggle-sort"),

  commentForm: document.getElementById("comment-form"),
  commentAuthorDisplay: document.getElementById("comment-author-display"),
  commentPage: document.getElementById("comment-page"),
  commentText: document.getElementById("comment-text"),
  commentsFeed: document.getElementById("comments-feed"),

  reviewForm: document.getElementById("review-form"),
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

function enforceIntegerInput(inputEl) {
  inputEl.addEventListener("input", () => {
    inputEl.value = inputEl.value.replace(/[^0-9]/g, "");
  });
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

function cycleNameColor() {
  const currentIdx = NAME_COLORS.indexOf(state.nameColor);
  const nextIdx = (currentIdx + 1) % NAME_COLORS.length;
  state.nameColor = NAME_COLORS[nextIdx];
  localStorage.setItem(STORAGE_COLOR, state.nameColor);
  applyNameColor();
}

function updateRatingButtons() {
  el.ratingButtons.forEach((btn) => {
    const val = Number(btn.dataset.rating);
    btn.classList.toggle("selected", state.selectedRating === val);
  });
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
  state.books = data.books || [];
  state.comments = data.comments || [];
  state.reviews = data.reviews || [];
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
  const currentPage = Number(state.progress[state.activeBookId] ?? 0);
  el.commentPage.value = currentPage > 0 ? currentPage : 1;

  // Pre-select existing rating if the user already reviewed this book
  const existingReview = state.reviews.find(
    (r) =>
      String(r.book_id) === state.activeBookId &&
      String(r.author_name).trim().toLowerCase() === String(state.userName).trim().toLowerCase()
  );
  state.selectedRating = existingReview ? Number(existingReview.rating) : null;

  showView("reading");
  renderReadingView();
}

// --- Render Reviews ---
function renderReviews(bookId) {
  const bookReviews = state.reviews.filter((r) => String(r.book_id) === String(bookId));
  el.reviewsList.innerHTML = "";

  if (bookReviews.length === 0) {
    el.reviewsList.innerHTML = `<span class="dim">none yet</span>`;
  } else {
    bookReviews.forEach((r) => {
      const validColor = NAME_COLORS.includes(r.name_color) ? r.name_color : "";
      const nameClass = validColor ? `bold name-${validColor}` : "bold glow-white";
      const ratingNum = Math.max(0, Math.min(5, Number(r.rating) || 0));
      const stars = ratingNum === 0 ? ":(" : "*".repeat(ratingNum);

      const badge = document.createElement("span");
      badge.className = "review-badge";
      badge.innerHTML = `[<span class="${nameClass}">${escapeHtml(r.author_name)}</span>: <span class="glow-gold bold">${stars}</span>]`;
      el.reviewsList.appendChild(badge);
    });
  }

  const userReview = bookReviews.find(
    (r) => String(r.author_name).trim().toLowerCase() === String(state.userName).trim().toLowerCase()
  );
  el.btnSubmitReview.textContent = userReview ? "[ Update Review ]" : "[ Save Review ]";
  updateRatingButtons();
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
  el.commentAuthorDisplay.textContent = `@${state.userName || "Reader"}`;
  el.reviewAuthorDisplay.textContent = `@${state.userName || "Reader"}`;
  applyNameColor();

  renderReviews(book.book_id);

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
      ? "Set \"Show Comments Up To\" above to unlock thoughts!"
      : "No thoughts posted up to this page yet. Be the first!";
    el.commentsFeed.innerHTML = `<p class="dim">&gt; ${hint}</p>`;
    return;
  }

  visible.forEach((c) => {
    const validColor = NAME_COLORS.includes(c.name_color) ? c.name_color : "";
    const authorClass = validColor ? `comment-author name-${validColor}` : "comment-author";

    const card = document.createElement("article");
    card.className = "comment-card";
    card.innerHTML = `
      <div class="comment-header">
        <span class="comment-page">[p. ${escapeHtml(c.page_number)}]</span>
        <span class="${authorClass}">@${escapeHtml(c.author_name)}</span>
        <span class="dim">${escapeHtml(formatDate(c.timestamp))}</span>
      </div>
      <div class="comment-body">${escapeHtml(c.comment_text)}</div>
    `;
    el.commentsFeed.appendChild(card);
  });
}

// --- Event Listeners ---
enforceIntegerInput(el.commentPage);
enforceIntegerInput(el.currentPageInput);

el.navUser.addEventListener("click", cycleNameColor);
el.btnNameColor.addEventListener("click", cycleNameColor);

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

  const parsed = parseInt(el.currentPageInput.value.trim(), 10);
  const page = isNaN(parsed) ? 0 : Math.max(0, parsed);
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
      name_color: state.nameColor
    });

    state.comments.push(res.comment);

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

// Post / Update Review
el.reviewForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeBookId) return;

  const author_name = state.userName.trim();
  const rating = state.selectedRating;

  if (!author_name || rating === null || rating === undefined || rating < 0 || rating > 5) {
    showMessage("Please select a star rating from 0* to ***** before saving.", true);
    return;
  }

  try {
    const res = await apiRequest("addReview", {
      book_id: state.activeBookId,
      author_name,
      rating,
      name_color: state.nameColor
    });

    const idx = state.reviews.findIndex(
      (r) =>
        String(r.book_id) === String(state.activeBookId) &&
        String(r.author_name).trim().toLowerCase() === author_name.toLowerCase()
    );
    if (idx !== -1) {
      state.reviews[idx] = res.review;
    } else {
      state.reviews.push(res.review);
    }

    renderReadingView();
    const label = rating === 0 ? "0*" : "*".repeat(rating);
    showMessage(`Review (${label}) saved!`);
  } catch (err) {
    showMessage(err.message, true);
  }
});

// --- Boot ---
(async function init() {
  applyNameColor();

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