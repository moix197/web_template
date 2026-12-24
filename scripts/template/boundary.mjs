// Who owns which file, and which template version an app has. Shared by the
// boundary check, the update job and the new-startup script. docs/template-updates.md
import { execFileSync } from "node:child_process";
import path from "node:path";

export const TEMPLATE_REPO = "moix197/web_template";
export const TEMPLATE_URL = `https://github.com/${TEMPLATE_REPO}.git`;
export const PATCHES_FILE = "packages/product/core-patches.json";

/** The app's own places. The template never changes them after v1, and an update never does either. */
const APP_OWNED = [
    /^packages\/product\//i,
    /^apps\/base-app\/src\/app\/\(product\)\//i,
    /^apps\/base-app\/src\/app\/api\/product\//i,
    /^apps\/base-app\/public\/product\//i,
    /^apps\/base-app\/src\/__tests__\/(integration\/)?product\//i,
    // Names kept free for apps: their front page on GitHub and their own workflows.
    /^\.github\/README\.md$/i,
    /^\.github\/workflows\/app-[^/]+\.ya?ml$/i,
];

/** Files both sides change: an update merges them, and the check does not look at them. */
const SHARED = [
    // npm keeps one lockfile for all workspaces, so the packages of packages/product are listed in it.
    /^package-lock\.json$/,
    // Working notes. Each plan is a file of its own.
    /^plans\//,
    // The app's own false alarms of the secret scan.
    /^\.gitleaksignore$/,
];

/** Template files an app may delete. An update does not bring them back. */
const REMOVABLE = [".github/dependabot.yml", ".github/workflows/codeql.yml"];

/** Upper and lower case count as the same name: on Windows and Mac they are the same file. */
export const isAppOwned = (file) => APP_OWNED.some((rule) => rule.test(file));
const isShared = (file) => SHARED.some((rule) => rule.test(file));
export const isRemovable = (file) => REMOVABLE.includes(file);

/** Runs git and returns what it prints. Never through a shell, so no value can become a command. */
export function git(root, args, options = {}) {
    return execFileSync("git", ["-C", root, ...args], {
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        stdio: [options.input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
        ...options,
        env: { ...process.env, ...options.env },
    });
}

/** Whether a yes/no git command says yes. Exit code 1 is its "no"; anything else is a real error. */
export function gitSays(root, args) {
    try {
        git(root, args);
        return true;
    } catch (error) {
        if (error.status === 1) return false;
        throw error;
    }
}

/** Whether this file was started by hand rather than imported (`import.meta.main` needs Node 24). */
export const isMain = (meta) => process.argv[1] !== undefined && path.resolve(process.argv[1]) === meta.filename;

export const splitNul = (text) => text.split("\0").filter(Boolean);

/** `v1.2.3` only. Test versions such as `v1.2.3-rc.1` are not offered to apps. */
export function parseVersion(name) {
    const match = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(name);
    return match && { name, parts: match.slice(1).map(Number) };
}

export function compareVersions(a, b) {
    const difference = a.parts.map((part, index) => part - b.parts[index]).find((part) => part !== 0);
    return difference ?? 0;
}

/**
 * Brings the template's branches and versions into `refs/template/`, apart from
 * the app's own branches and tags, which may use the same names.
 */
export function fetchTemplate(root, url = TEMPLATE_URL) {
    git(root, [
        "fetch", "--quiet", "--no-tags", "--prune", url,
        "+refs/heads/main:refs/template/heads/main",
        "+refs/heads/develop*:refs/template/heads/develop*",
        "+refs/heads/release/*:refs/template/heads/release/*",
        "+refs/tags/v*:refs/template/tags/v*",
    ]);
}

export const versionRef = (version) => `refs/template/tags/${version.name}`;
export const commitOf = (root, ref) => git(root, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).trim();

/** Released versions, oldest first; with `mergedInto`, only those that commit contains. */
export function listVersions(root, mergedInto) {
    const filter = mergedInto ? [`--merged=${mergedInto}`] : [];
    return git(root, ["for-each-ref", ...filter, "--format=%(refname:lstrip=3)", "refs/template/tags/"])
        .split("\n")
        .map(parseVersion)
        .filter(Boolean)
        .sort(compareVersions);
}

/**
 * The template version an app undid with `git revert`, if it did not take it back
 * since. The content alone does not always show it: an update may have changed only
 * the lockfile or a recorded file.
 */
export function findUndoneVersion(root, commit, baseline) {
    const log = git(root, ["log", "--format=%H%x00%B%x01", commit, `^${baseline}`]);
    const reverts = log.split("\x01").flatMap((entry) => {
        const [id, message = ""] = entry.trim().split("\0");
        return [...message.matchAll(/^This reverts commit ([0-9a-f]{40})\b/gm)].map(([, undone]) => ({ id, undone }));
    });
    const isUndone = (id) => reverts.some((revert) => revert.undone === id && !isUndone(revert.id));
    for (const { undone, id } of reverts) {
        if (!gitSays(root, ["rev-parse", "--verify", "--quiet", `${undone}^2`])) continue;
        const brought = listVersions(root, undone).at(-1);
        const before = listVersions(root, `${undone}^1`).at(-1);
        if (brought && brought.name !== before?.name && !isUndone(id)) return { revert: id, version: before ?? { name: "an unreleased version" } };
    }
    return undefined;
}

/** The newest template commit an app has merged: what its core files must equal. */
export function findBaseline(root, commit) {
    const refs = git(root, ["for-each-ref", "--format=%(refname)", "refs/template/"]).split("\n").filter(Boolean);
    const shared = new Set(refs.flatMap((ref) => (gitSays(root, ["merge-base", commit, ref]) ? git(root, ["merge-base", "--all", commit, ref]).split("\n").filter(Boolean) : [])));
    if (shared.size === 0) throw new Error("This repository shares no history with the template (README of a new startup: docs/template-updates.md)");
    const newest = git(root, ["merge-base", "--independent", ...shared]).split("\n").filter(Boolean);
    if (newest.length === 1) return newest[0];
    // A version of a release branch and one of main: neither contains the other.
    const version = listVersions(root, commit).findLast((candidate) => newest.includes(commitOf(root, versionRef(candidate))));
    if (!version) throw new Error(`Cannot tell which template version is merged: ${newest.join(", ")}`);
    return commitOf(root, versionRef(version));
}

export const changedFiles = (root, from, to) => splitNul(git(root, ["diff", "--name-only", "--no-renames", "--ignore-submodules=none", "-z", from, to]));
export const listFiles = (root, commit) => splitNul(git(root, ["ls-tree", "-r", "--name-only", "-z", commit]));

const isPlainObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);

