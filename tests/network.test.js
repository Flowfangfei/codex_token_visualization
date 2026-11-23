const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { useSystemCertificates, networkErrorMessage, windowsProxyForUrl,
  createWindowsProxyFetch } = require("../lib/network.js");

test("system trust adds OS roots without discarding default or custom roots", () => {
  let installed;
  assert.equal(useSystemCertificates({
    getCACertificates: (type) => type === "default" ? ["bundled", "custom"] : ["custom", "system"],
    setDefaultCACertificates: (certificates) => { installed = certificates; },
  }), true);
  assert.deepEqual(installed, ["bundled", "custom", "system"]);
});

test("older runtimes leave certificate configuration intact for the startup flag", () => {
  assert.equal(useSystemCertificates({}), false);
  assert.equal(useSystemCertificates({ getCACertificates: () => assert.fail("Should not read roots") }), false);
});

test("TLS errors expose a diagnostic code, not nested request credentials", () => {
  const error = new Error("fetch failed", { cause: Object.assign(new Error("private request detail"), {
    code: "SELF_SIGNED_CERT_IN_CHAIN",
  }) });
  const message = networkErrorMessage(error);
  assert.match(message, /SELF_SIGNED_CERT_IN_CHAIN/);
  assert.doesNotMatch(message, /private request detail/);
  assert.match(message, /certificate store/);
});

test("network diagnostics inspect aggregate errors and terminate on cyclic causes", () => {
  assert.match(networkErrorMessage(new Error("fetch failed", {
    cause: new AggregateError([Object.assign(new Error("hidden"), { code: "ETIMEDOUT" })]),
  })), /ETIMEDOUT/);
  const error = new Error("unchanged");
  error.cause = error;
  assert.equal(networkErrorMessage(error), "unchanged");
  assert.equal(networkErrorMessage(new Error("HTTP 401")), "HTTP 401");
});

test("Windows proxy selection respects HTTPS entries, disabled settings, and browser bypasses", () => {
  const target = new URL("https://chatgpt.com/reset");
  assert.equal(windowsProxyForUrl(target, { enabled: true, server: "127.0.0.1:7897" }), "http://127.0.0.1:7897");
  assert.equal(windowsProxyForUrl(target, { enabled: true, server: "http=one:80;https=two:81;socks=other:82" }), "http://two:81");
  assert.equal(windowsProxyForUrl(target, { enabled: true, server: "http=one:80" }), null);
  assert.equal(windowsProxyForUrl(target, { enabled: false, server: "127.0.0.1:7897" }), null);
  for (const [host, bypass] of [["intranet", "<local>"], ["app.internal", "*.internal"], ["chatgpt.com", "chatgpt.com"]]) {
    assert.equal(windowsProxyForUrl(new URL(`https://${host}/`), { enabled: true, server: "proxy:80", bypass }), null);
  }
});

function curlStub({ status = 200, body = '{"credits":[]}', code = 0, onInput } = {}) {
  const calls = [];
  const spawnImpl = (file, args, options) => {
    const child = new EventEmitter();
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => { calls.at(-1).killed = true; };
    const call = { file, args, options, input: "" };
    calls.push(call);
    child.stdin.on("data", (chunk) => { call.input += chunk.toString(); });
    child.stdin.on("finish", () => {
      if (onInput) { onInput(child); return; }
      child.stderr.end("private proxy or request detail");
      child.stdout.end(`${body}\n__TOKEN_LEDGER_HTTP_STATUS__${status}`);
      child.emit("close", code);
    });
    return child;
  };
  return { calls, spawnImpl };
}

function windowsFetch(stub, extra = {}) {
  return createWindowsProxyFetch({ platform: "win32", env: {}, spawnImpl: stub.spawnImpl,
    readProxySettings: () => ({ enabled: true, server: "127.0.0.1:7897" }),
    nativeFetch: () => assert.fail("Configured proxy must not silently use direct networking"), ...extra });
}

