import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { commitOf, fetchTemplate, git, parseVersion } from "../template/boundary.mjs";
import { HELP_TITLE, defuse, describeUpdate, readChangelog, readFacts } from "../template/messages.mjs";
import { publishIssue, publishPullRequest, writeResult } from "../template/update.mjs";
import { BRAND, CORE, commit, lock, next, release, setUp } from "./gitRepos.mjs";

describe("what the owner reads", () => {
    const CHANGELOG = "# Changelog\n\n## 1.2.0 (2027-01-02)\n\nTwo.\n\n## [1.1.0]\n\nOne, closes #12, thanks @someone.\n\n## 1.0.0\n\nFirst.\n";
    it("shows the entries since the app's version", () => {
        const text = readChangelog(CHANGELOG, parseVersion("v1.0.0"), parseVersion("v1.2.0"));
        expect([text.includes("Two."), text.includes("One,"), text.includes("First.")]).toEqual([true, true, false]);
        expect(readChangelog(CHANGELOG, parseVersion("v1.0.0"), parseVersion("v1.1.0"))).not.toContain("Two.");
    });
    it("cannot close an issue or call a person", () => expect(defuse("closes #12, @someone, GH-3, github.com/a/b/issues/4 <!-<!--- x <details>")).not.toMatch(/#1|@s|GH-3|issues\/4|<!|<d/));
    it("lists new settings, migrations and workflows, read from the code", () => {
        const repos = setUp();
        const migrations = "apps/base-app/src/migrations/x.ts";
        release(repos.template, "v1.1.0", {
            "apps/base-app/src/lib/x.ts": "process.env.NEW_THING;\nenv.OTHER_THING\n", "apps/base-app/src/__tests__/x.test.ts": "process.env.ONLY_TEST",
            [migrations]: 'id: "2027-01-01-add-x",', ".github/workflows/deploy-staging.yml": "on: push # ${{ secrets.NEW_KEY }}\n", "CHANGELOG.md": CHANGELOG,
        });
        const result = next(repos);
        const facts = readFacts(repos.app, result);
        expect(facts).toMatchObject({ settings: ["NEW_KEY", "NEW_THING", "OTHER_THING"], migrations: ["2027-01-01-add-x"], workflows: [".github/workflows/deploy-staging.yml"] });
        const { title, body } = describeUpdate(result, facts);
        expect(title).toBe("Update the template to v1.1.0");
        for (const text of ["One,", "NEW_THING", "2027-01-01-add-x", "never with squash"]) expect(body).toContain(text);
        expect(body).not.toContain("major version");
        // Nothing in the changelog can hide the warnings.
        expect(body.indexOf("Back up the database")).toBeLessThan(body.indexOf("One,"));
    });
});

describe("publishing", () => {
    function prepared(files) {
        const repos = setUp();
        const origin = path.join(repos.base, "origin.git");
        git(repos.base, ["clone", "--quiet", "--bare", repos.app, origin]);
        git(repos.app, ["remote", "set-url", "origin", origin]);
        release(repos.template, "v1.1.0", files);
        fetchTemplate(repos.app, repos.template);
        const folder = path.join(repos.base, "result");
        return { ...repos, origin, folder, result: writeResult(repos.app, folder, "main") };
    }
    const fakeGh = (answers) => vi.fn((args) => JSON.stringify(answers[args.slice(0, 2).join(" ")] ?? []));
    const commands = (gh) => gh.mock.calls.map(([args]) => args.slice(0, 2).join(" "));

    it("pushes the merge and opens one pull request", () => {
        const { app, folder, origin, result } = prepared({ [CORE]: "new\n" });
        const gh = fakeGh({});
        publishPullRequest(app, folder, { gh, log: vi.fn() });
        expect(commitOf(origin, "refs/heads/template-update/v1.1.0")).toBe(result.commit);
        expect(commands(gh)).toEqual(["pr list", "pr create"]);
    });
    it.each([["CLOSED", "no more updates"], ["MERGED", "npm run template:update"]])("asks for help when a pull request is %s and nothing would ever follow", (state, text) => {
        const { app, template, folder } = prepared({ [CORE]: "new\n" });
        release(template, "v2.0.0", { [CORE]: "newer\n" });
        fetchTemplate(app, template);
        expect(writeResult(app, folder, "main").target.name).toBe("v1.1.0");
        const gh = fakeGh({ "pr list": [{ state, url: "u", baseRefName: "main", isCrossRepository: false }] });
        publishPullRequest(app, folder, { gh, log: vi.fn() });
        publishIssue(folder, { gh, log: vi.fn() });
        expect(commands(gh)).toEqual(["pr list", "issue list", "issue create"]);
        expect(fs.readFileSync(path.join(folder, "body.md"), "utf8")).toContain(text);
    });
    it("stops at a branch that is a merge of the version but dropped its content", () => {
        const { app, folder } = prepared({ "package-lock.json": lock({ p2: "1.0.1" }) });
        const fake = git(app, ["commit-tree", "-p", "HEAD", "-p", "refs/template/tags/v1.1.0", "-m", "x", "HEAD^{tree}"]).trim();
        git(app, ["push", "--quiet", "origin", `${fake}:refs/heads/template-update/v1.1.0`]);
        expect(() => publishPullRequest(app, folder, { gh: fakeGh({}), log: vi.fn() })).toThrow("holds something else");
    });
    it.each(["OPEN", "CLOSED"])("leaves a pull request alone that is %s", (state) => {
        const { app, folder, origin } = prepared({ [CORE]: "new\n" });
        const gh = fakeGh({ "pr list": [{ state, url: "u", baseRefName: "main", isCrossRepository: false }] });
        publishPullRequest(app, folder, { gh, log: vi.fn() });
        expect(commands(gh)).toEqual(["pr list"]);
        expect(git(origin, ["branch", "--list", "template-update/*"])).toBe("");
    });
    it("is not held up by a pull request to another branch", () => {
        const { app, folder } = prepared({ [CORE]: "new\n" });
        const gh = fakeGh({ "pr list": [{ state: "CLOSED", url: "u", baseRefName: "feature", isCrossRepository: false }] });
        publishPullRequest(app, folder, { gh, log: vi.fn() });
        expect(commands(gh)).toEqual(["pr list", "pr create"]);
    });
    it("uses a branch an earlier run left behind", () => {
        const { app, folder, result, origin } = prepared({ [CORE]: "new\n" });
        git(app, ["push", "--quiet", "origin", `${result.commit}:refs/heads/template-update/v1.1.0`]);
        commit(app, { [BRAND]: "later\n" });
        writeResult(app, folder, "main");
        const gh = fakeGh({});
        publishPullRequest(app, folder, { gh, log: vi.fn() });
        expect(commands(gh)).toEqual(["pr list", "pr create"]);
        expect(commitOf(origin, "template-update/v1.1.0")).toBe(result.commit);
    });
    it("stops at a branch that holds something else, and leaves it as it is", () => {
        const { app, folder, origin } = prepared({ [CORE]: "new\n" });
        git(origin, ["branch", "template-update/v1.1.0", "main"]);
        const gh = fakeGh({});
        expect(() => publishPullRequest(app, folder, { gh, log: vi.fn() })).toThrow("holds something else");
        expect(commands(gh)).toEqual(["pr list"]);
        expect(commitOf(origin, "template-update/v1.1.0")).toBe(commitOf(origin, "main"));
    });
    it("asks for help once, and closes the question later", () => {
        const { app, template, folder } = prepared({ [CORE]: "new\n" });
        commit(app, { [CORE]: "mine\n" });
        fetchTemplate(app, template);
        expect(writeResult(app, folder, "main").outcome).toBe("blocked");
        const first = fakeGh({});
        publishPullRequest(app, folder, { gh: first, log: vi.fn() });
        publishIssue(folder, { gh: first, log: vi.fn() });
        expect(commands(first)).toEqual(["issue list", "issue create"]);
        const issue = { number: 7, title: HELP_TITLE, body: fs.readFileSync(path.join(folder, "body.md"), "utf8") };
        const again = fakeGh({ "issue list": [issue] });
        publishIssue(folder, { gh: again, log: vi.fn() });
        expect(commands(again)).toEqual(["issue list"]);
        git(app, ["revert", "--no-edit", "HEAD"]);
        writeResult(app, folder, "main");
        const settled = fakeGh({ "issue list": [issue] });
        publishIssue(folder, { gh: settled, log: vi.fn() });
        expect(commands(settled)).toEqual(["issue list", "issue close"]);
    });
});
