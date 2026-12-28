const { test, describe, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp, ACCESS_KEY } = require("./helpers");

const OLD = "2026-11-01T00:00:00.000Z";

function seed() {
  return {
    books: [
      { book_id: "b1", title: "Dune", author: "Frank Herbert", total_pages: 400, status: "Active" },
      { book_id: "b2", title: "Emma", author: "Jane Austen", total_pages: 300, status: "completed " },
      { book_id: "b3", title: "Ulysses", author: "James Joyce", total_pages: 700, status: "up next" },
      { book_id: "b4", title: "Beloved", author: "Toni Morrison", total_pages: 320, status: "Up Next" }
    ],
    comments: [
      { comment_id: "c1", book_id: "b1", author_name: "Alex", page_number: 50, comment_text: "early thoughts", timestamp: OLD, parent_id: "" },
      { comment_id: "c2", book_id: "b1", author_name: "Alex", page_number: 200, comment_text: "big twist", timestamp: OLD, parent_id: "" },
      { comment_id: "c3", book_id: "b1", author_name: "Kyle", page_number: 40, comment_text: "my own note", timestamp: "2026-11-25T00:00:00.000Z", parent_id: "" },
      { comment_id: "c4", book_id: "b1", author_name: "Sam", page_number: 20, comment_text: "fresh comment", timestamp: "2026-11-20T00:00:00.000Z", parent_id: "" }
    ],
    progress: [{ book_id: "b1", author_name: "Kyle", current_page: 100 }],
    votes: [
      { book_id: "b4", author_name: "Alex" },
      { book_id: "b4", author_name: "Sam" }
    ],
    people: [
      { author_name: "Alex", name_color: "red" },
      { author_name: "Kyle", name_color: "yellow" },
      { author_name: "Sam", name_color: "blue" }
    ]
  };
}

let app;
afterEach(() => app?.close());

const isHidden = (el) => el.classList.contains("hidden");
const listText = (id) => app.$(`#${id}`).textContent;

describe("login", () => {
  test("shows the login screen when there is no saved key", async () => {
    app = await loadApp({ loggedIn: false, seed: seed() });
    assert.ok(!isHidden(app.$("#login-view")));
    assert.ok(isHidden(app.$("#books-view")));
  });

  test("with a saved key, the login screen doesn't flash up while the data loads", async () => {
    let win;
    let loginShownDuringLoad;
    app = await loadApp({
      seed: seed(),
      url: "https://book-club.test/#/book/b1",
      setup: (w) => (win = w),
      handlers: {
        fetchData: () => {
          loginShownDuringLoad = !win.document.getElementById("login-view").classList.contains("hidden");
          return seed();
        }
      }
    });
    assert.equal(loginShownDuringLoad, false);
    assert.ok(!isHidden(app.$("#reading-view")));
  });

  test("a saved key that no longer works shows the login screen", async () => {
    app = await loadApp({ seed: seed(), storage: { fbc_access_key: "old-key" } });
    assert.ok(!isHidden(app.$("#login-view")));
    assert.match(app.$("#global-msg").textContent, /Invalid access key/);
  });

  test("rejects a wrong key and does not save it", async () => {
    app = await loadApp({ loggedIn: false, seed: seed() });
    app.$("#login-name").value = "Kyle";
    app.$("#login-key").value = "nope";
    app.submit(app.$("#login-form"));
    await app.settle();

    assert.ok(!isHidden(app.$("#login-view")));
    assert.match(app.$("#global-msg").textContent, /Invalid access key/);
    assert.equal(app.window.localStorage.getItem("fbc_access_key"), null);
  });

  test("accepts the right key, saves it and shows the library", async () => {
    app = await loadApp({ loggedIn: false, seed: seed() });
    app.$("#login-name").value = "Kyle";
    app.$("#login-key").value = ACCESS_KEY;
    app.submit(app.$("#login-form"));
    await app.settle();

    assert.ok(!isHidden(app.$("#books-view")));
    assert.equal(app.window.localStorage.getItem("fbc_access_key"), ACCESS_KEY);
    assert.equal(app.window.localStorage.getItem("fbc_user_name"), "Kyle");
  });
});

