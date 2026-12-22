const assert = require("node:assert/strict");
const { parseLink } = require("../web/links.js");
const id = "abcdefghijk";
for (const raw of [
  "https://www.youtube.com/watch?v=" + id,
  "https://youtu.be/" + id,
  "https://www.youtube.com/shorts/" + id,
  "https://www.youtube.com/live/" + id,
]) {
  assert.equal(
    parseLink(raw).embed,
    "https://www.youtube.com/embed/" + id + "?playsinline=1&start=0",
  );
}
assert.match(
  parseLink("https://youtu.be/" + id + "?t=1h2m3s").embed,
  /start=3723$/,
);
assert.equal(parseLink("https://www.iqiyi.com/v_ab.html").label, "爱奇艺");
assert.equal(
  parseLink("https://youtube.com.example.org/watch?v=" + id).kind,
  "site",
);
assert.equal(parseLink("https://example.org/a.MP4?sig=123").kind, "media");
assert.equal(parseLink("https://example.org/file", true).kind, "media");
for (const bad of [
  "javascript:alert(1)",
  "file:///foo",
  "https://user:pass@example.org/foo",
  "https://youtu.be/xyz",
  "http://example.org/",
])
  assert.throws(() => parseLink(bad));
console.log("URL tests passed");
