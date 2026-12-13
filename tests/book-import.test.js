const { test, describe } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadBackend } = require("./fake-google");

const KEY = "family-pw";
const GOODREADS_HTML = fs.readFileSync(path.join(__dirname, "fixtures", "goodreads-book.html"), "utf8");

// Open Library URLs, built the same way Code.gs builds them.
const OL_FIELDS = "&fields=key,title,author_name,number_of_pages_median&limit=1";
const olSearch = (params) => `https://openlibrary.org/search.json?${params}${OL_FIELDS}`;
const olQuery = (q) => olSearch(`q=${encodeURIComponent(q)}`);
const OL_EDITION = "https://openlibrary.org/isbn/9780593135204.json";
const OL_ISBN10_EDITION = "https://openlibrary.org/isbn/0593135202.json";
const OL_WORK = "https://openlibrary.org/works/OL21745884W.json";

// Response shapes as returned by Open Library (checked 2026-12-11), trimmed.
const SEARCH_DOC = {
  numFound: 1,
  docs: [{ key: "/works/OL21745884W", title: "Project Hail Mary", author_name: ["Andy Weir"], number_of_pages_median: 496 }]
};
const EDITION = {
  title: "Project Hail Mary",
  number_of_pages: 496,
  works: [{ key: "/works/OL21745884W" }],
  description: { type: "/type/text", value: "A lone astronaut.\r\n\r\nAn impossible mission.  An ally he never imagined." }
};
const WORK = { description: "Ryland Grace is the sole survivor on a desperate, last-chance mission." };
const NO_RESULTS = { numFound: 0, docs: [] };

function importBook(url, pages) {
  const b = loadBackend({ sheets: { Books: [["book_id"]] }, properties: { ACCESS_KEY: KEY }, pages });
  return { res: b.post({ action: "importBook", key: KEY, url }), fetched: b.fetched };
}

const isbnPages = {
  [OL_ISBN10_EDITION]: { body: EDITION },
  [olSearch("isbn=0593135202")]: { body: SEARCH_DOC }
};

