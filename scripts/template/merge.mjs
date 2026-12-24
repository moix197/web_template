// Merges a template version into an app without touching the app's own places.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
    changedFiles, checkApp, commitOf, compareCore, compareVersions, findBaseline, git, gitSays, isAppOwned, isRemovable, listFiles, listVersions, splitNul, versionRef,
} from "./boundary.mjs";

/**
 * The version to take next: the newest of the app's major version, and only when
 * there is none the newest of the next major. A major version may remove what the
 * one before it still kept, so none is skipped.
 */
export function pickTarget(current, versions) {
    const newer = current ? versions.filter((version) => compareVersions(version, current) > 0) : versions;
    if (newer.length === 0) return undefined;
    const majors = newer.map((version) => version.parts[0]);
    const major = current && majors.includes(current.parts[0]) ? current.parts[0] : Math.min(...majors);
    return newer.filter((version) => version.parts[0] === major).toSorted(compareVersions).at(-1);
}

const unmergedFiles = (dir) => splitNul(git(dir, ["diff", "--name-only", "--diff-filter=U", "-z"]));

/** Runs a git command on exactly these files; names with brackets are not patterns. */
function onFiles(dir, args, files) {
    if (files.length === 0) return;
    git(dir, [...args, "--pathspec-from-file=-", "--pathspec-file-nul"], { input: files.join("\0"), env: { GIT_LITERAL_PATHSPECS: "1" } });
}

/** Puts the app's own places back exactly as `base` has them, whatever the merge did there. */
function keepAppPlaces(dir, base) {
    const own = listFiles(dir, base).filter(isAppOwned);
    const known = new Set(own);
    const merged = [...new Set(splitNul(git(dir, ["ls-files", "-z"])))];
    onFiles(dir, ["rm", "-f", "-q"], merged.filter((file) => isAppOwned(file) && !known.has(file)));
    onFiles(dir, ["checkout", "-q", base], own);
}

/** Keeps out the files the app may delete, and did. */
function keepRemovals(dir, base, baseline) {
    const present = new Set(listFiles(dir, base));
    const offered = new Set(listFiles(dir, baseline));
    const merged = [...new Set(splitNul(git(dir, ["ls-files", "-z"])))];
    onFiles(dir, ["rm", "-f", "-q"], merged.filter((file) => isRemovable(file) && offered.has(file) && !present.has(file)));
}

/** Merges without committing. Returns the files a person has to settle. */
export function mergeWithoutCommit(dir, base, baseline, target) {
    try {
        // Without rename detection: it would carry a change of core into a similar file of the app, or back.
        git(dir, ["-c", "merge.renames=false", "-c", "rerere.enabled=false", "merge", "--no-ff", "--no-commit", "-m", mergeMessage(target), versionRef(target)]);
    } catch (error) {
        // Exit code 1 is a conflict, or a merge git refused to start.
        if (error.status !== 1 || !gitSays(dir, ["rev-parse", "--verify", "--quiet", "MERGE_HEAD"])) throw error;
    }
    keepAppPlaces(dir, base);
    keepRemovals(dir, base, baseline);
    const conflicts = unmergedFiles(dir);
    writePreparedMessage(dir, target, conflicts);
    return conflicts;
}

const mergeMessage = (target) => `Merge template ${target.name}`;

/** Git's own text for the coming commit also lists the conflicts that are settled by now. */
function writePreparedMessage(dir, target, conflicts) {
    const file = path.resolve(dir, git(dir, ["rev-parse", "--git-path", "MERGE_MSG"]).trim());
    const list = conflicts.map((conflict) => `#\t${conflict}\n`).join("");
    fs.writeFileSync(file, `${mergeMessage(target)}\n${list && `\n# Conflicts:\n${list}`}`);
}

const BOT = ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"];

/** Merges in a folder of its own, so the app's files (and these scripts) stay as they are. */
export function mergeAside(root, base, baseline, target) {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "template-update-")), "merge");
    git(root, ["worktree", "add", "--quiet", "--detach", dir, base]);
    try {
        const conflicts = mergeWithoutCommit(dir, base, baseline, target);
        if (conflicts.length > 0) return { conflicts };
        git(dir, [...BOT, "commit", "--quiet", "--no-verify", "-m", mergeMessage(target)]);
        return { conflicts, commit: commitOf(dir, "HEAD") };
    } finally {
        git(root, ["worktree", "remove", "--force", dir]);
        fs.rmSync(path.dirname(dir), { recursive: true, force: true });
    }
}

/** Why the core of `base` differs from its template version, when git can tell. */
function explainDifference(root, base, versions, current) {
    const equal = versions.filter((version) => compareCore(root, base, commitOf(root, versionRef(version))).unrecorded.length === 0);
    // The oldest that fits: a later one may bring something this comparison leaves out, such as a recorded file.
    const newer = equal.find((version) => !current || compareVersions(version, current) > 0);
    if (newer) return { reason: "squashed", version: newer };
    const older = equal.findLast((version) => current && compareVersions(version, current) < 0);
    return older ? { reason: "rolled-back", version: older } : { reason: "core-edited" };
}

/** Stops an update that would hide a problem the app already has. */
function findBlocker(root, base, versions) {
    const state = checkApp(root, base);
    if (state.rolledBackTo) return { reason: "rolled-back", recorded: true, version: { name: state.rolledBackTo } };
    if (state.undone) return { reason: "rolled-back", ...state.undone };
    if (state.unrecorded.length === 0) return undefined;
    return { ...explainDifference(root, base, versions, state.version), files: state.unrecorded, has: state.version ? versionRef(state.version) : state.baseline };
}

/** The last word before anything is published: what must be true of every update. */
export function verifyMerge(root, base, commit, target) {
    const parents = git(root, ["show", "--no-patch", "--format=%P", commit]).trim().split(" ");
    const expected = [base, commitOf(root, versionRef(target))];
    if (parents.join() !== expected.join()) throw new Error("The update is not a merge of the app and the template version");
    const touched = changedFiles(root, base, commit).filter(isAppOwned);
    if (touched.length > 0) throw new Error(`The update would change the app's own files: ${touched.join(", ")}`);
    return compareCore(root, commit, expected[1]);
}

function mergeNext(root, { base, current, target }) {
    const baseline = findBaseline(root, base);
    const common = { base, current, target, baseline };
    const { conflicts, commit } = mergeAside(root, base, baseline, target);
    if (conflicts.length > 0) return { ...common, outcome: "conflict", files: conflicts };
    const { unrecorded, stale } = verifyMerge(root, base, commit, target);
    if (unrecorded.length > 0) return { ...common, outcome: "conflict", files: unrecorded };
    return { ...common, outcome: "ready", commit, stale };
}

/** Merges the next version, if there is one. Nothing leaves this computer. */
export function prepareUpdate(root, base = commitOf(root, "HEAD")) {
    const versions = listVersions(root);
    const current = listVersions(root, base).at(-1);
    const target = pickTarget(current, versions);
    const blocker = findBlocker(root, base, versions);
    const blocked = { base, current, target, outcome: "blocked", blocker };
    // An app that went back on purpose has nothing to do until there is something newer.
    if (!target) return blocker && !blocker.recorded ? blocked : { outcome: "current", current };
    // After a squash git still merges from the older version: often without a conflict, and then nothing is missing.
    if (blocker && blocker.reason !== "squashed") return blocked;
    const merged = mergeNext(root, { base, current, target });
    if (blocker && merged.outcome !== "ready") return blocked;
    const later = versions.findLast((version) => compareVersions(version, target) > 0);
    return { ...merged, later };
}
