// Local one-time migration. Rebuild input must have been exported in Asia/Shanghai.
import { readFileSync, copyFileSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { mergeUsageSnapshotHistory } from "./usage-storage.mjs";
const target = new URL("../usage-logs/codex/daily/codex-usage.json", import.meta.url);
const incoming = new URL("../usage-logs/timezone-rebuild/codex/daily/codex-usage.json", import.meta.url);
const backup = new URL("../usage-logs/timezone-rebuild/codex-before-migration.json", import.meta.url);
const prior = JSON.parse(readFileSync(target, "utf8").replace(/^\uFEFF/, ""));
const fresh = JSON.parse(readFileSync(incoming, "utf8").replace(/^\uFEFF/, ""));
const today = new Intl.DateTimeFormat("en-CA", {timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
if (!fresh.daily?.length || fresh.daily.some(day => day.date > today)) throw new Error("Invalid Beijing rebuild");
if (existsSync(backup)) throw new Error("Backup already exists; inspect before repeating migration");
copyFileSync(target, backup);
const preserved = prior.daily.filter(day => day.date <= today);
const merged = mergeUsageSnapshotHistory([{...prior, daily: preserved}], fresh);
merged.timezone = "Asia/Shanghai";
const temporary = new URL(target.href + ".timezone.tmp");
writeFileSync(temporary, JSON.stringify(merged, null, 2) + "\n");
renameSync(temporary, target);
console.log(JSON.stringify({backup: true, removedFutureDates: prior.daily.filter(day => day.date > today).map(day => day.date), rebuiltDays: fresh.daily.length, preservedOnlyDates: preserved.filter(day => !fresh.daily.some(row => row.date === day.date)).length, latest: merged.daily.at(-1)?.date}));
