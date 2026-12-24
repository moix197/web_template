import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { commitOf, fetchTemplate, git, listVersions } from "../template/boundary.mjs";
import { describeProblem } from "../template/messages.mjs";
import { updateHere } from "../template/update.mjs";
import { BRAND, CORE, PATCHES, accept, commit, isGreen, lines, lock, next, read, release, setUp } from "./gitRepos.mjs";

const textOf = (log) => log.mock.calls.flat().join("\n");

describe("an update after something unusual", () => {
    it("keeps a deleted Dependabot file deleted, also when the template changes it", () => {
        const repos = setUp();
        commit(repos.app, { ".github/dependabot.yml": null });
        release(repos.template, "v1.1.0", { ".github/dependabot.yml": "version: 2 # new\n" });
        accept(repos.app, next(repos));
        expect(fs.existsSync(path.join(repos.app, ".github/dependabot.yml"))).toBe(false);
        expect(isGreen(repos.app)).toBe(true);
    });

    it("notices an update that was squashed, and the way out works", () => {
        const repos = setUp();
        const { app, template } = repos;
        release(template, "v1.1.0", { [CORE]: lines([2, "one"]) });
        git(app, ["merge", "--quiet", "--squash", next(repos).commit]);
        git(app, ["commit", "--quiet", "-m", "squashed"]);
        release(template, "v1.2.0", { [CORE]: lines([2, "two"]) });
        const result = next(repos);
        expect(result).toMatchObject({ outcome: "blocked", blocker: { reason: "squashed", version: { name: "v1.1.0" } } });
        expect(describeProblem(result, "main").body).toContain("npm run template:update");
        updateHere(app, vi.fn());
        expect(listVersions(app, "HEAD").at(-1).name).toBe("v1.1.0");
        accept(app, next(repos));
        expect(read(app, CORE)).toBe(lines([2, "two"]));
    });

    it("notices an update that was undone, and takes it again with the next one", () => {
        const repos = setUp();
        const { app, template } = repos;
        release(template, "v1.1.0", { [CORE]: lines([2, "one"]) });
        accept(app, next(repos));
        git(app, ["revert", "--no-edit", "-m", "1", "HEAD"]);
        const undo = commitOf(app, "HEAD");
        release(template, "v1.2.0", { "packages/helpers/b.ts": "two\n" });
        const rolledBack = { outcome: "blocked", blocker: { reason: "rolled-back", version: { name: "v1.0.0" } } };
        expect(next(repos)).toMatchObject(rolledBack);
        // Recorded, the app is green while it stays behind, and the update still waits.
        commit(app, { [PATCHES]: JSON.stringify({ rolledBackTo: "v1.0.0" }) });
        expect(isGreen(app)).toBe(true);
        expect(next(repos)).toMatchObject(rolledBack);
        git(app, ["revert", "--no-edit", undo]);
        commit(app, { [PATCHES]: null });
        expect(isGreen(app)).toBe(true);
        accept(app, next(repos));
        expect([read(app, CORE), read(app, "packages/helpers/b.ts")]).toEqual([lines([2, "one"]), "two\n"]);
    });

    it("goes on by itself after a squash when nothing conflicts", () => {
        const repos = setUp();
        const { app, template } = repos;
        release(template, "v1.1.0", { [CORE]: lines([2, "one"]) });
        git(app, ["merge", "--quiet", "--squash", next(repos).commit]);
        git(app, ["commit", "--quiet", "-m", "squashed"]);
        // The check does not look at the lockfile, so by its files this could be v1.2.0 too.
        release(template, "v1.2.0", { "package-lock.json": lock({ p2: "1.0.1" }) });
        accept(app, next(repos));
        expect(read(app, "package-lock.json")).toBe(lock({ p2: "1.0.1" }));
        expect(isGreen(app)).toBe(true);
    });

    it("brings the rest of a version of which only one file was copied by hand", () => {
        const repos = setUp();
        const { app, template } = repos;
        const edits = { [PATCHES]: JSON.stringify({ edits: { "packages/helpers/c.ts": "why" } }) };
        commit(template, { "packages/helpers/c.ts": lines() });
        git(template, ["tag", "--force", "v1.0.0"]);
        fetchTemplate(app, template);
        git(app, ["merge", "--quiet", "-m", "m", "refs/template/tags/v1.0.0"]);
        commit(app, { ...edits, "packages/helpers/c.ts": lines([20, "Acme"]) });
        release(template, "v1.1.0", { [CORE]: lines([2, "one"]), "packages/helpers/c.ts": lines([2, "fix"]), "package-lock.json": lock({ p2: "1.0.1" }) });
        commit(app, { [CORE]: lines([2, "one"]) });
        release(template, "v1.2.0", { [CORE]: lines([2, "two"]) });
        expect(next(repos).blocker).toMatchObject({ reason: "core-edited" });
        // The lockfile came by hand too: now only the recorded file misses its fix, and nothing compares that.
        commit(app, { "package-lock.json": lock({ p2: "1.0.1" }) });
        expect(next(repos).blocker).toMatchObject({ reason: "squashed" });
        const log = vi.fn();
        updateHere(app, log);
        // It may have put the template's line back over the app's choice.
        expect(textOf(log)).toContain("packages/helpers/c.ts");
        expect(read(app, "packages/helpers/c.ts")).toBe(lines([2, "fix"], [20, "Acme"]));
        accept(app, next(repos));
        expect([read(app, CORE), isGreen(app)]).toEqual([lines([2, "two"]), true]);
    });

    it.each([["the lockfile", "package-lock.json", lock({ p2: "1.0.1" }), {}], ["a recorded file", CORE, lines([2, "fix"]), { [CORE]: lines([20, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) }]])("notices an undone update that changed only %s", (_name, file, content, own) => {
        const repos = setUp();
        const { app, template } = repos;
        commit(app, own);
        release(template, "v1.1.0", { [file]: content });
        accept(app, next(repos));
        const updated = read(app, file);
        git(app, ["revert", "--no-edit", "-m", "1", "HEAD"]);
        const revert = commitOf(app, "HEAD");
        // Also with no newer version to wait for.
        expect([next(repos).outcome, isGreen(app)]).toEqual(["blocked", false]);
        expect(describeProblem(next(repos), "main").body).toContain('"rolledBackTo": "v1.0.0"');
        release(template, "v1.2.0", { "packages/helpers/b.ts": "two\n" });
        const result = next(repos);
        expect(result).toMatchObject({ outcome: "blocked", blocker: { reason: "rolled-back", revert, version: { name: "v1.0.0" } } });
        expect(describeProblem(result, "main").body).toContain(`git revert ${revert}`);
        git(app, ["revert", "--no-edit", revert]);
        accept(app, next(repos));
        expect(read(app, file)).toBe(updated);
        // Undone a second time counts again; said to be settled, it does not, unless the lockfile shows otherwise.
        git(app, ["revert", "--no-edit", commitOf(app, "HEAD^1")]);
        release(template, "v1.3.0", { "packages/helpers/b.ts": "three\n" });
        expect(next(repos).outcome).toBe("blocked");
        git(app, ["commit", "--quiet", "--allow-empty", "-m", `This reverts commit ${commitOf(app, "HEAD")}.`]);
        expect(next(repos).outcome).toBe(file === CORE ? "ready" : "blocked");
    });

    /** An app with a recorded edit whose template fix only the commit messages can say is gone. */
    function withRecordedFix() {
        const repos = setUp();
        commit(repos.app, { [CORE]: lines([20, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) });
        release(repos.template, "v1.1.0", { [CORE]: lines([2, "fix"]) });
        accept(repos.app, next(repos));
        return repos;
    }
    const revert = (app, ...args) => (git(app, ["revert", "--no-edit", ...args]), commitOf(app, "HEAD"));
    /** Reverts on a branch and merges that, as GitHub's button and a pull request do. */
    function revertByPullRequest(app, ...args) {
        git(app, ["switch", "--quiet", "-c", "side"]);
        revert(app, ...args);
        git(app, ["switch", "--quiet", "-"]);
        git(app, ["merge", "--quiet", "--no-ff", "-m", "Merge pull request", "side"]);
        git(app, ["branch", "--quiet", "-D", "side"]);
        return commitOf(app, "HEAD");
    }

    it("follows undoing, redoing and undoing through pull requests", () => {
        const repos = withRecordedFix();
        const { app } = repos;
        const isThere = () => read(app, CORE).includes("fix");
        let last = commitOf(app, "HEAD");
        for (const there of [false, true, false, true]) {
            last = revertByPullRequest(app, "-m", "1", last);
            expect([isThere(), isGreen(app), next(repos).outcome]).toEqual([there, there, there ? "current" : "blocked"]);
        }
    });

    it("notices an undo with a short commit id, in a squash, or of the other side of a merge", () => {
        const short = withRecordedFix();
        revert(short.app, "--reference", "-m", "1", "HEAD");
        const squash = withRecordedFix();
        git(squash.app, ["switch", "--quiet", "-c", "side"]);
        revert(squash.app, "-m", "1", "HEAD");
        git(squash.app, ["switch", "--quiet", "-"]);
        git(squash.app, ["merge", "--quiet", "--squash", "side"]);
        git(squash.app, ["commit", "--quiet", "--no-edit"]);
        const other = setUp();
        commit(other.app, { [CORE]: lines([20, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) });
        release(other.template, "v1.1.0", { [CORE]: lines([2, "fix"]) });
        const main = commitOf(other.app, "HEAD");
        git(other.app, ["switch", "--quiet", "--detach", next(other).commit]);
        git(other.app, ["merge", "--quiet", "--no-ff", "-m", "main into the update", commit(other.app, {}) && git(other.app, ["commit-tree", "-p", main, "-m", "later", `${main}^{tree}`]).trim()]);
        const merged = commitOf(other.app, "HEAD");
        revert(other.app, "-m", "2", "HEAD");
        const shortOther = { app: `${other.app}-short` };
        git(other.base, ["clone", "--quiet", other.app, shortOther.app]);
        fetchTemplate(shortOther.app, other.template);
        git(shortOther.app, ["reset", "--quiet", "--hard", merged]);
        revert(shortOther.app, "--reference", "-m", "2", "HEAD");
        for (const { app } of [short, squash, other, shortOther]) {
            expect(read(app, CORE)).not.toContain("fix");
            expect(isGreen(app)).toBe(false);
        }
    });

    it("notices an undone version below one whose pull request was open at the same time", () => {
        const repos = withRecordedFix();
        const { app, template } = repos;
        const before = commitOf(app, "HEAD^1");
        const first = commitOf(app, "HEAD");
        release(template, "v1.2.0", { "packages/helpers/b.ts": "two\n" });
        git(app, ["reset", "--quiet", "--hard", before]);
        const second = next(repos);
        git(app, ["reset", "--quiet", "--hard", first]);
        revert(app, "-m", "1", "HEAD");
        accept(app, second);
        expect(read(app, CORE)).not.toContain("fix");
        expect([next(repos).outcome, isGreen(app)]).toEqual(["blocked", false]);
    });

    it("does not take the template's own undone release for the app's", () => {
        const repos = setUp();
        const { app, template } = repos;
        git(template, ["switch", "--quiet", "-c", "work"]);
        commit(template, { [CORE]: lines([2, "bad"]) });
        git(template, ["switch", "--quiet", "main"]);
        git(template, ["merge", "--quiet", "--no-ff", "-m", "release", "work"]);
        git(template, ["tag", "v1.1.0"]);
        git(template, ["revert", "--no-edit", "-m", "1", "HEAD"]);
        git(template, ["tag", "v1.1.1"]);
        accept(app, next(repos));
        expect([next(repos).outcome, isGreen(app)]).toEqual(["current", true]);
    });

    it("notices a lockfile that went back without any trace in a message, unless it is recorded", () => {
        const repos = setUp();
        const { app, template } = repos;
        release(template, "v1.1.0", { "package-lock.json": lock({ p2: "1.0.10" }) });
        accept(app, next(repos));
        commit(app, { "package-lock.json": lock({ p2: "1.0.9", p5: "2.0.0" }) });
        expect(isGreen(app)).toBe(false);
        expect(next(repos).outcome).toBe("blocked");
        commit(app, { [PATCHES]: JSON.stringify({ edits: { "package-lock.json": "p2 1.0.10 breaks the app" } }) });
        expect(isGreen(app)).toBe(true);
        commit(app, { "package-lock.json": lock({ p2: "1.0.10", p5: "2.0.0" }), [PATCHES]: null });
        expect(isGreen(app)).toBe(true);
        commit(app, { "package-lock.json": "<<<<<<< HEAD\n" });
        expect(isGreen(app)).toBe(false);
        expect(next(repos).outcome).toBe("blocked");
    });

    it("can be done by hand, with only the real conflicts left", () => {
        const repos = setUp();
        const { app, template } = repos;
        commit(app, { [CORE]: lines([2, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) });
        release(template, "v1.1.0", { [CORE]: lines([2, "new"]), [BRAND]: "Conflict\n" });
        fetchTemplate(app, template);
        const log = vi.fn();
        updateHere(app, log);
        expect(textOf(log)).toContain(CORE);
        expect(textOf(log)).not.toContain(BRAND);
        const prepared = read(app, ".git/MERGE_MSG");
        expect(prepared).toContain(`# Conflicts:\n#\t${CORE}\n`);
        expect(prepared).not.toContain(BRAND);
        fs.writeFileSync(path.join(app, CORE), lines([2, "both"]));
        git(app, ["add", CORE]);
        git(app, ["commit", "--quiet", "--no-edit"]);
        expect(listVersions(app, "HEAD").at(-1).name).toBe("v1.1.0");
        expect([isGreen(app), read(app, BRAND)]).toEqual([true, "Acme\n"]);
    });

    it.each([["in core", "local.txt", "local.txt"], ["in the app's places", "packages/product/local.txt", "packages/product/local.txt"], ["where a folder comes", "cache", "cache/x.ts"]])("does not overwrite a local file that git ignores %s", (_name, local, incoming) => {
        const { app, template } = setUp();
        fs.appendFileSync(path.join(app, ".git/info/exclude"), `/${local}\n`);
        fs.writeFileSync(path.join(app, local), "mine");
        release(template, "v1.1.0", { [incoming]: "template" });
        fetchTemplate(app, template);
        expect(() => updateHere(app, vi.fn())).toThrow(local);
        expect(read(app, local)).toBe("mine");
    });

    it("lets the template put a file where a folder was", () => {
        const { app, template } = setUp();
        fs.rmSync(path.join(template, "packages/helpers"), { recursive: true });
        release(template, "v1.1.0", { "packages/helpers": "now a file\n" });
        fetchTemplate(app, template);
        updateHere(app, vi.fn());
        expect([read(app, "packages/helpers"), isGreen(app)]).toEqual(["now a file\n", true]);
    });

    it("names no conflicts when it settled them all itself, not in the commit either", () => {
        const { app, template } = setUp();
        release(template, "v1.1.0", { [CORE]: lines([2, "new"]), [BRAND]: "Conflict\n" });
        fetchTemplate(app, template);
        const log = vi.fn();
        updateHere(app, log);
        expect(git(app, ["show", "--no-patch", "--format=%B"]).trim()).toBe("Merge template v1.1.0");
        expect(textOf(log)).not.toMatch(/conflict|settle/i);
        expect([isGreen(app), read(app, BRAND)]).toEqual([true, "Acme\n"]);
    });

    it.each([["merged", {}], ["left to settle", { [CORE]: lines([2, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) }]])("says into which branch it merges, and what to read at the end, when %s", (_name, own) => {
        const { app, template } = setUp();
        git(app, ["switch", "--quiet", "-c", "try/update"]);
        commit(app, own);
        release(template, "v1.1.0", { [CORE]: lines([2, "new"]) });
        fetchTemplate(app, template);
        const log = vi.fn();
        updateHere(app, log);
        expect(log.mock.calls[0][0]).toBe('Merging template v1.1.0 into the branch "try/update".');
        expect(log.mock.calls.at(-1)[0]).toMatch(/CHANGELOG\.md.*after v1\.0\.0.*"Check in your app"/);
    });

    it("says so when no branch is checked out", () => {
        const { app, template } = setUp();
        git(app, ["switch", "--quiet", "--detach"]);
        release(template, "v1.1.0", { [CORE]: lines([2, "new"]) });
        fetchTemplate(app, template);
        const log = vi.fn();
        updateHere(app, log);
        expect(log.mock.calls[0][0]).toContain("no branch is checked out");
    });

    it("refuses to start by hand over unsaved changes", () => {
        const { app, template } = setUp();
        fetchTemplate(app, template);
        fs.writeFileSync(path.join(app, CORE), "unsaved");
        expect(() => updateHere(app, vi.fn())).toThrow("unsaved");
    });
});
