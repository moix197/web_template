// Small real repositories for the tests: what matters there is what git does.
import { afterAll, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { checkApp, commitOf, fetchTemplate, git } from "../template/boundary.mjs";
import { reportApp } from "../template/check-boundary.mjs";
import { prepareUpdate } from "../template/merge.mjs";

vi.setConfig({ testTimeout: 60_000 });
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), "template-test-"));
afterAll(() => fs.rmSync(HOME, { recursive: true, force: true, maxRetries: 5 }));
Object.assign(process.env, { GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(HOME, "no-config") });

export const PATCHES = "packages/product/core-patches.json";
export const CORE = "packages/helpers/a.ts";
export const BRAND = "packages/product/brand.ts";
export const PAGE = "apps/base-app/src/app/api/product/visits/[id]/route.ts";
/** 30 numbered lines, some replaced: far enough apart, git merges them without a conflict. */
export const lines = (...changed) => Array.from({ length: 30 }, (_, index) => changed.find(([line]) => line === index)?.[1] ?? `line ${index}`).join("\n") + "\n";

/** A lockfile with 30 packages in version 1.0.0, some in another one. */
export const lock = (versions = {}) => JSON.stringify({ packages: Object.fromEntries(Array.from({ length: 30 }, (_, index) => [`node_modules/p${index}`, { version: versions[`p${index}`] ?? "1.0.0", resolved: `p${index}` }])) }, null, 4) + "\n";

/** Writes files (`null` deletes) and commits them. */
export function commit(dir, files, message = "change") {
    for (const [file, content] of Object.entries(files)) {
        const target = path.join(dir, file);
        if (content === null) fs.rmSync(target);
        else {
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, content);
        }
    }
    git(dir, ["add", "--all"]);
    git(dir, ["commit", "--quiet", "--allow-empty", "-m", message]);
    return commitOf(dir, "HEAD");
}

function createFirst(base) {
    const template = path.join(base, "template");
    fs.mkdirSync(template, { recursive: true });
    git(template, ["init", "--quiet", "--initial-branch=main"]);
    commit(template, {
        [CORE]: lines(), "packages/helpers/b.ts": "b\n", "package-lock.json": lock(), ".github/dependabot.yml": "version: 2\n", ".github/workflows/deploy-staging.yml": "on: push\n",
        [BRAND]: "Example\n", "packages/product/example.ts": "example\n", "CHANGELOG.md": "# Changelog\n\n## 1.0.0\n\nFirst.\n",
    });
    git(template, ["tag", "v1.0.0"]);
    const app = path.join(base, "app");
    git(base, ["clone", "--quiet", "--no-tags", template, app]);
    commit(app, { [BRAND]: "Acme\n", [PAGE]: "own route\n" });
}

const FIRST = path.join(HOME, "first");
let count = 0;
/** A template with v1.0.0, and an app made from it with a brand of its own. */
export function setUp() {
    if (count === 0) createFirst(FIRST);
    const base = path.join(HOME, String((count += 1)));
    fs.cpSync(FIRST, base, { recursive: true });
    return { base, template: path.join(base, "template"), app: path.join(base, "app") };
}

export const release = (template, name, files) => (commit(template, files, name), git(template, ["tag", name]));
export const read = (dir, file) => fs.readFileSync(path.join(dir, file), "utf8").replace(/\r\n/g, "\n");
export function next({ app, template }) {
    fetchTemplate(app, template);
    return prepareUpdate(app);
}
/** What "Create a merge commit" does with the update's pull request. */
export const accept = (app, result) => git(app, ["merge", "--quiet", "--no-ff", "-m", "Merge pull request", result.commit]);
export const isGreen = (app) => reportApp(checkApp(app, "HEAD")).ok;
