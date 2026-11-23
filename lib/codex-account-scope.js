const { createHash } = require("node:crypto");
const { readFileSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");

function codexAccountScope({ codexRoot = process.env.CODEX_HOME || join(homedir(), ".codex"),
  authPath = process.env.CODEX_AUTH_PATH || join(codexRoot, "auth.json") } = {}) {
  try {
    const accountId = JSON.parse(readFileSync(authPath, "utf8")).tokens?.account_id;
    return typeof accountId === "string" && accountId.trim()
      ? createHash("sha256").update(accountId).digest("hex") : null;
  } catch { return null; }
}

module.exports = { codexAccountScope };
