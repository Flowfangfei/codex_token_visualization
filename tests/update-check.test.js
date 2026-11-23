const test = require("node:test");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { mkdtempSync, rmSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { parseGitHubRemote, classifyComparison, performUpdateCheck } = require("../lib/update-check.js");

const LOCAL_SHA = "1".repeat(40);
const REMOTE_SHA = "2".repeat(40);
const INTEGRATED_SHA = "3".repeat(40);
const REPOSITORY = { owner: "Zhen-WushuiLingchun", repo: "codex_token_visualization" };
const originalBranchOverride = process.env.UPDATE_CHECK_BRANCH;

test.beforeEach(() => { delete process.env.UPDATE_CHECK_BRANCH; });
test.afterEach(() => {
  if (originalBranchOverride === undefined) delete process.env.UPDATE_CHECK_BRANCH;
  else process.env.UPDATE_CHECK_BRANCH = originalBranchOverride;
});

function mockGit(answers = {}) {
  return async (args) => {
    const command = args.join(" ");
    if (Object.hasOwn(answers, command)) return answers[command];
    throw new Error(`Unavailable Git metadata: ${command}`);
  };
}

function availableResponse() {
  return {
    ok: true,
    json: async () => ({ status: "ahead", ahead_by: 1, behind_by: 0, head_commit: { sha: REMOTE_SHA } }),
  };
}

test("parses HTTPS and SSH GitHub origin URLs only", () => {
  assert.deepEqual(parseGitHubRemote("https://github.com/owner/repo.git"), { owner: "owner", repo: "repo" });
  assert.deepEqual(parseGitHubRemote("git@github.com:owner/repo.git"), { owner: "owner", repo: "repo" });
  assert.equal(parseGitHubRemote("https://example.com/owner/repo.git"), null);
});

test("shows an update only when the remote branch is strictly ahead", () => {
  const available = classifyComparison({
    status: "ahead",
    ahead_by: 3,
    behind_by: 0,
    head_commit: { sha: REMOTE_SHA },
  }, REPOSITORY, LOCAL_SHA, "main");
  assert.equal(available.updateAvailable, true);
  assert.equal(available.aheadBy, 3);
  assert.equal(available.updateId, REMOTE_SHA.slice(0, 12));

  for (const status of ["identical", "behind", "diverged"]) {
    assert.equal(classifyComparison({ status, ahead_by: 3, behind_by: 1 }, REPOSITORY, LOCAL_SHA, "main").updateAvailable, false);
  }
});

test("network and GitHub API failures remain silent", async () => {
  const git = mockGit({
    "rev-parse HEAD": LOCAL_SHA,
    "config --get remote.origin.url": "https://github.com/owner/repo.git",
  });
  const unavailable = await performUpdateCheck(".", {
    git,
    fetchImpl: async () => ({ ok: false }),
  });
  assert.deepEqual(unavailable, { checked: false, updateAvailable: false });
});

test("follows the tracking remote and branch, including branch names containing slashes", async () => {
  const headRef = "refs/heads/local-work";
  const branch = "perf/parallel-refresh-and-ccusage-runner";
  const trackedRef = `refs/remotes/upstream/${branch}`;
  const git = mockGit({
    "symbolic-ref --quiet HEAD": headRef,
    [`for-each-ref --format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)%00%(upstream) ${headRef}`]:
      `${headRef}\0upstream\0refs/heads/${branch}\0${trackedRef}`,
    "rev-parse HEAD": LOCAL_SHA,
    "config --get remote.upstream.url": "https://github.com/owner/tracked-repo.git",
    [`merge-base HEAD ${trackedRef}`]: INTEGRATED_SHA,
  });
  let requestedUrl;
  const result = await performUpdateCheck(".", {
    git,
    fetchImpl: async (url) => { requestedUrl = url; return availableResponse(); },
  });
  assert.equal(requestedUrl, `https://api.github.com/repos/owner/tracked-repo/compare/${INTEGRATED_SHA}...perf%2Fparallel-refresh-and-ccusage-runner`);
  assert.equal(result.branch, branch);
  assert.equal(result.compareUrl, `https://github.com/owner/tracked-repo/compare/${INTEGRATED_SHA}...perf%2Fparallel-refresh-and-ccusage-runner`);
});

test("uses only locally integrated tracked history even after fetching a newer tip", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "token-ledger-update-check-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, {
    cwd: root, encoding: "utf8", windowsHide: true, input: "", stdio: ["pipe", "pipe", "pipe"],
  }).trim();
  const branch = "perf/parallel-refresh-and-ccusage-runner";
  const localRef = `refs/heads/${branch}`;
  const trackedRef = `refs/remotes/origin/${branch}`;
  git("init", "--quiet", `--initial-branch=${branch}`);
  git("config", "user.name", "Update Check Test");
  git("config", "user.email", "update-check@example.invalid");
  git("config", "commit.gpgsign", "false");
  git("config", "remote.origin.url", "https://github.com/owner/repo.git");
  git("config", "remote.origin.fetch", "+refs/heads/*:refs/remotes/origin/*");
  git("config", `branch.${branch}.remote`, "origin");
  git("config", `branch.${branch}.merge`, `refs/heads/${branch}`);
  const tree = git("mktree");
  const integratedSha = git("commit-tree", tree, "-m", "Already integrated published commit");
  const localSha = git("commit-tree", tree, "-p", integratedSha, "-m", "Unpublished local work");
  const fetchedSha = git("commit-tree", tree, "-p", integratedSha, "-m", "New published work");
  git("update-ref", localRef, localSha);
  git("update-ref", trackedRef, integratedSha);

  for (const trackedSha of [integratedSha, fetchedSha]) {
    git("update-ref", trackedRef, trackedSha);
    let requestedUrl;
    const result = await performUpdateCheck(root, {
      fetchImpl: async (url) => { requestedUrl = url; return availableResponse(); },
    });
    assert.equal(requestedUrl, `https://api.github.com/repos/owner/repo/compare/${integratedSha}...perf%2Fparallel-refresh-and-ccusage-runner`);
    assert.equal(result.updateAvailable, true);
    assert.equal(git("rev-parse", "HEAD"), localSha);
    assert.equal(git("rev-parse", trackedRef), trackedSha);
  }

  const mergedSha = git("commit-tree", tree, "-p", localSha, "-p", fetchedSha, "-m", "Integrated published work");
  git("update-ref", localRef, mergedSha);
  const current = await performUpdateCheck(root, {
    fetchImpl: async (url) => {
      assert.equal(url, `https://api.github.com/repos/owner/repo/compare/${fetchedSha}...perf%2Fparallel-refresh-and-ccusage-runner`);
      return { ok: true, json: async () => ({ status: "identical", ahead_by: 0, behind_by: 0 }) };
    },
  });
  assert.deepEqual(current, { checked: true, updateAvailable: false });
});

