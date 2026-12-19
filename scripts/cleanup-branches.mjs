#!/usr/bin/env node
// Finds branches and worktrees whose work is already in main (or long
// abandoned) and, with --apply, removes them. GitHub's "Automatically delete
// head branches" only covers the remote branch of a merged PR; this covers
// local branches, worktrees, closed or PR-less remote branches, and branches
// left over from before that setting.
//
//   node scripts/cleanup-branches.mjs                   report only (default)
//   node scripts/cleanup-branches.mjs --apply           remove merged branches and idle merged worktrees
//   node scripts/cleanup-branches.mjs --apply --stale   also remove stale unmerged branches
//   node scripts/cleanup-branches.mjs --apply --worktrees-only
//                                                       remove worktrees, keep every branch (the
//                                                       sync agent runs this once a day)
//
// Options: --stale-days N (default 30), --idle-days N (default 3),
//          --archive-dir PATH (default ~/Projects/Fork-it-archive/<today>)
//
// Never touched: main, branches with an open PR, the current worktree and its
// branch, and any worktree with uncommitted, untracked, or ignored non-build
// files, a program running in it, recent activity, or work that isn't in main.
// The ignored settings file Codex copies into each worktree doesn't count while
// it still matches the main checkout's copy.
// A worktree with no branch (Codex makes these) counts as merged when its commit
// is in main. Before deleting branches it writes them all to a git bundle plus a
// manifest in the archive directory. Needs git 2.38+, lsof and an authenticated
// gh CLI.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const DEFAULT_STALE_DAYS = 30;
export const DEFAULT_IDLE_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

// Ignored paths that are build output or installs, not work. Anything else
// ignored (store previews, recordings, local notes) keeps a worktree.
export const BUILD_OUTPUT = [
  /^node_modules(\/|$)/,
  /^ios(\/|$)/,
  /^android(\/|$)/,
  /^\.expo(\/|$)/,
  /^dist(\/|$)/,
  /^server_dist(\/|$)/,
  /^web-build(\/|$)/,
  /^static-build(\/|$)/,
  /^expo-env\.d\.ts$/,
  /\.tsbuildinfo$/,
  /(^|\/)\.DS_Store$/,
];

export function isBuildOutput(file) {
  return BUILD_OUTPUT.some((re) => re.test(file));
}

