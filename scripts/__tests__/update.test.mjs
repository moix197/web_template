import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { commitOf, fetchTemplate, git } from "../template/boundary.mjs";
import { readFacts } from "../template/messages.mjs";
import { BRAND, CORE, PAGE, PATCHES, accept, commit, isGreen, lines, next, read, release, setUp } from "./gitRepos.mjs";

describe("an update", () => {
    it("is a merge commit that leaves the app's places alone, twice in a row", () => {
        const repos = setUp();
        const { app, template } = repos;
        expect(next(repos).outcome).toBe("current");
        for (const name of ["v1.1.0", "v1.2.0"]) {
            release(template, name, { [CORE]: lines([2, name]) });
            const before = commitOf(app, "HEAD");
            const result = next(repos);
            expect(result.outcome).toBe("ready");
            // Nothing in the checkout moved: the scripts that go on running are the app's own.
            expect(commitOf(app, "HEAD")).toBe(before);
            expect(git(app, ["status", "--porcelain"])).toBe("");
            accept(app, result);
            expect(read(app, CORE)).toBe(lines([2, name]));
            expect([read(app, BRAND), read(app, PAGE)]).toEqual(["Acme\n", "own route\n"]);
            expect(isGreen(app)).toBe(true);
        }
        expect(next(repos).outcome).toBe("current");
    });

    it("brings two versions at once to an app that is behind", () => {
        const repos = setUp();
        release(repos.template, "v1.1.0", { [CORE]: lines([2, "one"]) });
        release(repos.template, "v1.2.0", { "packages/helpers/b.ts": "two\n" });
        accept(repos.app, next(repos));
        expect([read(repos.app, CORE), read(repos.app, "packages/helpers/b.ts")]).toEqual([lines([2, "one"]), "two\n"]);
    });

    it("keeps the app's places even when the template changes, deletes, moves or adds files there", () => {
        const repos = setUp();
        const { app, template } = repos;
        release(template, "v1.1.0", { [BRAND]: "Conflict\n", "packages/product/example.ts": null, "packages/product/new.ts": "new\n", [PAGE]: "template route\n", ".github/workflows/app-x.yml": "x\n" });
        const result = next(repos);
        accept(app, result);
        expect([read(app, BRAND), read(app, PAGE), read(app, "packages/product/example.ts")]).toEqual(["Acme\n", "own route\n", "example\n"]);
        expect(fs.existsSync(path.join(app, "packages/product/new.ts"))).toBe(false);
        expect(fs.existsSync(path.join(app, ".github/workflows/app-x.yml"))).toBe(false);
        expect(isGreen(app)).toBe(true);
    });

    it("never carries the app's text into core when the template moves a file out of the product folder", () => {
        const repos = setUp();
        commit(repos.template, { [BRAND]: lines() });
        git(repos.template, ["tag", "--force", "v1.0.0"]);
        fetchTemplate(repos.app, repos.template);
        git(repos.app, ["merge", "--quiet", "-X", "theirs", "-m", "m", "refs/template/tags/v1.0.0"]);
        commit(repos.app, { [BRAND]: lines([5, "Acme"]) });
        release(repos.template, "v1.1.0", { [BRAND]: null, "packages/helpers/brand.ts": lines([25, "moved"]) });
        accept(repos.app, next(repos));
        expect([read(repos.app, BRAND), read(repos.app, "packages/helpers/brand.ts")]).toEqual([lines([5, "Acme"]), lines([25, "moved"])]);
        expect(isGreen(repos.app)).toBe(true);
    });

    it("asks when the template fixes a core file the app moved into its own folder", () => {
        const repos = setUp();
        commit(repos.app, { [CORE]: null, "packages/product/a.ts": lines(), [PATCHES]: JSON.stringify({ edits: { [CORE]: "moved" } }) });
        release(repos.template, "v1.1.0", { [CORE]: lines([2, "fix"]) });
        expect(next(repos)).toMatchObject({ outcome: "conflict", files: [CORE] });
    });

    it("keeps a recorded core edit and names it when the version changed the same file", () => {
        const repos = setUp();
        commit(repos.app, { [CORE]: lines([20, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) });
        release(repos.template, "v1.1.0", { [CORE]: lines([2, "new"]) });
        const result = next(repos);
        expect(readFacts(repos.app, result).editedByBoth).toEqual([CORE]);
        accept(repos.app, result);
        expect(read(repos.app, CORE)).toBe(lines([2, "new"], [20, "Acme"]));
        expect(isGreen(repos.app)).toBe(true);
    });

    it("says when a recorded edit is no longer needed", () => {
        const repos = setUp();
        commit(repos.app, { [CORE]: lines([2, "fix"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) });
        release(repos.template, "v1.1.0", { [CORE]: lines([2, "fix"]) });
        expect(next(repos)).toMatchObject({ outcome: "ready", stale: [CORE] });
    });

    it("does not start on an unrecorded core edit", () => {
        const repos = setUp();
        commit(repos.app, { [CORE]: lines([20, "Acme"]) });
        release(repos.template, "v1.1.0", { "packages/helpers/b.ts": "new\n" });
        expect(next(repos)).toMatchObject({ outcome: "blocked", blocker: { reason: "core-edited", files: [CORE] } });
    });

    it("stops at a conflict and leaves nothing half done", () => {
        const repos = setUp();
        commit(repos.app, { [CORE]: lines([2, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) });
        release(repos.template, "v1.1.0", { [CORE]: lines([2, "new"]), [BRAND]: "Conflict\n" });
        const before = commitOf(repos.app, "HEAD");
        const result = next(repos);
        expect(result).toMatchObject({ outcome: "conflict", files: [CORE] });
        expect(result.commit).toBeUndefined();
        expect([commitOf(repos.app, "HEAD"), git(repos.app, ["status", "--porcelain"])]).toEqual([before, ""]);
        expect(git(repos.app, ["worktree", "list"]).trim().split("\n")).toHaveLength(1);
    });
});
