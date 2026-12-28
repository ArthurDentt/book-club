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

The Apps Script code lives in [`Code.gs`](Code.gs), with its manifest in `appsscript.json`. It's
attached to the Google Sheet (**Extensions → Apps Script** in the sheet), and GitHub doesn't deploy
it. [clasp](https://github.com/google/clasp) does, so after changing it:

```sh
npm run deploy:test   # push to the test copy and update its web app; try it with a local preview
npm run deploy:prod   # then the real one (commit Code.gs first)
```

Each pushes `Code.gs` and `appsscript.json` (nothing else; `.claspignore` and a test make sure of
that), then updates the existing web app deployment to a new version, so the URL stays the same.
The deployment IDs are read from `TEST_API_URL` and `PROD_API_URL` in `app.js`.

Other clasp commands work the same way: `npm run backend -- <command> <test|prod>`, e.g.
`npm run backend -- open-script prod` to open the editor.

#### Setting up clasp (one time)

1. Turn on **Google Apps Script API** at <https://script.google.com/home/usersettings>.
2. `npx clasp login` and approve the prompt (`npx clasp show-authorized-user` shows if you
   already are).
3. In each copy's Apps Script editor, open **Project Settings → IDs**, and paste the **Script ID**
   into `scriptId` in `.clasp.test.json` and `.clasp.prod.json`. (Script IDs aren't secret: without
   access to your Google account they do nothing.)
4. Fetch the real manifest: `npm run backend -- pull prod`. This writes `appsscript.json`, and
   also overwrites `Code.gs` with what's in the editor, so `git diff Code.gs` shows whether the
   live code matches the repo. Commit `appsscript.json`.

The deploy refuses to run if `appsscript.json` is missing, if its `webapp` settings aren't
*Execute as: Me* (`USER_DEPLOYING`) and *Who has access: Anyone* (`ANYONE_ANONYMOUS`), or if it
lists `oauthScopes` without the one book import needs (see below).

**Without clasp:** paste the new `Code.gs` over the code in the Apps Script editor and save, then
choose **Deploy → Manage deployments → ✏️ Edit**, set *Version* to **New version**, and deploy.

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

1. If `appsscript.json` has an `"oauthScopes"` list, it must include
   `"https://www.googleapis.com/auth/script.external_request"` (keep the others). When that list
   exists, Apps Script only grants what's on it, and running anything that needs more fails with
   "Specified permissions are not sufficient". With clasp, edit the file here and it's pushed on the
   next deploy. Without it: **Project Settings** → tick **Show "appsscript.json" manifest file in
   editor**, and edit it there.
2. Pick `authorizeExternalRequests` in the function menu (next to *Debug*), press **Run**, and
   approve the prompt. If it lists permissions with checkboxes, make sure that one is ticked.
3. Deploy again (`npm run deploy:test` / `deploy:prod`), so the web app picks it up.

Until then, the site says "The backend isn't allowed to make web requests yet".

### Sheet columns

Each sheet's first row is a header; the code reads columns by position, so keep this order.
Newer columns can be blank on older rows.

The code assumes every tab exists. To create them, open the Apps Script editor
(`npm run backend -- open-script <test|prod>`), pick `setupSheets` in the function menu, and press
**Run**. It adds any missing tabs and fills in blank header cells, and leaves everything else alone,
so run it again whenever an update adds a column or tab.

| Sheet     | Columns |
| --------- | ------- |
| Books     | `book_id`, `title`, `author`, `total_pages`, `status`, `description` |
| Comments  | `comment_id`, `book_id`, `timestamp`, `author_name`, `page_number`, `comment_text`, `name_color`, `parent_id` |
| Reviews   | `review_id`, `book_id`, `timestamp`, `author_name`, `rating`, `name_color`, `review_text` |
| Progress  | `progress_id`, `book_id`, `timestamp`, `author_name`, `current_page`, `name_color` |
| Votes     | `vote_id`, `book_id`, `timestamp`, `author_name`, `name_color` |
| Reactions | `reaction_id`, `comment_id`, `timestamp`, `author_name`, `reaction_type` (`plus1`, `bang` or `lol`) |
| People    | `author_name`, `name_color` (`yellow`, `red`, `blue`, `green`, `purple` or `rainbow`) |

Each person's name color is stored once, in `People`, and the site looks it up by name. The
`name_color` columns in Comments, Reviews, Progress and Votes are from before that: nothing reads
or writes them any more, but they stay so the columns after them don't move.

A Comments row with an ID but a blank `comment_text` is a deleted comment kept so its replies still
make sense; the site shows it as "[deleted]". It's removed along with its last reply.

## Tests

The site itself has no build step; `package.json` exists only for the tests and for deploying the
backend with clasp.

```sh
npm install
npm test
```

- **Site tests** run the real `index.html` + `app.js` in [jsdom](https://github.com/jsdom/jsdom) against an
  in-memory fake of the backend (`tests/helpers.js`), so they never touch the real sheet.
- **Backend tests** (`tests/backend.test.js`, `tests/book-import.test.js`) run the real `Code.gs`
  in Node with stand-ins for Google's Sheets, web requests and other services (`tests/fake-google.js`).
  Book import is tested against `tests/fixtures/` and canned Open Library responses.
- **Deploy tests** (`tests/backend-deploy.test.js`) check that clasp would push only `Code.gs` and
  `appsscript.json`, and that the deploy targets the two different deployments in `app.js`. They run
  locally and don't need a clasp login.