describe("Amazon links", () => {
  test("print editions are looked up by the ISBN in the link, without loading Amazon", () => {
    const { res, fetched } = importBook(
      "https://www.amazon.com/Project-Hail-Mary-Andy-Weir/dp/0593135202/ref=sr_1_1?crid=X&keywords=hail+mary",
      isbnPages
    );
    assert.equal(res.ok, true);
    assert.equal(res.found_by, "isbn");
    assert.deepEqual(res.book, {
      title: "Project Hail Mary",
      author: "Andy Weir",
      total_pages: 496,
      description: "A lone astronaut.\n\nAn impossible mission. An ally he never imagined."
    });
    assert.ok(fetched.every((u) => !u.includes("amazon.")));
  });

  test("works with other Amazon stores and link styles", () => {
    for (const url of [
      "https://www.amazon.co.uk/gp/product/0593135202",
      "https://amazon.ca/dp/0593135202?th=1",
      "https://www.amazon.com/gp/aw/d/0593135202"
    ]) {
      const { res } = importBook(url, isbnPages);
      assert.equal(res.book.title, "Project Hail Mary", url);
    }
  });

  test("Kindle links are looked up by their Amazon ID, with the description from the work", () => {
    const { res, fetched } = importBook("https://www.amazon.com/dp/B08FHBV4ZX?ref_=ast_author_mpb", {
      [olQuery("id_amazon:B08FHBV4ZX")]: { body: SEARCH_DOC },
      [OL_WORK]: { body: WORK }
    });
    assert.equal(res.found_by, "amazon_id");
    assert.equal(res.book.author, "Andy Weir");
    assert.equal(res.book.total_pages, 496);
    assert.equal(res.book.description, WORK.description);
    assert.ok(fetched.every((u) => !u.includes("amazon.")));
  });

  test("an unknown Kindle ID falls back to the title words in the link", () => {
    const { res } = importBook("https://www.amazon.com/Project-Hail-Mary-Andy-Weir-ebook/dp/B0SOMETHING", {
      [olQuery("id_amazon:B0SOMETHING")]: { body: NO_RESULTS },
      [olQuery("Project Hail Mary Andy Weir")]: { body: SEARCH_DOC },
      [OL_WORK]: { body: WORK }
    });
    assert.equal(res.found_by, "title");
    assert.equal(res.book.title, "Project Hail Mary");
  });

  test("short share links (a.co) are followed to the full link", () => {
    const { res, fetched } = importBook("https://a.co/d/3xAmPlE", {
      "https://a.co/d/3xAmPlE": { code: 301, headers: { Location: "https://www.amazon.com/dp/0593135202?ref=share" } },
      ...isbnPages
    });
    assert.equal(res.found_by, "isbn");
    assert.equal(res.book.title, "Project Hail Mary");
    assert.ok(!fetched.some((u) => u.includes("amazon.com")), "shouldn't load the Amazon page itself");
  });

  test("a broken short link explains what to do", () => {
    const { res } = importBook("https://a.co/d/broken", { "https://a.co/d/broken": { code: 404 } });
    assert.equal(res.ok, false);
    assert.match(res.error, /Couldn't open that Amazon link/);
  });

  test("an Amazon link with no product ID or title explains what to do", () => {
    const { res } = importBook("https://www.amazon.com/s?k=hail+mary", {});
    assert.equal(res.ok, false);
    assert.match(res.error, /Couldn't work out which book/);
  });
});

describe("Goodreads and other book pages", () => {
  const goodreadsUrl = "https://www.goodreads.com/book/show/54493401-project-hail-mary";

  test("reads the page's Book data, and fills the missing description from Open Library", () => {
    const { res } = importBook(goodreadsUrl, {
      [goodreadsUrl]: { body: GOODREADS_HTML },
      [OL_EDITION]: { body: EDITION },
      [olSearch("isbn=9780593135204")]: { body: SEARCH_DOC }
    });
    assert.equal(res.found_by, "page");
    assert.equal(res.book.title, "Project Hail Mary");
    assert.equal(res.book.author, "Andy Weir");
    assert.equal(res.book.total_pages, 476, "the linked edition's page count wins");
    assert.match(res.book.description, /^A lone astronaut/);
  });

  test("a blocked page falls back to the title words in the link", () => {
    const { res } = importBook(goodreadsUrl, {
      [goodreadsUrl]: { code: 403, body: "Forbidden" },
      [olQuery("project hail mary")]: { body: SEARCH_DOC },
      [OL_WORK]: { body: WORK }
    });
    assert.equal(res.found_by, "title");
    assert.equal(res.book.title, "Project Hail Mary");
  });

  test("a robot-check page isn't mistaken for a book", () => {
    const { res } = importBook("https://books.example.com/item/42", {
      "https://books.example.com/item/42": { body: "<html><head><title>Just a moment...</title></head></html>" }
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /wouldn't share the page/);
  });

  test("handles Book data inside @graph, with editions, HTML and entities", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [
        { "@type": "WebPage", name: "Shop" },
        {
          "@type": ["Book", "Product"],
          name: "Piranesi &amp; Other Stories",
          author: "Susanna Clarke",
          description: "<p>A house of <b>endless</b> halls.</p><p>Second&nbsp;paragraph.</p>",
          workExample: [{ "@type": "Book", bookFormat: "EBook" }, { "@type": "Book", isbn: "978-1-63557-563-7", numberOfPages: 272 }]
        }
      ]
    })}</script>`;
    const { res } = importBook("https://shop.example.com/piranesi", {
      "https://shop.example.com/piranesi": { body: html },
      "https://openlibrary.org/isbn/9781635575637.json": { code: 404 },
      [olSearch("isbn=9781635575637")]: { body: NO_RESULTS }
    });
    assert.equal(res.found_by, "page");
    assert.deepEqual(res.book, {
      title: "Piranesi & Other Stories",
      author: "Susanna Clarke",
      total_pages: 272,
      description: "A house of endless halls.\n\nSecond paragraph."
    });
  });

  test("a page with no book data only fills in the title", () => {
    const { res } = importBook("https://blog.example.com/my-review", {
      "https://blog.example.com/my-review": { body: '<meta property="og:title" content="My review of Dune">' }
    });
    assert.equal(res.found_by, "page_title");
    assert.deepEqual(res.book, { title: "My review of Dune", author: "", total_pages: 0, description: "" });
  });
});

describe("bad links", () => {
  test("rejects things that aren't web links", () => {
    const { res } = importBook("project hail mary", {});
    assert.equal(res.ok, false);
    assert.match(res.error, /doesn't look like a web link/);
  });

  test("explains when a site can't be reached", () => {
    const { res } = importBook("https://nowhere.example.com/book", {});
    assert.equal(res.ok, false);
    assert.match(res.error, /Couldn't reach that website/);
  });

  // What UrlFetchApp throws when "Connect to an external service" hasn't been granted.
  const NO_PERMISSION = {
    "*": {
      throws:
        "Exception: You do not have permission to call UrlFetchApp.fetch. " +
        "Required permissions: https://www.googleapis.com/auth/script.external_request"
    }
  };

  for (const url of [
    "https://www.goodreads.com/book/show/54493401-project-hail-mary",
    "https://www.amazon.com/dp/0593135202",
    "https://a.co/d/3xAmPlE"
  ]) {
    test(`explains a missing web-request permission instead of blaming the site (${new URL(url).host})`, () => {
      const { res } = importBook(url, NO_PERMISSION);
      assert.equal(res.ok, false);
      assert.match(res.error, /isn't allowed to make web requests yet/);
      assert.match(res.error, /authorizeExternalRequests/);
    });
  }

  test("points to appsscript.json when its permission list is missing web requests", () => {
    const { res } = importBook("https://www.amazon.com/dp/0593135202", {
      "*": {
        throws:
          "Exception: Specified permissions are not sufficient to call UrlFetchApp.fetch. " +
          "Required permissions: https://www.googleapis.com/auth/script.external_request"
      }
    });
    assert.equal(res.ok, false);
    assert.match(res.error, /oauthScopes in appsscript\.json/);
  });

  test("requires the access key", () => {
    const b = loadBackend({ sheets: { Books: [["book_id"]] }, properties: { ACCESS_KEY: KEY } });
    const res = b.post({ action: "importBook", key: "nope", url: "https://a.co/d/x" });
    assert.equal(res.ok, false);
    assert.equal(b.fetched.length, 0);
  });
});
