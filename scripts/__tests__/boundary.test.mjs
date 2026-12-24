import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { checkApp, checkTemplate, fetchTemplate, findBaseline, git, parseVersion, readPatches } from "../template/boundary.mjs";
import { reportTemplate } from "../template/check-boundary.mjs";
import { pickTarget } from "../template/merge.mjs";
import { BRAND, CORE, PATCHES, commit, isGreen, lines, lock, read, setUp } from "./gitRepos.mjs";

describe("choosing a version", () => {
    const versions = (...names) => names.map(parseVersion);
    it.each([
        ["the newest, skipping those between", "v1.0.0", ["v1.0.0", "v1.1.0", "v1.2.0"], "v1.2.0"],
        ["numbers, not text", "v1.9.0", ["v1.9.0", "v1.10.0"], "v1.10.0"],
        ["the rest of this major version before the next", "v1.4.1", ["v1.4.1", "v1.4.2", "v2.0.0"], "v1.4.2"],
        ["then one major version at a time", "v1.4.2", ["v1.4.2", "v2.0.0", "v2.1.0", "v3.0.0"], "v2.1.0"],
        ["never an older one", "v2.0.0", ["v1.4.2", "v2.0.0"], undefined],
    ])("%s", (_name, current, all, expected) => expect(pickTarget(parseVersion(current), versions(...all))?.name).toBe(expected));
    it("starts with the first major version", () => expect(pickTarget(undefined, versions("v1.0.0", "v1.1.0", "v2.0.0")).name).toBe("v1.1.0"));
    it.each(["v1.0", "v1.0.0-rc.1", "1.0.0", "v01.0.0", "v1.0.0;x"])("ignores the tag %s", (name) => expect(parseVersion(name)).toBeNull());
});

describe("the boundary check of an app", () => {
    it("allows the app's own places, the lockfile, plans and its own workflows", () => {
        const { app, template } = setUp();
        fetchTemplate(app, template);
        commit(app, { "package-lock.json": lock({ p3: "1.1.0", p30: "1.0.0" }), "plans/x.md": "x", "apps/e2e/tests/product/booking.spec.ts": "x", ".github/README.md": "Acme", ".github/workflows/app-deploy.yml": "on: push\n", ".github/dependabot.yml": null });
        expect(isGreen(app)).toBe(true);
    });
    it.each([
        ["a changed core file", { [CORE]: "mine\n" }, CORE],
        ["a new file in core", { "packages/helpers/mine.ts": "mine\n" }, "packages/helpers/mine.ts"],
        ["a deleted core file", { "packages/helpers/b.ts": null }, "packages/helpers/b.ts"],
        ["a changed Dependabot file", { ".github/dependabot.yml": "mine\n" }, ".github/dependabot.yml"],
        ["a workflow outside the free names", { ".github/workflows/mine.yml": "mine\n" }, ".github/workflows/mine.yml"],
    ])("refuses %s until it is recorded", (_name, files, file) => {
        const { app, template } = setUp();
        fetchTemplate(app, template);
        commit(app, files);
        expect(checkApp(app, "HEAD").unrecorded).toEqual([file]);
        commit(app, { [PATCHES]: JSON.stringify({ edits: { [file]: "Acme needs it" } }) });
        expect(isGreen(app)).toBe(true);
    });
    it("refuses a record of a file that is not changed", () => {
        const { app, template } = setUp();
        fetchTemplate(app, template);
        commit(app, { [PATCHES]: JSON.stringify({ edits: { [CORE]: "was changed" } }) });
        expect(checkApp(app, "HEAD").stale).toEqual([CORE]);
        expect(isGreen(app)).toBe(false);
    });
    it.each([[{ edits: { [CORE]: " " } }], [{ [CORE]: "flat" }], [{ edits: [] }], [{ edits: { [BRAND]: "own" } }], [{ rolledBackTo: "main" }], [[]]])("refuses the record %j", (value) => {
        const { app } = setUp();
        commit(app, { [PATCHES]: JSON.stringify(value) });
        expect(() => readPatches(app, "HEAD")).toThrow(PATCHES);
    });
    it("needs shared history", () => {
        const { app, template, base } = setUp();
        const copy = path.join(base, "copy");
        fs.mkdirSync(copy);
        git(copy, ["init", "--quiet"]);
        commit(copy, { [CORE]: read(app, CORE) });
        fetchTemplate(copy, template);
        expect(() => findBaseline(copy, "HEAD")).toThrow("no history");
    });
});

describe("the boundary check of the template", () => {
    const check = (template) => (fetchTemplate(template, template), reportTemplate(checkTemplate(template, "HEAD")));
    it("passes core changes and refuses changes in the apps' places", () => {
        const { template } = setUp();
        commit(template, { [CORE]: "new\n" });
        expect(check(template).ok).toBe(true);
        commit(template, { "packages/product/new.ts": "new\n" });
        expect(check(template)).toMatchObject({ ok: false, text: expect.stringContaining("packages/product/new.ts") });
    });
    it("refuses a name that differs only in upper and lower case: on Windows it is the app's file", () => {
        const { template } = setUp();
        const blob = git(template, ["rev-parse", `HEAD:${BRAND}`]).trim();
        git(template, ["update-index", "--add", "--cacheinfo", `100644,${blob},packages/Product/brand.ts`]);
        git(template, ["commit", "--quiet", "-m", "case"]);
        expect(check(template)).toMatchObject({ ok: false, text: expect.stringContaining("packages/Product/brand.ts") });
    });
    it("also on a branch that does not contain the version", () => {
        const { template } = setUp();
        git(template, ["checkout", "--quiet", "--orphan", "develop"]);
        commit(template, { [BRAND]: "Changed\n" });
        expect(check(template).ok).toBe(false);
    });
    it("allows everything before the first version", () => {
        const { template } = setUp();
        git(template, ["tag", "--delete", "v1.0.0"]);
        commit(template, { [BRAND]: "Changed\n" });
        expect(check(template).ok).toBe(true);
    });
});
