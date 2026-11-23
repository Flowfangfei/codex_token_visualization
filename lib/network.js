const tls = require("node:tls");
const { execFileSync, spawn } = require("node:child_process");
const { win32: pathWin32 } = require("node:path");

function windowsSystemExecutable(name) {
  return pathWin32.join(process.env.SystemRoot || "C:\\Windows", "System32", name);
}

function readWindowsProxySettings() {
  try {
    const output = execFileSync(windowsSystemExecutable("reg.exe"), ["query",
      "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings"], {
      encoding: "utf8", windowsHide: true, timeout: 3000, stdio: ["ignore", "pipe", "ignore"],
    });
    const value = (name) => output.match(new RegExp(`^\\s*${name}\\s+REG_\\w+\\s+(.+)$`, "mi"))?.[1]?.trim();
    return { enabled: Number(value("ProxyEnable")) === 1,
      server: value("ProxyServer") || "", bypass: value("ProxyOverride") || "" };
  } catch {
    return { enabled: false, server: "", bypass: "" };
  }
}

function windowsProxyForUrl(target, settings) {
  if (!settings?.enabled || !settings.server) return null;
  const hostname = target.hostname.toLowerCase();
  for (const entry of String(settings.bypass || "").split(";").map((part) => part.trim()).filter(Boolean)) {
    if (entry.toLowerCase() === "<local>" && !hostname.includes(".")) return null;
    if (entry.startsWith("<")) continue;
    const pattern = entry.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
    if (new RegExp(`^${pattern}$`, "i").test(hostname)
      || new RegExp(`^${pattern}$`, "i").test(target.host)) return null;
  }
  const entries = settings.server.split(";").map((entry) => entry.trim()).filter(Boolean);
  const protocol = target.protocol.slice(0, -1);
  const configured = entries.find((entry) => entry.toLowerCase().startsWith(`${protocol}=`));
  const server = configured ? configured.slice(protocol.length + 1) : entries.find((entry) => !entry.includes("="));
  if (!server) return null;
  return /^[a-z][a-z\d+.-]*:\/\//i.test(server) ? server : `http://${server}`;
}

