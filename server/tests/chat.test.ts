import test from "node:test";
import assert from "node:assert/strict";
import { cleanMessages, plain } from "../chat";

test("cleanMessages keeps the last turns and requires a final user message", () => {
  assert.equal(cleanMessages([]), null);
  assert.equal(cleanMessages([{ role: "assistant", content: "hi" }]), null);
  const r = cleanMessages([{ role: "assistant", content: "Hello" }, { role: "user", content: "  How   much? " }]);
  assert.deepEqual(r, [{ role: "user", text: "How much?" }]);
});
test("cleanMessages trims long text and history", () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "x".repeat(2000) }));
  many.push({ role: "user", content: "last" } as any);
  const r = cleanMessages(many)!;
  assert.ok(r.length <= 8 && r[r.length - 1].text === "last" && r[0].text.length <= 600 && r[0].role === "user");
});
test("plain strips markdown markers", () => {
  assert.equal(plain("**Pro** is £599:\n* one\n* two\n\n\n\n## Note"), "Pro is £599:\n- one\n- two\n\nNote");
});
