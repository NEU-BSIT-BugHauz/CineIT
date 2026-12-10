const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

test("each bookable movie card passes its own title, poster and description", () => {
  const html = fs.readFileSync(path.join(__dirname, "../index.html"), "utf8");
  const cards = html.split('<div class="movie-card">').slice(1)
    .filter(section => section.trimStart().startsWith('<a href="booking/booking.html?'));
  assert.ok(cards.length > 0);
  for (const card of cards) {
    const href = card.match(/href="([^"]+)"/)[1].replaceAll("&amp;", "&");
    const params = new URL(href, "https://example.test").searchParams;
    const title = card.match(/<h3>([^<]+)<\/h3>/)[1];
    assert.equal(params.get("title"), title);
    assert.equal(params.get("poster"), card.match(/<img src="([^"]+)"/)[1].replaceAll("&amp;", "&"), title);
    assert.equal(params.get("info"), card.match(/<p>([^<]+)<\/p>/)[1], title);
  }
});