test("keeps origin branch overrides and gives the explicit option priority over the environment", async () => {
  process.env.UPDATE_CHECK_BRANCH = "release/stable";
  const git = mockGit({
    "rev-parse HEAD": LOCAL_SHA,
    "config --get remote.origin.url": "https://github.com/owner/repo.git",
    "merge-base HEAD refs/remotes/origin/release/stable": INTEGRATED_SHA,
    "merge-base HEAD refs/remotes/origin/preview": INTEGRATED_SHA,
  });
  for (const branch of [undefined, "preview"]) {
    let requestedUrl;
    const result = await performUpdateCheck(".", {
      git, branch,
      fetchImpl: async (url) => { requestedUrl = url; return availableResponse(); },
    });
    const expectedBranch = branch || "release/stable";
    assert.equal(result.branch, expectedBranch);
    assert.equal(requestedUrl, `https://api.github.com/repos/owner/repo/compare/${INTEGRATED_SHA}...${encodeURIComponent(expectedBranch)}`);
  }
});

test("falls back to origin/main without tracking metadata and to HEAD without a remote-tracking ref", async () => {
  const common = {
    "rev-parse HEAD": LOCAL_SHA,
    "config --get remote.origin.url": "https://github.com/owner/repo.git",
  };
  for (const comparisonSha of [INTEGRATED_SHA, LOCAL_SHA]) {
    const answers = { ...common };
    if (comparisonSha === INTEGRATED_SHA) answers["merge-base HEAD refs/remotes/origin/main"] = INTEGRATED_SHA;
    let requestedUrl;
    const result = await performUpdateCheck(".", {
      git: mockGit(answers),
      fetchImpl: async (url) => { requestedUrl = url; return availableResponse(); },
    });
    assert.equal(result.branch, "main");
    assert.equal(requestedUrl, `https://api.github.com/repos/owner/repo/compare/${comparisonSha}...main`);
  }
});
