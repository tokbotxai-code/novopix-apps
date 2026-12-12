import test from "node:test";
import assert from "node:assert/strict";
import crypto from "crypto";
import { verifyGithubOidc } from "../deploy";

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...(publicKey.export({ format: "jwk" }) as any), kid: "k1" };
const enc = (o: any) => Buffer.from(JSON.stringify(o)).toString("base64url");
function jwt(claims: any, key = privateKey, kid = "k1") {
  const h = enc({ alg: "RS256", kid }), p = enc(claims);
  return h + "." + p + "." + crypto.sign("RSA-SHA256", Buffer.from(h + "." + p), key).toString("base64url");
}
const now = Math.floor(Date.now() / 1000);
const good = { iss: "https://token.actions.githubusercontent.com", aud: "novopix-deploy", repository: "tokbotxai-code/novopix-apps", ref: "refs/heads/main", exp: now + 300, nbf: now - 5, sha: "abc" };

test("ważny token GitHuba przechodzi", async () => {
  const c = await verifyGithubOidc(jwt(good), [jwk]);
  assert.equal(c.repository, "tokbotxai-code/novopix-apps");
});
test("zły podpis, wydawca, odbiorca i wygasły token są odrzucane", async () => {
  const other = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
  await assert.rejects(verifyGithubOidc(jwt(good, other), [jwk]), /signature/);
  await assert.rejects(verifyGithubOidc(jwt({ ...good, iss: "https://evil" }), [jwk]), /iss/);
  await assert.rejects(verifyGithubOidc(jwt({ ...good, aud: "x" }), [jwk]), /aud/);
  await assert.rejects(verifyGithubOidc(jwt({ ...good, exp: now - 600 }), [jwk]), /exp/);
  await assert.rejects(verifyGithubOidc(jwt(good, privateKey, "nie-ma"), [jwk]), /kid/);
  await assert.rejects(verifyGithubOidc("a.b", [jwk]), /format/);
});
