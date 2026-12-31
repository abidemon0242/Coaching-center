const test = require("node:test");
const assert = require("node:assert/strict");
const {
  body,
  sameOrigin,
  loginAllowed,
  failedLogin,
  clearLoginAttempts
} = require("../lib/security.js");

function requestFor(ip, origin = "https://shielddesk.example") {
  return {
    headers: {
      host: "shielddesk.example",
      origin,
      "x-forwarded-proto": "https",
      "x-forwarded-for": ip
    },
    socket: {}
  };
}

test("sameOrigin requires an exact host and HTTPS origin", () => {
  assert.equal(sameOrigin(requestFor("203.0.113.10")), true);
  assert.equal(sameOrigin(requestFor("203.0.113.11", "http://shielddesk.example")), false);
  assert.equal(sameOrigin(requestFor("203.0.113.12", "https://other.example")), false);
  assert.equal(sameOrigin({
    headers: { host: "shielddesk.example", "x-forwarded-proto": "https" },
    socket: {}
  }), false);
});

test("successful authentication can reset a failed-login counter", () => {
  const ip = "203.0.113.20";
  const req = requestFor(ip);

  for (let i = 0; i < 10; i += 1) {
    const limit = loginAllowed(req);
    assert.equal(limit.allowed, true);
    failedLogin(limit.ip);
  }

  assert.equal(loginAllowed(req).allowed, false);
  clearLoginAttempts(ip);
  assert.equal(loginAllowed(req).allowed, true);
});

test("body rejects oversized parsed request objects", async () => {
  await assert.rejects(
    body({ body: { value: "x".repeat(17 * 1024) } }),
    /Request body is too large/
  );
});

test("body accepts a small parsed JSON request", async () => {
  assert.deepEqual(await body({ body: { password: "example" } }), {
    password: "example"
  });
});

test("body supports an explicitly larger bounded request", async () => {
  const accepted = { body: { value: "x".repeat(20 * 1024) } };
  assert.equal((await body(accepted, 48 * 1024)).value.length, 20 * 1024);

  const rejected = { body: { value: "x".repeat(49 * 1024) } };
  await assert.rejects(body(rejected, 48 * 1024), /Request body is too large/);
});
