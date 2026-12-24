import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { commitOf, fetchTemplate, git, listVersions } from "../template/boundary.mjs";
import { describeProblem } from "../template/messages.mjs";
import { updateHere } from "../template/update.mjs";
import { BRAND, CORE, PATCHES, accept, commit, isGreen, lines, next, read, release, setUp } from "./gitRepos.mjs";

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
        expect(describeProblem(result, "main").body).toContain("-s ours");
        git(app, ["merge", "--quiet", "--no-ff", "-s", "ours", "-m", "record", "refs/template/tags/v1.1.0"]);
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

    it("can be done by hand, with only the real conflicts left", () => {
        const repos = setUp();
        const { app, template } = repos;
        commit(app, { [CORE]: lines([2, "Acme"]), [PATCHES]: JSON.stringify({ edits: { [CORE]: "why" } }) });
        release(template, "v1.1.0", { [CORE]: lines([2, "new"]), [BRAND]: "Conflict\n" });
        fetchTemplate(app, template);
        const log = vi.fn();
        updateHere(app, log);
        expect(log.mock.calls[0][0]).toContain(CORE);
        expect(log.mock.calls[0][0]).not.toContain(BRAND);
        fs.writeFileSync(path.join(app, CORE), lines([2, "both"]));
        git(app, ["add", CORE]);
        git(app, ["commit", "--quiet", "--no-edit"]);
        expect(listVersions(app, "HEAD").at(-1).name).toBe("v1.1.0");
        expect([isGreen(app), read(app, BRAND)]).toEqual([true, "Acme\n"]);
    });

    it("refuses to start by hand over unsaved changes", () => {
        const { app, template } = setUp();
        fetchTemplate(app, template);
        fs.writeFileSync(path.join(app, CORE), "unsaved");
        expect(() => updateHere(app, vi.fn())).toThrow("unsaved");
    });
});