describe("library", () => {
  test("puts books in the right list even with messy status values", async () => {
    app = await loadApp({ seed: seed() });
    assert.match(listText("active-book-list"), /Dune/);
    assert.match(listText("completed-book-list"), /Emma/);
    assert.ok(!isHidden(app.$("#completed-section")));
    assert.match(listText("up-next-list"), /Ulysses/);
  });

  test("treats a blank or unknown status as Active instead of hiding the book", async () => {
    const s = seed();
    s.books.push({ book_id: "b5", title: "Mystery", author: "X", status: "" });
    s.books.push({ book_id: "b6", title: "Typo", author: "Y", status: "actve" });
    app = await loadApp({ seed: s });
    assert.match(listText("active-book-list"), /Mystery/);
    assert.match(listText("active-book-list"), /Typo/);
  });

  test("sorts the Up Next poll by vote count", async () => {
    app = await loadApp({ seed: seed() });
    const titles = app.$$("#up-next-list .book-title-btn").map((b) => b.textContent.trim());
    assert.deepEqual(titles, ["? Beloved", "? Ulysses"]);
  });

  test("voting toggles on and off", async () => {
    app = await loadApp({ seed: seed() });
    const voteFor = (title) =>
      app.$$("#up-next-list .book-item").find((li) => li.textContent.includes(title)).querySelector(".vote-btn");

    voteFor("Ulysses").click();
    await app.settle();
    assert.match(voteFor("Ulysses").textContent, /Voted/);
    assert.equal(app.backend.db.votes.filter((v) => v.book_id === "b3").length, 1);

    voteFor("Ulysses").click();
    await app.settle();
    assert.match(voteFor("Ulysses").textContent, /\+ Vote/);
    assert.equal(app.backend.db.votes.filter((v) => v.book_id === "b3").length, 0);
  });

  test("double-clicking vote only sends one request", async () => {
    app = await loadApp({ seed: seed() });
    const btn = app.$$("#up-next-list .vote-btn")[1];
    btn.click();
    btn.click();
    assert.equal(btn.disabled, true);
    await app.settle();
    assert.equal(app.callsTo("toggleVote").length, 1);
  });

  test("nominating a book adds it to the poll", async () => {
    app = await loadApp({ seed: seed() });
    app.$("#new-book-title").value = "Middlemarch";
    app.$("#new-book-author").value = "George Eliot";
    app.$("#new-book-pages").value = "880";
    app.submit(app.$("#add-book-form"));
    app.submit(app.$("#add-book-form"));
    await app.settle();

    assert.match(listText("up-next-list"), /Middlemarch/);
    assert.equal(app.callsTo("addBook").length, 1);
  });

  test("the page count field is required in the form", async () => {
    app = await loadApp({ seed: seed() });
    assert.ok(app.$("#new-book-pages").required);
  });

  for (const pages of ["", "0", "-5", "12.5"]) {
    test(`won't add a book with page count ${JSON.stringify(pages)}`, async () => {
      app = await loadApp({ seed: seed() });
      app.$("#new-book-title").value = "Middlemarch";
      app.$("#new-book-author").value = "George Eliot";
      app.$("#new-book-pages").value = pages;
      app.submit(app.$("#add-book-form"));
      await app.settle();

      assert.equal(app.callsTo("addBook").length, 0);
      assert.doesNotMatch(listText("up-next-list"), /Middlemarch/);
      assert.match(app.$("#global-msg").textContent, /total page count/);
    });
  }

  test("marking a book completed moves it to the Completed list", async () => {
    app = await loadApp({ seed: seed() });
    app.$("#active-book-list .btn-toggle-status").click();
    await app.settle();
    assert.match(listText("completed-book-list"), /Dune/);
    assert.equal(app.backend.db.books.find((b) => b.book_id === "b1").status, "Completed");
  });

  test("reopening a completed book moves it back to Currently Reading", async () => {
    app = await loadApp({ seed: seed() });
    app.$("#completed-book-list .btn-toggle-status").click();
    await app.settle();
    assert.match(listText("active-book-list"), /Emma/);
    assert.equal(app.backend.db.books.find((b) => b.book_id === "b2").status, "Active");
  });

  test("Start Reading moves a nominated book to Currently Reading", async () => {
    app = await loadApp({ seed: seed() });
    app.$$("#up-next-list .book-item").find((li) => li.textContent.includes("Ulysses")).querySelector(".btn-start-reading").click();
    await app.settle();
    assert.match(listText("active-book-list"), /Ulysses/);
    assert.doesNotMatch(listText("up-next-list"), /Ulysses/);
    assert.equal(app.backend.db.books.find((b) => b.book_id === "b3").status, "Active");
  });

  test("buttons act on the reloaded book after a refresh", async () => {
    app = await loadApp({ seed: seed() });
    app.$("#btn-refresh-books").click();
    await app.settle();
    app.$("#active-book-list .btn-toggle-status").click();
    await app.settle();
    assert.equal(app.state.books.find((b) => b.book_id === "b1").status, "Completed");
    assert.match(listText("completed-book-list"), /Dune/);
  });
});

