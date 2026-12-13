# book-club
PBC

## Local preview

```sh
python3 -m http.server 8000
```

Then open http://localhost:8000. A local preview always uses the **test backend** (`TEST_API_URL` in
`app.js`), never the real sheet, and shows a `[TEST DB]` label in the header. The hosted site uses
`PROD_API_URL`.

### Setting up the test backend (one time)

1. Open the real Google Sheet and choose **File → Make a copy**. Name it something like
   "Book Club (TEST)". The copy keeps the current data (so testing looks realistic) and its own
   copy of the Apps Script.
2. In the copy, open **Extensions → Apps Script → Project Settings → Script Properties** and make sure
   `ACCESS_KEY` is set (add it if the copy doesn't have it).
3. Choose **Deploy → New deployment**, pick type **Web app**, and set *Execute as*: **Me** and
   *Who has access*: **Anyone** (the same settings as the real deployment). Approve the permission prompt.
4. Copy the **Web app URL** (it ends in `/exec`) and paste it into `TEST_API_URL` in `app.js`.
   It must be different from `PROD_API_URL`; `npm test` fails if they match.

## Backend

The Apps Script code lives in [`Code.gs`](Code.gs). It's attached to the Google Sheet
(**Extensions → Apps Script** in the sheet), and GitHub doesn't deploy it, so after changing it:

1. Paste the new `Code.gs` over the code in the Apps Script editor and save.
2. Choose **Deploy → Manage deployments → ✏️ Edit**, set *Version* to **New version**, and deploy.
   The URL stays the same. (Do this for the test copy first, then the real one.)

**The password is not in the code.** It's stored in **Project Settings → Script Properties** as
`ACCESS_KEY`. If that property is missing, the backend rejects every request.

### Adding books from a link

"Fill in from a link" on the add/nominate form sends the link to the backend (`importBook`), which
looks the book up and fills in the form. Nothing is saved until you press Nominate / Save.

- **Amazon:** Amazon's pages are often behind a robot check, so the backend never loads them. Print
  editions have the ISBN in the link (`/dp/0593135202`), and Kindle links have an Amazon ID
  (`/dp/B08FHBV4ZX`); both are looked up in [Open Library](https://openlibrary.org), which is free
  and needs no key. Short share links (`a.co/d/...`) are followed to the full link first.
- **Goodreads and most book sites** describe the book as schema.org `Book` data. The page's title,
  author and page count are used (they match the edition linked), and Open Library fills in anything
  missing, like Goodreads' description.
- **Fallback:** Amazon and Goodreads links usually include the title words, so if the lookup fails
  the backend searches for those, and the site asks you to double-check the match.

Google Books was considered, but without an API key its shared daily quota is often used up.

**One-time permission:** book import needs the script to be allowed to **connect to an external
service**. Do this in each copy (test and real):

1. **Project Settings** → tick **Show "appsscript.json" manifest file in editor**. Open
   `appsscript.json`. If it has an `"oauthScopes"` list, add
   `"https://www.googleapis.com/auth/script.external_request"` to it (keep the others) and save.
   When that list exists, Apps Script only grants what's on it, and running anything that needs
   more fails with "Specified permissions are not sufficient".
2. Pick `authorizeExternalRequests` in the function menu (next to *Debug*), press **Run**, and
   approve the prompt. If it lists permissions with checkboxes, make sure that one is ticked.
3. **Deploy → Manage deployments → ✏️ Edit → New version**, so the web app picks it up.

Until then, the site says "The backend isn't allowed to make web requests yet".

### Sheet columns

Each sheet's first row is a header; the code reads columns by position, so keep this order.
Newer columns can be blank on older rows.

| Sheet    | Columns |
| -------- | ------- |
| Books    | `book_id`, `title`, `author`, `total_pages`, `status`, `description` |
| Comments | `comment_id`, `book_id`, `timestamp`, `author_name`, `page_number`, `comment_text`, `name_color`, `parent_id`, `reactions` |
| Reviews  | `review_id`, `book_id`, `timestamp`, `author_name`, `rating`, `name_color`, `review_text` |
| Progress | `progress_id`, `book_id`, `timestamp`, `author_name`, `current_page`, `name_color` |
| Votes    | `vote_id`, `book_id`, `timestamp`, `author_name`, `name_color` |

## Tests

The site itself has no build step; `package.json` exists only for the tests.

```sh
npm install
npm test
```

- **Site tests** run the real `index.html` + `app.js` in [jsdom](https://github.com/jsdom/jsdom) against an
  in-memory fake of the backend (`tests/helpers.js`), so they never touch the real sheet.
- **Backend tests** (`tests/backend.test.js`, `tests/book-import.test.js`) run the real `Code.gs`
  in Node with stand-ins for Google's Sheets, web requests and other services (`tests/fake-google.js`).
  Book import is tested against `tests/fixtures/` and canned Open Library responses.
