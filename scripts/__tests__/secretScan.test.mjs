import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { ROUNDS, SCAN_ENV, findRange, toRevisions } from "../secret-scan.mjs";
import { commitOf, git } from "../template/boundary.mjs";
import { commit, setUp } from "./gitRepos.mjs";

describe("the range of the secret scan", () => {
    const ZERO = "0".repeat(40);
    /** A server and a fresh checkout of it, as a workflow has. */
    function checkOut() {
        const { base, app } = setUp();
        const origin = path.join(base, "origin.git");
        git(base, ["clone", "--quiet", "--bare", app, origin]);
        const work = path.join(base, "work");
        git(base, ["clone", "--quiet", origin, work]);
        const clone = path.join(base, "clone");
        return { work, push: (...args) => git(work, ["push", "--quiet", "--force", "origin", ...args]), fresh: () => (fs.rmSync(clone, { recursive: true, force: true }), git(base, ["clone", "--quiet", "--no-local", origin, clone]), clone) };
    }
    const scanned = (dir, event) => git(dir, ["log", "--format=%H", ...toRevisions(findRange(dir, event))]).split("\n").filter((line) => /^[0-9a-f]{40}$/.test(line)).toSorted();

    it("covers commits that arrive through a merge", () => {
        const { work, push, fresh } = checkOut();
        const before = commitOf(work, "HEAD");
        git(work, ["checkout", "--quiet", "-b", "side"]);
        const side = commit(work, { "s.txt": "s" });
        git(work, ["checkout", "--quiet", "main"]);
        git(work, ["merge", "--quiet", "--no-ff", "-m", "merge", "side"]);
        const after = commitOf(work, "HEAD");
        push("main");
        expect(scanned(fresh(), { before, after, ref: "refs/heads/main" })).toEqual([side, after].toSorted());
    });
    it("covers a force push and a new branch, without the known history", () => {
        const { work, push, fresh } = checkOut();
        commit(work, { "old.txt": "old" });
        push("main");
        const before = commitOf(work, "HEAD");
        git(work, ["reset", "--quiet", "--hard", "HEAD~1"]);
        const after = commit(work, { "new.txt": "new" });
        push("main");
        expect(scanned(fresh(), { before, after, ref: "refs/heads/main" })).toEqual([after]);
        git(work, ["checkout", "--quiet", "-b", "feature"]);
        const feature = commit(work, { "f.txt": "f" });
        push("feature", "feature:copy");
        // Pushed twice at once: neither may count on the other.
        expect(scanned(fresh(), { before: ZERO, after: feature, ref: "refs/heads/feature" })).toEqual([feature]);
    });
    it("scans everything when it cannot know what was there", () => {
        const { work, fresh } = checkOut();
        const after = commitOf(work, "HEAD");
        const all = git(work, ["rev-list", "HEAD"]).trim().split("\n").length;
        expect(scanned(fresh(), { before: "1".repeat(40), after, ref: "refs/heads/main" })).toHaveLength(all);
    });
    it("scans every branch once a week", () => expect(toRevisions(findRange(".", { schedule: "40 5 * * 1" }))).toEqual(["--all"]));
    it("sees files that .gitattributes hides from a diff", () => {
        const { work } = checkOut();
        const id = commit(work, { ".gitattributes": "*.ts -diff\n", "packages/product/.gitattributes": "*.ts binary\n", "packages/product/s.ts": "hidden text\n" });
        expect(git(work, ["log", "-p", "-1", ...ROUNDS[0], id])).not.toContain("hidden text");
        expect(git(work, ["log", "-p", "-1", ...ROUNDS[0], id], { env: SCAN_ENV })).toContain("hidden text");
    });
    it("takes commit ids only", () => expect(() => toRevisions({ to: "--output=x", known: [] })).toThrow("Not a commit id"));
});
