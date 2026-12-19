import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { classifyBranch, classifyWorktree, hasProcessIn, isBuildOutput, isUnchangedSetup } from "./cleanup-branches.mjs";

const opts = { staleDays: 30, idleDays: 3, removeStale: false };
const branch = (over) => ({
  name: "claude/x",
  protectedBranch: false,
  openPr: false,
  ahead: 2,
  contentInMain: false,
  tipInMergedPr: false,
  ageDays: 1,
  ...over,
});
const worktree = (over) => ({
  isMain: false,
  isCurrent: false,
  inUse: false,
  branchClass: "merged",
  unsaved: [],
  idleDays: 10,
  ...over,
});

describe("classifyBranch", () => {
  it("never deletes protected or open-PR branches, even when merged", () => {
    assert.equal(classifyBranch(branch({ protectedBranch: true, ahead: 0 }), opts), "protected");
    assert.equal(classifyBranch(branch({ openPr: true, contentInMain: true }), opts), "open-pr");
  });

  it("treats ancestry, squash-merged content, and merged PR tips as merged", () => {
    assert.equal(classifyBranch(branch({ ahead: 0 }), opts), "merged");
    assert.equal(classifyBranch(branch({ contentInMain: true }), opts), "merged");
    assert.equal(classifyBranch(branch({ tipInMergedPr: true }), opts), "merged");
  });

  it("marks unmerged branches stale only after staleDays", () => {
    assert.equal(classifyBranch(branch({ ageDays: 29.9 }), opts), "active");
    assert.equal(classifyBranch(branch({ ageDays: 30 }), opts), "stale");
  });
});

describe("classifyWorktree", () => {
  it("removes an idle worktree with nothing unsaved on a merged branch", () => {
    assert.equal(classifyWorktree(worktree(), opts).remove, true);
  });

  it("keeps the main checkout, the current worktree, and anything with unsaved files", () => {
    assert.equal(classifyWorktree(worktree({ isMain: true }), opts).remove, false);
    assert.equal(classifyWorktree(worktree({ isCurrent: true }), opts).remove, false);
    const kept = classifyWorktree(worktree({ unsaved: ["store/previews/clip.mp4"] }), opts);
    assert.equal(kept.remove, false);
    assert.match(kept.reason, /store\/previews\/clip\.mp4/);
  });

  it("keeps recently used worktrees and those on unmerged branches", () => {
    assert.equal(classifyWorktree(worktree({ idleDays: 1 }), opts).remove, false);
    assert.equal(classifyWorktree(worktree({ branchClass: "active" }), opts).remove, false);
    assert.equal(classifyWorktree(worktree({ branchClass: "open-pr" }), opts).remove, false);
    assert.equal(classifyWorktree(worktree({ branchClass: "detached" }), opts).remove, false);
  });

  it("keeps a worktree a program is running in, however idle it looks", () => {
    assert.equal(classifyWorktree(worktree({ inUse: true, idleDays: 90 }), opts).remove, false);
  });

  it("removes stale-branch worktrees only with --stale", () => {
    assert.equal(classifyWorktree(worktree({ branchClass: "stale" }), opts).remove, false);
    assert.equal(classifyWorktree(worktree({ branchClass: "stale" }), { ...opts, removeStale: true }).remove, true);
  });
});

describe("hasProcessIn", () => {
  it("matches the folder and anything under it, but not a sibling with the same prefix", () => {
    assert.equal(hasProcessIn("/w/a", ["/", "/w/a"]), true);
    assert.equal(hasProcessIn("/w/a", ["/w/a/server"]), true);
    assert.equal(hasProcessIn("/w/a", ["/w", "/w/ab", "/w/b"]), false);
  });
});

describe("isBuildOutput", () => {
  it("ignores installs and native build folders but not other ignored files", () => {
    for (const f of ["node_modules/x/i.js", "ios/Pods/a", "android/app/build/b", ".expo/c", "dist/d", "expo-env.d.ts", "tsconfig.tsbuildinfo", "store/.DS_Store"]) {
      assert.equal(isBuildOutput(f), true, f);
    }
    for (const f of ["store/previews/clip.mp4", ".env", "forkit-build7.aab", "social/posts/a.png", "iosnotes.md"]) {
      assert.equal(isBuildOutput(f), false, f);
    }
  });
});

describe("isUnchangedSetup", () => {
  it("skips Codex setup only while it matches the main checkout's copy", (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "forkit-cleanup-"));
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const main = path.join(root, "main");
    const tree = path.join(root, "tree");
    const write = (dir, file, text) => {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    const setup = ".codex/environments/environment.toml";

    write(tree, setup, "a");
    assert.equal(isUnchangedSetup(setup, tree, main), false, "no copy in main");
    write(main, setup, "a");
    assert.equal(isUnchangedSetup(setup, tree, main), true, "same bytes");
    write(tree, setup, "b");
    assert.equal(isUnchangedSetup(setup, tree, main), false, "edited in the worktree");

    for (const file of [".env", ".codex/notes.md"]) {
      write(main, file, "a");
      write(tree, file, "a");
      assert.equal(isUnchangedSetup(file, tree, main), false, file);
    }
  });
});
