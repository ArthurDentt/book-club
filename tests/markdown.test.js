const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { loadApp } = require("./helpers");

let app;
let render; // returns a <div> containing the rendered markdown, for DOM-level assertions

before(async () => {
  app = await loadApp({ loggedIn: false });
  render = (md) => {
    const div = app.document.createElement("div");
    div.innerHTML = app.window.renderMarkdown(md);
    return div;
  };
});

after(() => app.close());

test("renders basic formatting", () => {
  const div = render("**bold** *italic* ~~gone~~ `code`");
  assert.equal(div.querySelector("strong").textContent, "bold");
  assert.equal(div.querySelector("em").textContent, "italic");
  assert.equal(div.querySelector("del").textContent, "gone");
  assert.equal(div.querySelector("code").textContent, "code");
});

test("renders lists, quotes and headings", () => {
  const div = render("# Title\n\n- one\n- two\n\n1. first\n2. second\n\n> quoted\n> more");
  assert.equal(div.querySelector(".md-heading").textContent, "Title");
  assert.deepEqual([...div.querySelectorAll("ul li")].map((li) => li.textContent), ["one", "two"]);
  assert.deepEqual([...div.querySelectorAll("ol li")].map((li) => li.textContent), ["first", "second"]);
  assert.equal(div.querySelector("blockquote").innerHTML, "quoted<br>more");
});

test("joins consecutive lines into one paragraph and splits on blank lines", () => {
  const div = render("line one\nline two\n\nnext para");
  const paras = div.querySelectorAll("p");
  assert.equal(paras.length, 2);
  assert.equal(paras[0].innerHTML, "line one<br>line two");
});

test("leaves formatting inside code alone", () => {
  const div = render("`**not bold**`\n\n```\n**also not** <b>raw</b>\n```");
  assert.equal(div.querySelector("strong"), null);
  assert.equal(div.querySelector("b"), null);
  assert.equal(div.querySelector("pre code").textContent, "**also not** <b>raw</b>");
});

test("renders http(s) links that open in a new tab", () => {
  const a = render("see [the site](https://example.com/page)").querySelector("a");
  assert.equal(a.getAttribute("href"), "https://example.com/page");
  assert.equal(a.getAttribute("target"), "_blank");
  assert.match(a.getAttribute("rel"), /noopener/);
});

test("escapes raw HTML instead of rendering it", () => {
  const div = render('<img src=x onerror="alert(1)"> <script>alert(1)</script>');
  assert.equal(div.querySelector("img"), null);
  assert.equal(div.querySelector("script"), null);
  assert.match(div.textContent, /<img src=x/);
});

test("does not link javascript: URLs", () => {
  const div = render("[click](javascript:alert(1))");
  assert.equal(div.querySelector("a"), null);
});

test("quotes in a link URL cannot break out of the href attribute", () => {
  const a = render('[x](https://example.com/"onmouseover="alert(1))').querySelector("a");
  assert.ok(a);
  assert.equal(a.getAttribute("onmouseover"), null);
});

test("ignores null bytes so users can't forge internal placeholders", () => {
  const div = render("hi \u0000CB0\u0000 there");
  assert.equal(div.querySelector("pre"), null);
  assert.equal(div.textContent, "hi CB0 there");
});