function curlConfigValue(value) {
  if (/[\r\n\0]/.test(String(value))) throw new Error("Invalid proxy request configuration");
  return `"${String(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

// Windows' bundled curl uses the OS certificate store and supports HTTP CONNECT.
// Keep bearer credentials in stdin, never command arguments, files, or diagnostics.
function fetchViaWindowsProxy(url, options, proxy, spawnImpl = spawn, noProxy = "") {
  const maxBytes = 1024 * 1024;
  const marker = "\n__TOKEN_LEDGER_HTTP_STATUS__";
  const headers = new Headers(options.headers);
  const config = [
    "silent", "show-error", `url = ${curlConfigValue(url)}`, `proxy = ${curlConfigValue(proxy)}`,
    `noproxy = ${curlConfigValue(noProxy)}`,
    "request = \"GET\"", "connect-timeout = 10", "max-time = 15", `max-filesize = ${maxBytes}`,
    `write-out = ${curlConfigValue("\\n__TOKEN_LEDGER_HTTP_STATUS__%{http_code}")}`,
    ...[...headers].map(([name, value]) => `header = ${curlConfigValue(`${name}: ${value}`)}`),
  ].join("\n");
  return new Promise((resolve, reject) => {
    if (options.signal?.aborted) { reject(options.signal.reason); return; }
    const child = spawnImpl(windowsSystemExecutable("curl.exe"), ["--disable", "--config", "-"], {
      windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    const chunks = [];
    let bytes = 0;
    let settled = false;
    const finish = (error, response) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      options.signal?.removeEventListener("abort", onAbort);
      if (error) { child.kill(); reject(error); } else resolve(response);
    };
    const onAbort = () => finish(options.signal.reason || new Error("Proxy request aborted"));
    const timeout = setTimeout(() => finish(Object.assign(new Error("Windows proxy request timed out"), {
      code: "ETIMEDOUT",
    })), 16000);
    options.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes + 128) finish(new Error("Reset inventory response is too large"));
      else chunks.push(chunk);
    });
    // curl's stderr can contain request/proxy details; do not expose it to callers.
    child.stderr.resume();
    child.stdin.on("error", () => finish(new Error("Could not send the Windows proxy request")));
    child.on("error", () => finish(new Error("Windows proxy transport unavailable; curl.exe could not start")));
    child.on("close", (code) => {
      if (code !== 0) {
        const codes = { 5: "ENOTFOUND", 6: "ENOTFOUND", 7: "ECONNREFUSED", 28: "ETIMEDOUT",
          35: "ERR_SSL_PROTOCOL_ERROR", 56: "ECONNRESET", 60: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" };
        finish(Object.assign(new Error(`Windows proxy request failed (curl ${code})`), { code: codes[code] }));
        return;
      }
      const output = Buffer.concat(chunks).toString("utf8");
      const index = output.lastIndexOf(marker);
      const status = Number(output.slice(index + marker.length));
      if (index < 0 || !Number.isInteger(status) || status < 200 || status > 599) {
        finish(new Error("Windows proxy returned an invalid HTTP response"));
        return;
      }
      if (status >= 300 && status < 400) {
        finish(new Error(`Reset inventory endpoint redirected (HTTP ${status}); credentials were not forwarded`));
        return;
      }
      finish(null, new Response([204, 205, 304].includes(status) ? null : output.slice(0, index), { status }));
    });
    child.stdin.end(config);
  });
}

function createWindowsProxyFetch({ platform = process.platform, env = process.env,
  nativeFetch = (...args) => fetch(...args), readProxySettings = readWindowsProxySettings, spawnImpl = spawn } = {}) {
  return async (url, options = {}) => {
    if ((options.method && options.method !== "GET") || options.body) throw new Error("Proxy inventory transport only supports GET");
    const target = new URL(url);
    if (target.protocol !== "https:") throw new Error("Proxy inventory transport requires HTTPS");
    let proxy = null;
    if (platform === "win32") {
      // Explicit process configuration takes precedence over the Windows desktop proxy.
      proxy = env.https_proxy || env.HTTPS_PROXY || env.http_proxy || env.HTTP_PROXY || env.all_proxy || env.ALL_PROXY;
      if (!proxy) proxy = windowsProxyForUrl(target, readProxySettings());
    }
    return proxy ? fetchViaWindowsProxy(target.href, options, proxy, spawnImpl, env.no_proxy || env.NO_PROXY || "")
      : nativeFetch(target.href, { ...options, redirect: "error" });
  };
}

const fetchWithWindowsProxy = createWindowsProxyFetch();

function useSystemCertificates(api = tls) {
  if (typeof api.getCACertificates !== "function" || typeof api.setDefaultCACertificates !== "function") return false;
  // Retain bundled and explicitly configured CAs; never disable TLS verification.
  api.setDefaultCACertificates([...new Set([
    ...api.getCACertificates("default"), ...api.getCACertificates("system"),
  ])]);
  return true;
}

const NETWORK_ERRORS = {
  SELF_SIGNED_CERT_IN_CHAIN: "TLS certificate chain is not trusted; check the Windows/system certificate store",
  DEPTH_ZERO_SELF_SIGNED_CERT: "TLS certificate is not trusted; check the Windows/system certificate store",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY: "TLS issuer is not trusted; check the Windows/system certificate store",
  CERT_HAS_EXPIRED: "TLS certificate has expired; check the certificate and system clock",
  ERR_TLS_CERT_ALTNAME_INVALID: "TLS certificate does not match the requested host",
  ENOTFOUND: "DNS lookup failed",
  EAI_AGAIN: "DNS lookup temporarily unavailable",
  ECONNREFUSED: "Connection refused; check the network or configured proxy",
  ECONNRESET: "Connection reset by the remote host or network",
  ETIMEDOUT: "Network connection timed out",
  UND_ERR_CONNECT_TIMEOUT: "Network connection timed out",
};

function networkErrorMessage(error) {
  const message = String(error?.message || error || "Unknown error");
  const queue = [error];
  const seen = new Set();
  for (let index = 0; index < queue.length && index < 16; index += 1) {
    const entry = queue[index];
    if (!entry || seen.has(entry)) continue;
    seen.add(entry);
    if (Object.hasOwn(NETWORK_ERRORS, entry.code)) {
      return `${message} [${entry.code}]: ${NETWORK_ERRORS[entry.code]}`;
    }
    if (entry.cause) queue.push(entry.cause);
    if (Array.isArray(entry.errors)) queue.push(...entry.errors.slice(0, 8));
  }
  return message;
}

module.exports = { useSystemCertificates, networkErrorMessage, windowsProxyForUrl,
  createWindowsProxyFetch, fetchWithWindowsProxy };