describe("page address (routing)", () => {
  const hash = () => app.window.location.hash;
  const onBookPage = () => !isHidden(app.$("#reading-view")) && isHidden(app.$("#books-view"));
  const onBookList = () => !isHidden(app.$("#books-view")) && isHidden(app.$("#reading-view"));
  // Back/forward and typing a new address arrive as a hashchange event, after the current task.
  const nextHashChange = () => new Promise((r) => app.window.addEventListener("hashchange", r, { once: true }));

  test("opening a book puts it in the address, and Back returns to the list", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    assert.equal(hash(), "#/book/b1");
    assert.ok(onBookPage());

    const changed = nextHashChange();
    app.window.history.back();
    await changed;
    assert.ok(onBookList());
    assert.equal(app.state.activeBookId, null);
  });

  test("a link to a book opens it straight away (and so does refreshing)", async () => {
    app = await loadApp({ seed: seed(), url: "https://book-club.test/#/book/b1" });
    assert.ok(onBookPage());
    assert.match(app.$("#active-book-title").textContent, /Dune/);
    assert.ok(app.commentCard("early thoughts"));
  });

  test("a link to a book that isn't there shows the list and says so", async () => {
    app = await loadApp({ seed: seed(), url: "https://book-club.test/#/book/nope" });
    assert.ok(onBookList());
    assert.equal(hash(), "#/");
    assert.match(app.$("#global-msg").textContent, /wasn't found/);
  });

  test("changing the address switches books", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    const changed = nextHashChange();
    app.window.location.hash = "#/book/b4";
    await changed;
    assert.match(app.$("#active-book-title").textContent, /Beloved/);
  });

  test("[ <- Books ] goes to the list and marks the book seen", async () => {
    app = await loadApp({
      seed: seed(),
      storage: { fbc_last_seen: { b1: "2026-11-10T00:00:00.000Z" }, fbc_last_seen_page: { b1: 60 } }
    });
    app.openBook("Dune");
    app.$("#btn-back-books").click();
    assert.equal(hash(), "#/");
    assert.ok(onBookList());
    assert.doesNotMatch(listText("active-book-list"), /NEW/);
  });

  test("a book link opened while signed out shows that book after signing in", async () => {
    app = await loadApp({ loggedIn: false, seed: seed(), url: "https://book-club.test/#/book/b1" });
    assert.ok(!isHidden(app.$("#login-view")));
    app.$("#login-name").value = "Kyle";
    app.$("#login-key").value = ACCESS_KEY;
    app.submit(app.$("#login-form"));
    await app.settle();
    assert.ok(onBookPage());
  });

  test("the add/nominate form has its own address", async () => {
    app = await loadApp({ seed: seed() });
    assert.ok(isHidden(app.$("#add-book-form")));
    app.$("#btn-toggle-add-book").click();
    assert.equal(hash(), "#/nominate");
    assert.ok(!isHidden(app.$("#add-book-form")));

    app.$("#btn-cancel-add-book").click();
    assert.equal(hash(), "#/");
    assert.ok(isHidden(app.$("#add-book-form")));
  });

  test("after nominating, the form closes and Back doesn't reopen it", async () => {
    app = await loadApp({ seed: seed(), url: "https://book-club.test/#/" });
    app.$("#btn-toggle-add-book").click();
    app.$("#new-book-title").value = "Middlemarch";
    app.$("#new-book-author").value = "George Eliot";
    app.$("#new-book-pages").value = "880";
    app.submit(app.$("#add-book-form"));
    await app.settle();
    assert.equal(hash(), "#/");
    assert.ok(isHidden(app.$("#add-book-form")));
    assert.equal(app.window.history.length, 2);
  });
});

