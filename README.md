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
   "Book Club (TEST)". The copy keeps the current data, so testing looks realistic.
   - If the Apps Script was opened from inside the sheet (**Extensions → Apps Script**), it is
     copied along with the sheet.
   - If the script is a separate file that refers to the sheet by ID (`SpreadsheetApp.openById(...)`),
     make a copy of the script too, and change that ID to the new sheet's ID (the long part of its URL).
2. In the copy, open **Extensions → Apps Script** and check the access key is set up the same way as
   in the real one. If it lives in **Project Settings → Script Properties**, make sure it's there.
3. Choose **Deploy → New deployment**, pick type **Web app**, and set *Execute as*: **Me** and
   *Who has access*: **Anyone** (the same settings as the real deployment). Approve the permission prompt.
4. Copy the **Web app URL** (it ends in `/exec`) and paste it into `TEST_API_URL` in `app.js`.

After changing the test script's code later, use **Deploy → Manage deployments → Edit → New version**
so the same URL picks up the change.

## Tests

The site itself has no build step; `package.json` exists only for the tests.

```sh
npm install
npm test
```

Tests run the real `index.html` + `app.js` in [jsdom](https://github.com/jsdom/jsdom) against an
in-memory fake of the Apps Script backend (`tests/helpers.js`), so they never touch the real sheet.