/** The app's record: core files it changed on purpose, and the version it went back to, if any. */
export function readPatches(root, commit) {
    if (!gitSays(root, ["cat-file", "-e", `${commit}^{commit}`])) throw new Error(`Unknown commit ${commit}`);
    if (!listFiles(root, commit).includes(PATCHES_FILE)) return { edits: {} };
    const value = JSON.parse(git(root, ["show", `${commit}:${PATCHES_FILE}`]));
    const unknown = isPlainObject(value) ? Object.keys(value).filter((key) => !["edits", "rolledBackTo"].includes(key)) : [""];
    if (unknown.length > 0) throw new Error(`${PATCHES_FILE} must look like { "edits": { "<file>": "<reason>" } }`);
    const { edits = {}, rolledBackTo } = value;
    if (!isPlainObject(edits)) throw new Error(`${PATCHES_FILE}: "edits" must look like { "<file>": "<reason>" }`);
    for (const [file, reason] of Object.entries(edits)) {
        if (typeof reason !== "string" || !reason.trim()) throw new Error(`${PATCHES_FILE}: "${file}" needs a reason`);
        if (isAppOwned(file) || isShared(file)) throw new Error(`${PATCHES_FILE}: "${file}" may be changed freely, remove it from the list`);
    }
    if (rolledBackTo !== undefined && !(typeof rolledBackTo === "string" && parseVersion(rolledBackTo))) throw new Error(`${PATCHES_FILE}: "rolledBackTo" must be a version such as "v1.0.0"`);
    return { edits, rolledBackTo };
}

/** Compares the core files of `commit` with the template at `baseline`. */
export function compareCore(root, commit, baseline) {
    const { edits } = readPatches(root, commit);
    const present = new Set(listFiles(root, commit));
    const changed = changedFiles(root, baseline, commit).filter((file) => !isAppOwned(file) && !isShared(file));
    return {
        unrecorded: changed.filter((file) => !Object.hasOwn(edits, file) && !(isRemovable(file) && !present.has(file))),
        stale: Object.keys(edits).filter((file) => !changed.includes(file)),
        recorded: Object.keys(edits),
    };
}

/** The app's check: core equals the merged template version, except for the recorded edits. */
export function checkApp(root, commit) {
    const { rolledBackTo } = readPatches(root, commit);
    const merged = listVersions(root, commit);
    if (rolledBackTo && !merged.some((version) => version.name === rolledBackTo)) throw new Error(`${PATCHES_FILE}: "rolledBackTo" names ${rolledBackTo}, which this app never had`);
    const baseline = rolledBackTo ? commitOf(root, `refs/template/tags/${rolledBackTo}`) : findBaseline(root, commit);
    return { baseline, rolledBackTo, version: merged.at(-1), ...compareCore(root, commit, baseline) };
}

/** The template's check: the app-owned places are as the last version left them. */
export function checkTemplate(root, commit) {
    const version = listVersions(root, commit).at(-1) ?? listVersions(root).at(-1);
    if (!version) return { version, changed: [] };
    return { version, changed: changedFiles(root, versionRef(version), commit).filter(isAppOwned) };
}