describe("spoiler shield & progress", () => {
  test("only shows comments up to your current page", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    assert.ok(app.commentCard("early thoughts"));
    assert.equal(app.commentCard("big twist"), undefined);
    assert.match(app.$("#spoiler-status").textContent, /1 future thought hidden/);
  });

  test("loads your progress from the server, overriding this browser's copy", async () => {
    app = await loadApp({ seed: seed(), storage: { fbc_page_progress: { b1: 10 } } });
    assert.equal(app.state.progress.b1, 100);
    assert.equal(JSON.parse(app.window.localStorage.getItem("fbc_page_progress")).b1, 100);
  });

  test("keeps local progress for books the server has no entry for", async () => {
    app = await loadApp({ seed: seed(), storage: { fbc_page_progress: { b3: 33 } } });
    assert.equal(app.state.progress.b3, 33);
  });

  test("setting your page reveals comments and syncs to the server", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$("#current-page-input").value = "250";
    app.submit(app.$("#page-filter-form"));
    await app.settle();

    assert.ok(app.commentCard("big twist"));
    const saved = app.backend.db.progress.find((p) => p.book_id === "b1" && p.author_name === "Kyle");
    assert.equal(saved.current_page, 250);
  });

  test("posting past your current page advances your progress", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$("#comment-page").value = "250";
    app.$("#comment-text").value = "wow";
    app.submit(app.$("#comment-form"));
    await app.settle();

    assert.equal(app.state.progress.b1, 250);
    assert.ok(app.commentCard("wow"));
    assert.ok(app.commentCard("big twist"));
  });

  test("double-submitting a comment only posts once", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$("#comment-text").value = "once please";
    app.submit(app.$("#comment-form"));
    app.submit(app.$("#comment-form"));
    await app.settle();

    assert.equal(app.callsTo("addComment").length, 1);
    assert.equal(app.$$("#comments-feed .comment-body").filter((b) => b.textContent.includes("once please")).length, 1);
  });
});

describe("NEW badges", () => {
  const isNew = (text) => app.commentCard(text).querySelector(".new-badge") !== null;

  test("nothing is NEW the first time you open a book", async () => {
    app = await loadApp({ seed: seed() });
    assert.doesNotMatch(listText("active-book-list"), /NEW/);
    app.openBook("Dune");
    assert.equal(app.$$("#comments-feed .new-badge").length, 0);
  });

  test("flags comments posted since your last visit", async () => {
    app = await loadApp({
      seed: seed(),
      storage: { fbc_last_seen: { b1: "2026-11-10T00:00:00.000Z" }, fbc_last_seen_page: { b1: 60 } }
    });
    assert.match(listText("active-book-list"), /\[1 NEW\]/);
    app.openBook("Dune");
    assert.ok(isNew("fresh comment"));
    assert.ok(!isNew("early thoughts"));
  });

  test("flags older comments that were past your page on your last visit", async () => {
    app = await loadApp({
      seed: seed(),
      storage: { fbc_last_seen: { b1: "2026-11-10T00:00:00.000Z" }, fbc_last_seen_page: { b1: 30 } }
    });
    assert.match(listText("active-book-list"), /\[2 NEW\]/);
    app.openBook("Dune");
    assert.ok(isNew("early thoughts"));
    assert.ok(isNew("fresh comment"));
  });

  test("never flags your own comments", async () => {
    app = await loadApp({
      seed: seed(),
      storage: { fbc_last_seen: { b1: "2026-11-10T00:00:00.000Z" }, fbc_last_seen_page: { b1: 0 } }
    });
    app.openBook("Dune");
    assert.ok(!isNew("my own note"));
  });

  test("falls back to time-only for visits saved before page tracking existed", async () => {
    app = await loadApp({ seed: seed(), storage: { fbc_last_seen: { b1: "2026-11-10T00:00:00.000Z" } } });
    app.openBook("Dune");
    assert.ok(isNew("fresh comment"));
    assert.ok(!isNew("early thoughts"));
  });

  test("opening a book records the page you had reached", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    assert.equal(JSON.parse(app.window.localStorage.getItem("fbc_last_seen_page")).b1, 100);
  });
});

