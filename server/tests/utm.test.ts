import test from "node:test";
import assert from "node:assert/strict";
import { normalizeSrc, recordHit, utmSummary } from "../stats";

test("normalizeSrc przyjmuje tylko etykietę source/medium/campaign", () => {
  assert.equal(normalizeSrc("Instagram/Post/free-websites-D3"), "instagram/post/free-websites-d3");
  assert.equal(normalizeSrc("tiktok/post/free-websites-20261209"), "tiktok/post/free-websites-20261209");
  assert.equal(normalizeSrc("a/b"), null);
  assert.equal(normalizeSrc("a b/c/d"), null);
  assert.equal(normalizeSrc("x/y/<script>"), null);
  assert.equal(normalizeSrc(42), null);
});

test("recordHit liczy wejścia według kampanii, a utmSummary je sumuje", () => {
  const before = utmSummary(1).find((x) => x.src === "linkedin/post/test-utm")?.visits || 0;
  recordHit({ host: "novopix.uk", path: "/free-websites/", ref: "direct", lang: "en", unique: true, src: "linkedin/post/test-utm" });
  recordHit({ host: "novopix.uk", path: "/free-websites/", ref: "direct", lang: "en", unique: false, src: "linkedin/post/test-utm" });
  recordHit({ host: "novopix.uk", path: "/", ref: "direct", lang: "en", unique: true });
  const after = utmSummary(1).find((x) => x.src === "linkedin/post/test-utm")?.visits || 0;
  assert.equal(after - before, 2);
});
