# Changelog

## 2026-12-02

- Update the GPT-5.6 Sol reference price to the current OpenAI Standard rate and refresh the Codex model price verification date.

- Recover Codex usage from compressed and archived sessions. Keep higher historical day totals when a re-scan has fewer retained records.

## 2026-11-23

- Count all routes in local DSH session logs and show the number of metered calls in the daily ledger.

- Fixed Codex reset inventory on Windows systems using a proxy, refreshed the manufacturer API price catalog, and added local quota observation recovery with per-model calibration diagnostics.

- Consolidated the installed dashboard and its development history into one working tree. Migrated local ledgers, launch shortcuts and the daily export task.

## 2026-10-03

- Fixed DSH inherited-history double counting while retaining new subagent
  calls; included compaction and saved attempt usage.
- Added separate counts for calls with no recorded usage in daily rows.
- Hardened Kimi/Grok copied-log handling, Cursor pagination deduplication
  and overview shared-source grouping. Cursor/Claude follow-up checks were
  skipped at the user's request; their existing ledgers remain.
- Rebuilt affected local ledgers after backing up installed files.
- Added 11 counting regressions; source and installed suites pass 150 tests.
- Synced stale installed pricing tests with the already installed pricing
  implementation; no additional rate-card changes.

## 2026-10-02

- Added GPT-6.1 Sol official reference prices and explicit Ark model mappings.
- Clarified V4.1 Flash display names while preserving raw usage routes.
- Unified paid, gifted and intermediary usage under model-maker reference
  pricing; unknown model charges are excluded from estimated subtotals.
- Corrected Gemini Flash reference output pricing and manufacturer sources.
- Added DSH Desktop versioned-session discovery and account-provider support.

## 2026-09-10

### Added

- Added current public routes and price cards for GPT-6 Astra, Claude Fable
  5.1, DeepSeek V4.1 Flash, Grok 4.3, Grok Build 0.1, Gemini 3.1 Pro,
  Gemini 3.8 Flash, and Muse Spark 1.3.
- Added route metadata for Cursor Auto, Kimi Code Thinking-off fallback, and
  the scheduled DeepSeek V4 Pro transition on 2026-09-14.

### Changed

- Updated the billing catalog date to 2026-09-10 and expanded it to 28 rate
  cards and three dynamic route rules.
- Preserved Kimi and DeepSeek prices in CNY. Other catalog entries remain in
  USD.
- The dashboard price table now shows model route identifiers and lists
  dynamic route rules separately from fixed-price models.

### Verified

- Passed all 59 automated tests, including route matching, native-currency
  billing, and the scheduled DeepSeek route change.
- Confirmed that `/api/billing` returns the 2026-09-10 catalog with 28 rates
  and three route rules.

## 2026-08-27

### Added

- Added a billing module with official API list prices dated 2026-08-27.
- Estimated dashboard cost from local Token components instead of source
  `costUSD` fields, which were $0 for Kimi, DeepSeek Harness, and Grok.
- Exposed the rate catalog at `/api/billing`.
- Added an API rate table to usage pages. Rows that appear in the current
  ledger are highlighted.
- `/api/usage` now includes `estimatedCostUSD` and a compact billing summary
  without rewriting stored ledgers.
- DeepSeek Harness now bills in CNY from each request timestamp: weekday
  Beijing 9:00–12:00 and 14:00–18:00 use official peak rates; weekends stay
  off-peak.

### Changed

- Model rows now show the matched public rate and the estimated USD cost.
- Cost captions state that the figure is an API list-price restatement, not
  subscription quota and not the original historical invoice.

### Verified

- Passed all 52 automated tests, including eight billing cases.
- Recalculated the current local ledgers: Codex $1,173.19 at the Sol promo
  card, Kimi $54.93, DeepSeek Harness $1.09, Grok $5.00.

## 2026-08-26

### Added

- Added Grok as a pure local usage Provider backed by the current Windows
  user's CLI session records.
- Added an `npm run export:grok` command and Grok setup, storage, privacy, and
  troubleshooting notes to the README.
- Normalized Grok cache and reasoning fields so Token components do not exceed
  the recorded total.

### Privacy

- Limited Grok aggregation to primary sessions, including completed subagent
  usage only through the main turn record.
- Deduplicated repeated prompt records copied into forked sessions.
- Excluded prompts, replies, session metadata, account fields, local paths,
  identifiers, and cost data from the rolling ledger.

### Verified

- Passed all 44 automated tests in the Git worktree and installed application.
- Exported the current local Grok session successfully and confirmed one daily
  row on the Grok page.