describe("comments", () => {
  test("only your own comments have edit/delete", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    assert.ok(app.commentCard("my own note").querySelector(".btn-delete"));
    assert.equal(app.commentCard("early thoughts").querySelector(".btn-delete"), null);
  });

  test("deleting asks for confirmation, then removes the comment", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.commentCard("my own note").querySelector(".btn-delete").click();
    app.commentCard("my own note").querySelector(".btn-confirm-delete").click();
    await app.settle();

    assert.equal(app.commentCard("my own note"), undefined);
    assert.equal(app.backend.db.comments.find((c) => c.comment_id === "c3"), undefined);
  });

  describe("deleted comments with replies", () => {
    const withReplies = (...extra) => {
      const s = seed();
      s.comments.push(
        { comment_id: "c5", book_id: "b1", author_name: "Sam", page_number: 40, comment_text: "reply to Kyle", timestamp: OLD, parent_id: "c3" },
        ...extra
      );
      return s;
    };
    const deleteMine = async (text) => {
      app.commentCard(text).querySelector(".btn-delete").click();
      app.commentCard(text).querySelector(".btn-confirm-delete").click();
      await app.settle();
    };

    test("stay as [deleted] so the thread still reads", async () => {
      app = await loadApp({ seed: withReplies() });
      app.openBook("Dune");
      await deleteMine("my own note");

      const placeholder = app.commentCard("[deleted]");
      assert.ok(placeholder);
      assert.doesNotMatch(placeholder.textContent, /Kyle/);
      assert.equal(placeholder.querySelector("button"), null, "no reactions, reply, edit or delete");
      const reply = app.commentCard("reply to Kyle");
      assert.ok(reply.classList.contains("comment-reply"));
      assert.ok(reply.closest(".comment-thread").contains(placeholder));
    });

    test("don't count as thoughts or NEW", async () => {
      app = await loadApp({
        seed: withReplies({ comment_id: "c6", book_id: "b1", author_name: "", page_number: 30, comment_text: "", timestamp: OLD, parent_id: "" }),
        storage: { fbc_last_seen: { b1: "2026-01-01T00:00:00.000Z" }, fbc_last_seen_page: { b1: 0 } }
      });
      // Dune has 5 comments besides the placeholder; 3 are someone else's within your page 100.
      assert.match(app.$("#active-book-list").textContent, /5 thoughts/);
      assert.match(app.$("#active-book-list").textContent, /\[3 NEW\]/);
      app.openBook("Dune");
      assert.match(app.$("#spoiler-status").textContent, /Showing 4 thoughts up to page 100\. \(1 future thought hidden\)/);
      assert.equal(app.commentCard("[deleted]"), undefined, "c6 has no replies, so it isn't shown");
    });

    test("aren't shown until one of their replies is", async () => {
      app = await loadApp({
        seed: withReplies(
          { comment_id: "c6", book_id: "b1", author_name: "", page_number: 60, comment_text: "", timestamp: OLD, parent_id: "" },
          { comment_id: "c7", book_id: "b1", author_name: "Sam", page_number: 150, comment_text: "later reply", timestamp: OLD, parent_id: "c6" }
        )
      });
      app.openBook("Dune");
      assert.equal(app.commentCard("[deleted]"), undefined);

      app.type(app.$("#current-page-input"), "150");
      app.submit(app.$("#page-filter-form"));
      await app.settle();
      assert.ok(app.commentCard("later reply").closest(".comment-thread").contains(app.commentCard("[deleted]")));
    });

    test("go away with their last reply", async () => {
      app = await loadApp({
        seed: withReplies(
          { comment_id: "c6", book_id: "b1", author_name: "", page_number: 30, comment_text: "", timestamp: OLD, parent_id: "" },
          { comment_id: "c7", book_id: "b1", author_name: "Kyle", page_number: 30, comment_text: "my reply", timestamp: OLD, parent_id: "c6" }
        )
      });
      app.openBook("Dune");
      assert.ok(app.commentCard("[deleted]"));

      await deleteMine("my reply");
      assert.equal(app.commentCard("[deleted]"), undefined);
      assert.deepEqual(app.backend.db.comments.map((c) => c.comment_id), ["c1", "c2", "c3", "c4", "c5"]);
    });
  });

  test("editing a comment saves the new text", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.commentCard("my own note").querySelector(".btn-edit").click();
    app.type(app.$(".edit-text-input"), "my edited note");
    app.submit(app.$(".edit-comment-form"));
    await app.settle();

    assert.ok(app.commentCard("my edited note"));
    assert.equal(app.backend.db.comments.find((c) => c.comment_id === "c3").comment_text, "my edited note");
  });

  test("replies are threaded under their parent", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.commentCard("early thoughts").querySelector(".btn-reply").click();
    app.type(app.$(".reply-text-input"), "agreed!");
    app.submit(app.$(".inline-sub-form"));
    await app.settle();

    const reply = app.commentCard("agreed!");
    assert.ok(reply.classList.contains("comment-reply"));
    assert.ok(reply.closest(".comment-thread").contains(app.commentCard("early thoughts")));
  });

  test("double-clicking a reaction only toggles it once", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    const btn = app.commentCard("early thoughts").querySelector(".react-plus1");
    btn.click();
    btn.click();
    await app.settle();

    assert.equal(app.callsTo("toggleReaction").length, 1);
    assert.ok(app.commentCard("early thoughts").querySelector(".react-plus1").classList.contains("reacted"));
  });

  test("a reaction redraws only that card's reactions", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.commentCard("early thoughts").querySelector(".btn-reply").click();
    const replyBox = app.$(".reply-text-input");
    const otherCard = app.commentCard("my own note");

    app.commentCard("fresh comment").querySelector(".react-plus1").click();
    await app.settle();

    const plus1 = app.commentCard("fresh comment").querySelector(".react-plus1");
    assert.ok(plus1.classList.contains("reacted"));
    assert.equal(plus1.querySelector(".react-count").textContent, "1");
    assert.equal(plus1.title, "+1 from: Kyle");
    // Same elements as before, so a reply being typed keeps its focus and cursor.
    assert.equal(app.$(".reply-text-input"), replyBox);
    assert.equal(app.commentCard("my own note"), otherCard);
  });

  test("an unsent reply survives a refresh, and Cancel discards it", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.commentCard("early thoughts").querySelector(".btn-reply").click();
    app.type(app.$(".reply-text-input"), "half-written reply");

    app.$("#btn-refresh-comments").click();
    await app.settle();
    assert.equal(app.$(".reply-text-input").value, "half-written reply");

    app.$(".btn-cancel-reply").click();
    app.commentCard("early thoughts").querySelector(".btn-reply").click();
    assert.equal(app.$(".reply-text-input").value, "");
  });

  test("an unsaved edit survives a refresh", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.commentCard("my own note").querySelector(".btn-edit").click();
    app.type(app.$(".edit-text-input"), "work in progress");

    app.$("#btn-refresh-comments").click();
    await app.settle();
    assert.equal(app.$(".edit-text-input").value, "work in progress");
  });

  test("the page boxes in edit and reply forms only take digits", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.commentCard("my own note").querySelector(".btn-edit").click();
    app.type(app.$(".edit-page-input"), "4a2");
    assert.equal(app.$(".edit-page-input").value, "42");

    app.commentCard("early thoughts").querySelector(".btn-reply").click();
    app.type(app.$(".reply-page-input"), "7x");
    assert.equal(app.$(".reply-page-input").value, "7");
  });

  test("a reply to a reply goes in the same thread", async () => {
    app = await loadApp({
      seed: {
        ...seed(),
        comments: [
          ...seed().comments,
          { comment_id: "c5", book_id: "b1", author_name: "Sam", page_number: 50, comment_text: "first reply", timestamp: OLD, parent_id: "c1" }
        ]
      }
    });
    app.openBook("Dune");
    app.commentCard("first reply").querySelector(".btn-reply").click();
    app.type(app.$(".reply-text-input"), "second reply");
    app.submit(app.$(".reply-form"));
    await app.settle();

    assert.equal(app.callsTo("addComment")[0].parent_id, "c1");
    assert.ok(app.commentCard("second reply").closest(".comment-thread").contains(app.commentCard("early thoughts")));
  });
});