test("reset retrieval uses configured Windows proxy without credentials in process arguments", async () => {
  const stub = curlStub();
  const response = await windowsFetch(stub)("https://chatgpt.com/reset", { headers: { authorization: "Bearer private-token" } });
  assert.equal(response.ok, true);
  assert.deepEqual(await response.json(), { credits: [] });
  const call = stub.calls[0];
  assert.match(call.file, /\\System32\\curl\.exe$/i);
  assert.deepEqual(call.args, ["--disable", "--config", "-"]);
  assert.equal(JSON.stringify(call.args).includes("private-token"), false);
  assert.equal(call.options.windowsHide, true);
  assert.match(call.input, /authorization: Bearer private-token/);
  assert.match(call.input, /proxy = "http:\/\/127\.0\.0\.1:7897"/);
  assert.doesNotMatch(call.input, /insecure|location|verbose|trace/);
});

test("explicit environment proxies take precedence and leave no-proxy handling to curl", async () => {
  const stub = curlStub();
  const transport = windowsFetch(stub, { env: { https_proxy: "http://configured:1234", NO_PROXY: "internal.local" },
    readProxySettings: () => assert.fail("Explicit proxy must override Windows") });
  await transport("https://chatgpt.com/reset");
  assert.match(stub.calls[0].input, /proxy = "http:\/\/configured:1234"/);
  assert.match(stub.calls[0].input, /noproxy = "internal.local"/);
});

test("missing Windows proxy and other operating systems preserve native fetch with safe redirects", async () => {
  const nativeCalls = [];
  const nativeFetch = async (...args) => { nativeCalls.push(args); return "native"; };
  for (const platform of ["win32", "linux"]) {
    const transport = createWindowsProxyFetch({ platform, env: {}, nativeFetch,
      readProxySettings: () => ({ enabled: false, server: "proxy:80" }) });
    assert.equal(await transport("https://chatgpt.com/reset"), "native");
  }
  assert.equal(nativeCalls.length, 2);
  assert.equal(nativeCalls[0][1].redirect, "error");
});

test("proxy inventory preserves authentication errors and refuses redirects", async () => {
  for (const status of [401, 403, 429, 503]) {
    const response = await windowsFetch(curlStub({ status, body: '{}' }))("https://chatgpt.com/reset");
    assert.equal(response.status, status);
    assert.equal(response.ok, false);
  }
  await assert.rejects(windowsFetch(curlStub({ status: 302 }))("https://chatgpt.com/reset"), /redirected \(HTTP 302\)/);
});

test("proxy failures and aborts remain failures without leaking stderr", async () => {
  for (const [code, expected] of [[28, "ETIMEDOUT"], [60, "UNABLE_TO_GET_ISSUER_CERT_LOCALLY"], [7, "ECONNREFUSED"]]) {
    await assert.rejects(windowsFetch(curlStub({ code }))("https://chatgpt.com/reset"), (error) => {
      assert.equal(error.code, expected);
      assert.doesNotMatch(networkErrorMessage(error), /private proxy or request detail/);
      return true;
    });
  }
  const abort = new AbortController();
  const stub = curlStub({ onInput: () => abort.abort(new Error("cancelled")) });
  await assert.rejects(windowsFetch(stub)("https://chatgpt.com/reset", { signal: abort.signal }), /cancelled/);
  assert.equal(stub.calls[0].killed, true);
});

test("proxy transport refuses oversized bodies and modifying requests", async () => {
  const oversized = curlStub({ body: "x".repeat(1024 * 1024 + 129) });
  await assert.rejects(windowsFetch(oversized)("https://chatgpt.com/reset"), /too large/);
  assert.equal(oversized.calls[0].killed, true);
  const transport = windowsFetch(curlStub());
  await assert.rejects(transport("https://chatgpt.com/reset", { method: "POST" }), /only supports GET/);
  await assert.rejects(transport("http://chatgpt.com/reset"), /requires HTTPS/);
  await assert.rejects(transport("https://chatgpt.com/reset", { headers: { authorization: "Bearer token\r\nlocation" } }));
});

test("unavailable curl and malformed responses cannot become successful inventory", async () => {
  const missing = curlStub({ onInput: (child) => child.emit("error", new Error("private executable detail")) });
  await assert.rejects(windowsFetch(missing)("https://chatgpt.com/reset"), (error) => {
    assert.match(error.message, /transport unavailable/);
    assert.doesNotMatch(error.message, /private executable detail/);
    return true;
  });
  const malformed = curlStub({ onInput: (child) => {
    child.stdout.end("not a complete HTTP response");
    child.emit("close", 0);
  } });
  await assert.rejects(windowsFetch(malformed)("https://chatgpt.com/reset"), /invalid HTTP response/);
});