- Confirmed the source is detected and visible and that the rendered page has
  no browser console errors.

### Published

- Created commit `84e828132ec9f201278530898da4cb7740758e12` for the Grok
  Provider and pushed it to `perf/parallel-refresh-and-ccusage-runner`.
- Updated upstream draft pull request 1 with the current compatibility scope,
  Grok privacy rules, performance measurements, and 44-test result.
- Verified that the pull request is based on upstream `b952b3a`, points to
  `84e8281`, and is reported by GitHub as clean and mergeable.
- Re-ran the repository handoff audit after pushing: no blocked or
  review-required findings.

### Configured

- Connected the DeepSeek Harness Provider to the current user's DSH session
  directory through `DEEPSEEK_HARNESS_SESSION_ROOT`.
- Saved the session directory as a user environment variable and restarted the
  local dashboard service with that setting.

### Verified

- Parsed seven DSH session files successfully.
- Created the DeepSeek Harness rolling usage ledger with three daily rows.
- Confirmed the model route is `deepseek-official/deepseek-v4-flash`, which is
  covered by the default Provider filter.
- Confirmed the dashboard reports DeepSeek Harness as detected and visible.

## 2026-08-25

### Changed

- Integrated upstream `main` at `b952b3ae5e96` into the local feature branch.
- Added the upstream OpenCode and DeepSeek Harness usage providers and Provider
  display settings.
- Added rolling usage ledgers, consolidated quota history, Claude OAuth refresh,
  and the Windows Codex quota refresh fixes.
- Preserved the parallel Codex and Claude export path, manual-only aggregate
  export, installed `ccusage` preference, and overview calendar heatmap.

### Verified

- Passed all 42 automated tests in both the Git worktree and installed
  application.
- Started the updated local service and received all six Providers from
  `/api/providers`.
- Confirmed the overview page contains the calendar heatmap and display-settings
  dialog.
- Confirmed existing Codex history remains readable with 39 daily rows.

### Local state

- Created local merge commit `cfc14a6`.
- Created source and private runtime backups with SHA-256 manifests before
  installing the update.
- Did not push the merge commit or modify the remote pull request.

## 2026-07-31

### Added

- Added a calendar heatmap to the overview page for up to 53 weeks of daily
  token usage.
- Added date and token details to each recorded day and a responsive horizontal
  layout for smaller screens.
- Added automated tests for date normalization, duplicate-day aggregation,
  history limits, month labels, and color levels.

### Verified

- Passed all 25 automated tests.
- Verified the running local service serves the updated page, heatmap module,
  and stylesheet.
- Built the heatmap model from the current local data: 15 weeks, 105 calendar
  cells, 19 active days, and all five color levels.

### Published

- Published commit `ad0eaef6bd853f0e900e6c078343318d1f111339` on fork branch
  `perf/parallel-refresh-and-ccusage-runner`.
- Updated upstream draft pull request 1 to include the overview heatmap and its
  25-test verification result.
- Confirmed that upstream `main` remained at `4875d90364d2`; no newer upstream
  changes were available to apply locally.

## 2026-07-29

### Changed

- Synchronized the installed application with upstream `main` at
  `4875d90364d2`, including the upstream multi-window weekly quota forecast
  changes.
- Reduced automatic refresh work by making the aggregate `all` export
  manual-only.
- Ran Codex and Claude usage exports concurrently.
- Preferred the installed `ccusage` executable while preserving the `npx`
  fallback.
- Terminated a timed-out Codex quota process tree on Windows.
- Documented the optimized refresh behavior and compatibility commands.

### Verified

- Reduced a real full refresh from 56.493 seconds to a three-run mean of 19.596
  seconds.
- Passed all 22 automated tests.
- Completed `AITokenLedgerDailyExport` successfully with exit code 0.
- Verified the manual aggregate export and forced `npx` fallback.

### Published

- Published commit `3fe4b7d6490e8c9ccddf2e4989ceebfcda7f296c` on fork branch
  `perf/parallel-refresh-and-ccusage-runner`.
- Opened upstream draft pull request
  <https://github.com/Zhen-WushuiLingchun/codex_token_visualization/pull/1>.
- Audited the complete remote diff for personal paths, user identifiers,
  private email addresses, generated usage data, and credentials; no private
  material was included.
- Rewrote the fork README in direct, reader-facing language and published the
  change as `b85078f06d4c8333c7bd16d28bd4dcd3474825d6`.
- Replaced the formulaic project-scope section, made port troubleshooting
  conditional, and removed the machine-specific example path.