describe("reviews", () => {
  test("saving a review shows it and switches the button to Update", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$('.rating-btn[data-rating="4"]').click();
    app.submit(app.$("#review-form"));
    await app.settle();

    assert.match(app.$("#reviews-list").textContent, /Kyle: \*\*\*\*\]/);
    assert.match(app.$("#btn-submit-review").textContent, /Update Review/);
  });

  test("won't save without a rating", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.submit(app.$("#review-form"));
    await app.settle();

    assert.equal(app.callsTo("addReview").length, 0);
    assert.match(app.$("#global-msg").textContent, /select a star rating/);
  });
});

describe("name colors", () => {
  const authorClass = (text) => app.commentCard(text).querySelector(".comment-author").className;

  test("each person's color comes from the People list, by name", async () => {
    const s = seed();
    s.comments[0].author_name = " alex ";
    app = await loadApp({ seed: s });
    app.openBook("Dune");
    assert.match(authorClass("early thoughts"), /name-red/);
    assert.match(authorClass("fresh comment"), /name-blue/);
  });

  test("someone with no color shows in plain white", async () => {
    const s = seed();
    s.people = s.people.filter((p) => p.author_name !== "Sam");
    app = await loadApp({ seed: s });
    assert.match(app.$("#up-next-list").innerHTML, /<span class="glow-white">Sam<\/span>/);
  });

  test("changing your color changes it on your old posts too, and saves it", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$("#btn-name-color").click();
    assert.match(authorClass("my own note"), /name-red/);
    assert.match(app.$("#nav-user-text").className, /name-red/);
    await app.settle();

    assert.deepEqual(app.callsTo("setNameColor").map((c) => [c.author_name, c.name_color]), [["Kyle", "red"]]);
    assert.equal(app.backend.db.people.find((p) => p.author_name === "Kyle").name_color, "red");
  });

  test("clicking through colors quickly saves the last one, one request at a time", async () => {
    app = await loadApp({ seed: seed(), latency: 20 });
    for (let i = 0; i < 3; i++) app.$("#btn-name-color").click();
    await app.settle();

    assert.equal(app.state.nameColor, "green");
    assert.deepEqual(app.callsTo("setNameColor").map((c) => c.name_color), ["red", "green"]);
    assert.equal(app.backend.db.people.find((p) => p.author_name === "Kyle").name_color, "green");
  });

  test("the server's color wins over this browser's", async () => {
    app = await loadApp({ seed: seed(), storage: { fbc_name_color: "purple" } });
    assert.equal(app.state.nameColor, "yellow");
    assert.equal(app.window.localStorage.getItem("fbc_name_color"), "yellow");
    assert.equal(app.callsTo("setNameColor").length, 0);
  });

  test("someone new gets this browser's color saved for them", async () => {
    app = await loadApp({ seed: seed(), userName: "Robin", storage: { fbc_name_color: "purple" } });
    assert.deepEqual(app.callsTo("setNameColor").map((c) => [c.author_name, c.name_color]), [["Robin", "purple"]]);
    assert.deepEqual(app.backend.db.people.at(-1), { author_name: "Robin", name_color: "purple" });
  });

  test("posts don't send a color", async () => {
    app = await loadApp({ seed: seed() });
    app.openBook("Dune");
    app.$("#comment-text").value = "hello";
    app.submit(app.$("#comment-form"));
    await app.settle();
    assert.equal(app.callsTo("addComment")[0].name_color, undefined);
  });
});
