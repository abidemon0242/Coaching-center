const test = require("node:test");
const assert = require("node:assert/strict");
const { analyze, toMarkdown, MAX_INPUT_CHARS } = require("../lib/review.js");

test("detects a private key marker without returning the key material", () => {
  const report = analyze("-----BEGIN PRIVATE KEY-----\nREDACTED\n-----END PRIVATE KEY-----");
  assert.equal(report.findings.some((item) => item.id === "private-key"), true);
  const markdown = toMarkdown(report);
  assert.equal(markdown.includes("REDACTED"), false);
});

test("flags disabled TLS verification", () => {
  const report = analyze("httpsAgent: { rejectUnauthorized: false }");
  assert.equal(report.findings.some((item) => item.id === "tls-verification-disabled"), true);
});

test("flags wildcard CORS configuration", () => {
  const report = analyze("Access-Control-Allow-Origin: *");
  assert.equal(report.findings.some((item) => item.id === "wildcard-cors"), true);
});

test("returns a cautious clean result when no configured pattern matches", () => {
  const report = analyze("const greeting = 'hello';");
  assert.equal(report.findings.length, 0);
  assert.equal(report.status, "no_pattern_matches");
  assert.match(toMarkdown(report), /does not prove/i);
});

test("rejects empty and oversized input", () => {
  assert.throws(() => analyze("   "), /Paste or select text/);
  assert.throws(() => analyze("x".repeat(MAX_INPUT_CHARS + 1)), /200,000 characters/);
});
