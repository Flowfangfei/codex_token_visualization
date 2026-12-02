import { existsSync, readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { zstdDecompressSync } from "node:zlib";
import Billing from "../web/billing.js";

const fields = {
  inputTokens: "input_tokens",
  cacheReadTokens: "cached_input_tokens",
  outputTokens: "output_tokens",
  reasoningOutputTokens: "reasoning_output_tokens",
  totalTokens: "total_tokens",
};

function sessionFiles(root) {
  if (!existsSync(root)) return [];
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const file = join(root, entry.name);
    if (entry.isDirectory()) return sessionFiles(file);
    return entry.isFile() && /\.jsonl(?:\.zst)?$/i.test(file) ? [file] : [];
  });
}

function emptyUsage() {
  return { inputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0,
    outputTokens: 0, reasoningOutputTokens: 0, totalTokens: 0 };
}

function addUsage(target, usage) {
  for (const key of Object.keys(fields)) target[key] += usage[key];
}

export function readCodexSessionUsage({
  root = process.env.CODEX_HOME || join(homedir(), ".codex"), timezone = "Asia/Shanghai",
} = {}) {
  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
  });
  const files = ["sessions", "archived_sessions"].flatMap((dir) => sessionFiles(join(root, dir))).sort();
  // Prefer editable logs when the same events exist in both formats.
  files.sort((a, b) => Number(a.endsWith(".zst")) - Number(b.endsWith(".zst")));
  const seen = new Set();
  const byDay = new Map();
  let compressedFiles = 0;
  for (const file of files) {
    const compressed = /\.zst$/i.test(file);
    const buffer = readFileSync(file);
    const text = (compressed ? zstdDecompressSync(buffer) : buffer).toString("utf8");
    if (compressed) compressedFiles++;
    let model = "unknown-model";
    let previousTotal = null;
    const lines = text.split(/\r?\n/);
    for (const [index, line] of lines.entries()) {
      if (!line.includes('"token_count"') && !line.includes('"turn_context"')) continue;
      let event;
      try { event = JSON.parse(line); }
      catch {
        if (!compressed && index === lines.length - 1) continue;
        throw new Error("Invalid Codex session event. The ledger was not replaced.");
      }
      const payload = event.payload;
      if (event.type === "turn_context" && typeof payload?.model === "string" && payload.model.trim()) {
        model = payload.model.trim();
      }
      const info = payload?.info;
      const total = info?.total_token_usage?.total_tokens;
      const last = info?.last_token_usage;
      const timestamp = Date.parse(event.timestamp);
      if (payload?.type !== "token_count" || !Number.isFinite(total) || total === previousTotal
        || !last || !Number.isFinite(timestamp)) continue;
      previousTotal = total;
      const usage = emptyUsage();
      for (const [key, field] of Object.entries(fields)) {
        const value = last[field];
        usage[key] = Number.isSafeInteger(value) && value >= 0 ? value : 0;
      }
      if (!usage.totalTokens) continue;
      const fingerprint = JSON.stringify([event.timestamp, total, usage]);
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      // Codex includes cached reads in input and reasoning in output.
      usage.cacheReadTokens = Math.min(usage.cacheReadTokens, usage.inputTokens);
      usage.inputTokens -= usage.cacheReadTokens;
      const dayKey = date.format(timestamp);
      const day = byDay.get(dayKey) || { date: dayKey, ...emptyUsage(), models: Object.create(null) };
      const modelUsage = day.models[model] ||= emptyUsage();
      addUsage(modelUsage, usage);
      addUsage(day, usage);
      byDay.set(dayKey, day);
    }
  }
  const totals = { ...emptyUsage(), costUSD: 0 };
  const daily = [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
  for (const day of daily) {
    day.costUSD = Billing.estimateDayCost(day).usd;
    totals.costUSD += day.costUSD;
    addUsage(totals, day);
  }
  return { provider: "codex-local-sessions", scannedFiles: files.length, compressedFiles,
    recordCount: seen.size, daily, totals };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.stdout.write(JSON.stringify(readCodexSessionUsage({ timezone: process.argv[2] })));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