// Ignored setup that Codex copies from the main checkout into each worktree.
const COPIED_SETUP = [/^\.codex\/environments\//];

/**
 * Whether an ignored file is Codex setup with the same bytes as the main
 * checkout's copy. A missing or different copy counts as work to keep.
 */
export function isUnchangedSetup(file, worktreePath, mainPath) {
  if (!COPIED_SETUP.some((re) => re.test(file))) return false;
  try {
    return fs.readFileSync(path.join(worktreePath, file)).equals(fs.readFileSync(path.join(mainPath, file)));
  } catch {
    return false;
  }
}

/**
 * Decides what to do with one branch.
 * @param {{ name: string, protectedBranch: boolean, openPr: boolean, ahead: number,
 *   contentInMain: boolean, tipInMergedPr: boolean, ageDays: number }} b
 * @param {{ staleDays: number }} opts
 * @returns {"protected"|"open-pr"|"merged"|"stale"|"active"}
 */
export function classifyBranch(b, { staleDays }) {
  if (b.protectedBranch) return "protected";
  if (b.openPr) return "open-pr";
  if (b.ahead === 0 || b.contentInMain || b.tipInMergedPr) return "merged";
  if (b.ageDays >= staleDays) return "stale";
  return "active";
}

/** Whether any of the given working directories is dir or inside it. */
export function hasProcessIn(dir, cwds) {
  return cwds.some((cwd) => cwd === dir || cwd.startsWith(`${dir}/`));
}

/**
 * Decides whether a worktree can be removed. Only worktrees with nothing
 * unsaved, no program running, no recent activity, and work already in main
 * (or, with --stale, a stale branch) qualify.
 * @param {{ isMain: boolean, isCurrent: boolean, inUse: boolean, branchClass: string,
 *   unsaved: string[], idleDays: number }} w
 * @param {{ idleDays: number, removeStale: boolean }} opts
 * @returns {{ remove: boolean, reason: string }}
 */
export function classifyWorktree(w, { idleDays, removeStale }) {
  if (w.isMain) return { remove: false, reason: "main checkout" };
  if (w.isCurrent) return { remove: false, reason: "current worktree" };
  if (w.inUse) return { remove: false, reason: "a program is running in it" };
  if (w.unsaved.length > 0) {
    return { remove: false, reason: `${w.unsaved.length} unsaved file(s), e.g. ${w.unsaved[0]}` };
  }
  if (w.idleDays < idleDays) {
    return { remove: false, reason: `active ${w.idleDays.toFixed(1)} day(s) ago` };
  }
  const removable = w.branchClass === "merged" || (removeStale && w.branchClass === "stale");
  if (!removable) return { remove: false, reason: `branch is ${w.branchClass}` };
  return { remove: true, reason: `branch ${w.branchClass}, idle ${Math.floor(w.idleDays)} days` };
}

function parseArgs(argv) {
  const opts = {
    apply: false,
    removeStale: false,
    worktreesOnly: false,
    staleDays: DEFAULT_STALE_DAYS,
    idleDays: DEFAULT_IDLE_DAYS,
    archiveDir: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const num = () => {
      const n = Number(argv[++i]);
      if (!Number.isFinite(n) || n < 0) throw new Error(`${arg} needs a non-negative number.`);
      return n;
    };
    if (arg === "--apply") opts.apply = true;
    else if (arg === "--stale") opts.removeStale = true;
    else if (arg === "--worktrees-only") opts.worktreesOnly = true;
    else if (arg === "--stale-days") opts.staleDays = num();
    else if (arg === "--idle-days") opts.idleDays = num();
    else if (arg === "--archive-dir") opts.archiveDir = argv[++i];
    else throw new Error(`Unknown argument "${arg}". See the header of scripts/cleanup-branches.mjs.`);
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const git = (args, cwd = process.cwd()) =>
    execFileSync("git", args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trim();
  const tryGit = (args, cwd) => {
    try {
      return git(args, cwd);
    } catch {
      return null;
    }
  };

  const currentTop = git(["rev-parse", "--show-toplevel"]);
  git(["fetch", "--quiet", "--prune", "origin"]);
  const mainTree = git(["rev-parse", "origin/main^{tree}"]);
  const now = Date.now();

  const gh = (args) => {
    try {
      return execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });
    } catch {
      throw new Error("gh failed. Install and log in to the GitHub CLI (gh auth login); open PRs can't be protected without it.");
    }
  };
  // Open PRs protect their branch whatever their base, so fetch every page of
  // them on their own rather than out of a capped all-state list.
  const openPrBranches = new Set(
    gh(["api", "--paginate", "repos/{owner}/{repo}/pulls?state=open&per_page=100", "--jq", ".[].head.ref"])
      .split("\n")
      .filter(Boolean)
  );
  // Only a PR merged into main shows the work reached main. Missing an old
  // merged PR here only means falling back to the git content checks.
  const mergedPrHeads = new Map();
  for (const p of JSON.parse(
    gh(["pr", "list", "--state", "merged", "--base", "main", "--limit", "1000", "--json", "headRefName,headRefOid,baseRefName"])
  )) {
    if (p.baseRefName !== "main") continue;
    if (!mergedPrHeads.has(p.headRefName)) mergedPrHeads.set(p.headRefName, []);
    mergedPrHeads.get(p.headRefName).push(p.headRefOid);
  }

  // Worktrees: path, branch, whether main or current.
  const worktrees = [];
  let entry = null;
  for (const line of git(["worktree", "list", "--porcelain"]).split("\n")) {
    if (line.startsWith("worktree ")) {
      entry = { path: line.slice(9), head: null, branch: null };
      worktrees.push(entry);
    } else if (line.startsWith("HEAD ") && entry) {
      entry.head = line.slice("HEAD ".length);
    } else if (line.startsWith("branch refs/heads/") && entry) {
      entry.branch = line.slice("branch refs/heads/".length);
    }
  }
  const mainPath = worktrees[0]?.path;

  // Working directory of every running program, so a worktree that is open in
  // an agent or a server isn't pulled out from under it. lsof often exits 1
  // after listing everything it could read.
  let lsof;
  try {
    lsof = execFileSync("lsof", ["-d", "cwd", "-Fn"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 64 * 1024 * 1024 });
  } catch (err) {
    lsof = err.stdout;
    if (!lsof) throw new Error("lsof failed; can't tell which worktrees are in use.");
  }
  const cwds = lsof.split("\n").filter((l) => l.startsWith("n")).map((l) => l.slice(1));

  const currentBranch = tryGit(["symbolic-ref", "--quiet", "--short", "HEAD"]);
  const alwaysProtected = new Set(["main", currentBranch].filter(Boolean));

  const branchInfo = (name, sha, ageDays) => {
    const ahead = Number(git(["rev-list", "--count", `origin/main..${sha}`]));
    let contentInMain = false;
    if (ahead > 0) {
      const merged = tryGit(["merge-tree", "--write-tree", "origin/main", sha]);
      contentInMain = merged !== null && merged.split("\n")[0] === mainTree;
    }
    const tipInMergedPr = (mergedPrHeads.get(name) || []).some(
      (head) => head === sha || tryGit(["merge-base", "--is-ancestor", sha, head]) !== null
    );
    return { name, sha, ahead, contentInMain, tipInMergedPr, ageDays, openPr: openPrBranches.has(name) };
  };

  const refs = git([
    "for-each-ref",
    "--format=%(refname)%09%(objectname)%09%(committerdate:unix)",
    "refs/heads",
    "refs/remotes/origin",
  ])
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\t"))
    .filter(([ref]) => ref !== "refs/remotes/origin/HEAD");

  const local = [];
  const remote = [];
  for (const [ref, sha, unix] of refs) {
    const isRemote = ref.startsWith("refs/remotes/origin/");
    const name = ref.replace(/^refs\/(heads|remotes\/origin)\//, "");
    const info = branchInfo(name, sha, (now - Number(unix) * 1000) / DAY_MS);
    (isRemote ? remote : local).push({ ...info, ref });
  }

  // A worktree's branch survives unless the worktree itself is removed.
  const localByName = new Map(local.map((b) => [b.name, b]));
  const worktreeResults = worktrees.map((w) => {
    const isMain = w.path === mainPath;
    const isCurrent = path.resolve(w.path) === path.resolve(currentTop);
    let unsaved = [];
    let idleDays = Infinity;
    if (!isMain && !isCurrent && fs.existsSync(w.path)) {
      // Measure activity before running status, which may otherwise rewrite the index.
      const indexPath = git(["rev-parse", "--path-format=absolute", "--git-path", "index"], w.path);
      const lastCommit = Number(git(["log", "-1", "--format=%ct"], w.path)) * 1000;
      const touched = Math.max(
        lastCommit,
        fs.existsSync(indexPath) ? fs.statSync(indexPath).mtimeMs : 0,
        fs.statSync(w.path).mtimeMs
      );
      idleDays = (now - touched) / DAY_MS;
      const changed = git(["--no-optional-locks", "status", "--porcelain", "--untracked-files=all"], w.path)
        .split("\n")
        .filter(Boolean)
        .map((l) => l.slice(3));
      const ignored = git(["ls-files", "--others", "--ignored", "--exclude-standard"], w.path)
        .split("\n")
        .filter((f) => f && !isBuildOutput(f) && !isUnchangedSetup(f, w.path, mainPath));
      unsaved = [...changed, ...ignored];
    }
    const b = w.branch ? localByName.get(w.branch) : null;
    const headInMain = !b && tryGit(["merge-base", "--is-ancestor", w.head, "origin/main"]) !== null;
    const branchClass = b
      ? classifyBranch({ ...b, protectedBranch: alwaysProtected.has(b.name) }, opts)
      : headInMain ? "merged" : "detached";
    const inUse = hasProcessIn(w.path, cwds);
    const decision = classifyWorktree({ isMain, isCurrent, inUse, branchClass, unsaved, idleDays }, opts);
    return { ...w, ...decision, branchClass };
  });

  // A branch checked out in a kept worktree is protected, locally and on GitHub.
  const keptWorktreeBranches = new Set(worktreeResults.filter((w) => !w.remove && w.branch).map((w) => w.branch));
  const classify = (b) =>
    classifyBranch({ ...b, protectedBranch: alwaysProtected.has(b.name) || keptWorktreeBranches.has(b.name) }, opts);
  for (const b of [...local, ...remote]) b.cls = classify(b);
  const shouldDelete = (b) => !opts.worktreesOnly && (b.cls === "merged" || (opts.removeStale && b.cls === "stale"));

  const report = (title, list) => {
    const counts = {};
    for (const b of list) counts[b.cls] = (counts[b.cls] || 0) + 1;
    console.log(`\n${title}: ${list.length} — ${Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ")}`);
    for (const b of list.filter((b) => b.cls === "stale" || (shouldDelete(b) && list.length <= 40))) {
      console.log(`  ${shouldDelete(b) ? "delete" : "stale "}  ${b.name}  (${Math.floor(b.ageDays)}d, ${b.ahead} ahead)`);
    }
  };
  report("Local branches", local);
  report("GitHub branches", remote);
  console.log(`\nWorktrees: ${worktreeResults.length}`);
  for (const w of worktreeResults) {
    console.log(`  ${w.remove ? "remove" : "keep  "}  ${w.path}  [${w.branch ?? "detached"}] ${w.reason}`);
  }

  const delLocal = local.filter(shouldDelete);
  const delRemote = remote.filter(shouldDelete);
  const delWorktrees = worktreeResults.filter((w) => w.remove);
  console.log(
    `\nTo remove: ${delLocal.length} local branch(es), ${delRemote.length} GitHub branch(es), ${delWorktrees.length} worktree(s).`
  );
  if (!opts.removeStale && [...local, ...remote].some((b) => b.cls === "stale")) {
    console.log(`Stale = unmerged, no open PR, no commit in ${opts.staleDays}+ days. Add --stale to remove them too.`);
  }
  if (!opts.apply) {
    console.log("Report only. Re-run with --apply to remove.");
    return;
  }
  if (delLocal.length + delRemote.length + delWorktrees.length === 0) return;

  // Back up every branch about to be deleted.
  const today = new Date().toISOString().slice(0, 10);
  const archiveDir = opts.archiveDir ?? path.join(os.homedir(), "Projects", "Fork-it-archive", today);
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const bundlePath = path.join(archiveDir, `cleanup-${stamp}.bundle`);
  const bundleRefs = [...delLocal, ...delRemote].map((b) => b.ref);
  if (bundleRefs.length > 0) {
    fs.mkdirSync(archiveDir, { recursive: true });
    execFileSync("git", ["bundle", "create", bundlePath, "--stdin"], {
      input: bundleRefs.join("\n") + "\n",
      stdio: ["pipe", "ignore", "pipe"],
    });
    git(["bundle", "verify", bundlePath]);
    fs.writeFileSync(
      path.join(archiveDir, `cleanup-${stamp}.tsv`),
      ["ref\tsha\tclass\tdays_since_commit", ...[...delLocal, ...delRemote].map((b) => `${b.ref}\t${b.sha}\t${b.cls}\t${Math.floor(b.ageDays)}`)].join("\n") + "\n"
    );
    console.log(`Backed up ${bundleRefs.length} branch ref(s) to ${bundlePath}`);
  }

  for (const w of delWorktrees) {
    // No --force: git itself then refuses if files changed since the check above.
    tryGit(["worktree", "remove", w.path]);
    // `worktree remove` can unregister and then fail part-way through a big folder.
    if (fs.existsSync(w.path) && !git(["worktree", "list", "--porcelain"]).includes(`worktree ${w.path}\n`)) {
      fs.rmSync(w.path, { recursive: true, force: true });
    }
    console.log(`${fs.existsSync(w.path) ? "FAILED to remove" : "Removed"} worktree ${w.path}`);
  }
  git(["worktree", "prune"]);

  for (const b of delLocal) {
    if (tryGit(["branch", "-D", b.name]) === null) console.log(`FAILED to delete local branch ${b.name}`);
  }
  for (let i = 0; i < delRemote.length; i += 25) {
    git(["push", "--quiet", "origin", "--delete", ...delRemote.slice(i, i + 25).map((b) => b.name)]);
  }
  console.log(`Deleted ${delLocal.length} local and ${delRemote.length} GitHub branch(es).`);
  if (bundleRefs.length > 0) {
    console.log(`Restore one with: git fetch ${bundlePath} '<ref>:refs/heads/<branch>'`);
  }
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  try {
    main();
  } catch (err) {
    console.error(`cleanup-branches: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
