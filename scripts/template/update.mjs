// Brings a new template version into an app. docs/template-updates.md
//   npm run template:update           on your computer: merges into the current branch
// In the workflow (.github/workflows/template-update.yml), with a folder for the result:
//   update.mjs prepare <folder>       merges aside and writes what to publish; needs no rights
//   update.mjs pull-request <folder>  pushes the branch and opens the pull request
//   update.mjs issue <folder>         opens, updates or closes the issue that asks for help
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { commitOf, fetchTemplate, findBaseline, git, isMain, listFiles, parseVersion, versionRef } from "./boundary.mjs";
import { mergeAside, mergeWithoutCommit, prepareUpdate, verifyMerge } from "./merge.mjs";
import { HELP_FOOTER, HELP_TITLE, branchName, describeEnded, describeProblem, describeUpdate, readFacts } from "./messages.mjs";

/** Result and texts of one run, for the publishing step. */
export function writeResult(root, folder, baseBranch) {
    const result = prepareUpdate(root);
    const text = result.outcome === "ready" ? describeUpdate(result, readFacts(root, result)) : result.outcome === "current" ? undefined : describeProblem(result, baseBranch);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, "result.json"), JSON.stringify({ outcome: result.outcome, commit: result.commit, target: result.target?.name, later: result.later?.name, branch: result.target && branchName(result.target), baseBranch, title: text?.title }));
    if (text) fs.writeFileSync(path.join(folder, "body.md"), text.body);
    return result;
}

const runGh = (args) => execFileSync("gh", args, { encoding: "utf8" });
const PUSH_WITH_GH = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];

/** A branch from an earlier run that broke off. Anything else is someone's work, which this text would not describe. */
function checkExistingBranch(root, url, { branch, target }) {
    git(root, [...PUSH_WITH_GH, "fetch", "--quiet", "--no-tags", url, `refs/heads/${branch}`]);
    const commit = commitOf(root, "FETCH_HEAD");
    try {
        const version = parseVersion(target);
        const base = commitOf(root, `${commit}^1`);
        verifyMerge(root, base, commit, version);
        const again = mergeAside(root, base, findBaseline(root, base), version);
        if (!again.commit || git(root, ["diff", "--name-only", again.commit, commit]).trim()) throw new Error("Not what this job would have made");
    } catch (error) {
        throw new Error(`The branch ${branch} exists and holds something else. Open its pull request yourself, or delete it and run this again.`, { cause: error });
    }
}

const readResult = (folder) => JSON.parse(fs.readFileSync(path.join(folder, "result.json"), "utf8"));

/** Closed by the owner, that version is skipped; but then nobody may wait for one that never comes. */
function handleKnown(pull, result, folder, log) {
    log(`${pull.url} is ${pull.state.toLowerCase()}: nothing to publish.`);
    if (pull.state === "OPEN" || (pull.state === "CLOSED" && !result.later)) return;
    fs.writeFileSync(path.join(folder, "result.json"), JSON.stringify({ ...result, outcome: "ended" }));
    fs.writeFileSync(path.join(folder, "body.md"), `${describeEnded({ ...result, ...pull })}\n\n${HELP_FOOTER}`);
}

function openPullRequest(root, folder, gh, log) {
    const result = readResult(folder);
    const { commit, branch, target, baseBranch, title } = result;
    const known = JSON.parse(gh(["pr", "list", "--head", branch, "--state", "all", "--json", "state,url,baseRefName,isCrossRepository"])).filter((pull) => !pull.isCrossRepository && pull.baseRefName === baseBranch);
    if (known.length > 0) return handleKnown(known.find((pull) => pull.state === "OPEN") ?? known[0], result, folder, log);
    const url = git(root, ["remote", "get-url", "origin"]).trim();
    const pushed = git(root, [...PUSH_WITH_GH, "ls-remote", "--heads", url, `refs/heads/${branch}`]).trim();
    // Never forced.
    if (pushed) checkExistingBranch(root, url, { branch, target });
    else git(root, [...PUSH_WITH_GH, "push", "--quiet", url, `${commit}:refs/heads/${branch}`]);
    log(gh(["pr", "create", "--base", baseBranch, "--head", branch, "--title", title, "--body-file", path.join(folder, "body.md")]).trim());
}

const findHelpIssue = (gh) => JSON.parse(gh(["issue", "list", "--state", "open", "--limit", "500", "--json", "number,title,body"])).find((issue) => issue.title === HELP_TITLE);

function askForHelp(bodyFile, gh, log) {
    const open = findHelpIssue(gh);
    if (!open) return log(gh(["issue", "create", "--title", HELP_TITLE, "--body-file", bodyFile]).trim());
    if (open.body.replace(/\r\n/g, "\n").trim() !== fs.readFileSync(bodyFile, "utf8").trim()) gh(["issue", "edit", String(open.number), "--body-file", bodyFile]);
    log(`Issue #${open.number} says what is needed.`);
}

function closeHelpIssue(gh) {
    const open = findHelpIssue(gh);
    if (open) gh(["issue", "close", String(open.number), "--comment", "There is nothing to settle at the moment."]);
}

/** Needs the GitHub App: the built-in token may not push workflow files, and its pull requests start no checks. */
export function publishPullRequest(root, folder, { gh = runGh, log = console.log } = {}) {
    if (readResult(folder).outcome === "ready") openPullRequest(root, folder, gh, log);
}

/** The built-in token is enough here. */
export function publishIssue(folder, { gh = runGh, log = console.log } = {}) {
    if (["conflict", "blocked", "ended"].includes(readResult(folder).outcome)) askForHelp(path.join(folder, "body.md"), gh, log);
    else closeHelpIssue(gh);
}

/** `a/b/c` gives `a`, `a/b` and `a/b/c`. */
const withParents = (file) => file.split("/").map((_, index, parts) => parts.slice(0, index + 1).join("/"));

/** Git overwrites a file it ignores without a word when a version brings one with that name. */
function refuseToOverwrite(root, base, target) {
    // Upper and lower case count as the same name, as on Windows.
    const tracked = new Set(listFiles(root, base).flatMap((file) => withParents(file.toLowerCase())));
    const isInTheWay = (place, file) => {
        const found = !tracked.has(place.toLowerCase()) && fs.statSync(path.join(root, place), { throwIfNoEntry: false });
        return found && (place === file || !found.isDirectory());
    };
    const inTheWay = [...new Set(listFiles(root, versionRef(target)).flatMap((file) => withParents(file).filter((place) => isInTheWay(place, file))))];
    if (inTheWay.length > 0) throw new Error(`Template ${target.name} brings files that exist here outside git. Move them away first: ${inTheWay.join(", ")}`);
}

function describeBranch(root) {
    const branch = git(root, ["branch", "--show-current"]).trim();
    return branch ? `the branch "${branch}"` : "the checked-out commit (no branch is checked out: make one with git switch -c <name>, or the merge is lost)";
}

/** Merges into the checked-out branch and leaves only the real conflicts to settle. */
export function updateHere(root, log = console.log) {
    if (git(root, ["status", "--porcelain", "--untracked-files=no"]).trim()) throw new Error("There are unsaved changes. Commit them first.");
    const base = commitOf(root, "HEAD");
    const result = prepareUpdate(root, base);
    if (result.outcome === "current") return log("This app has the newest template version.");
    // A version whose files are here without git knowing: merged once more, it is known and complete.
    const again = result.blocker?.reason === "squashed" ? result.blocker.version : undefined;
    if (result.outcome === "blocked" && !again) return log(describeProblem(result, "main").body);
    const target = again ?? result.target;
    refuseToOverwrite(root, base, target);
    log(`Merging template ${target.name} into ${describeBranch(root)}.`);
    const baseline = findBaseline(root, base);
    const { editedByBoth } = readFacts(root, { base, baseline, target });
    const unmerged = mergeWithoutCommit(root, base, baseline, target);
    // Git may find no conflict where the result still differs from the template without a record.
    const conflicts = unmerged.length === 0 && result.outcome === "conflict" ? result.files : unmerged;
    if (conflicts.length === 0) git(root, ["commit", "--quiet", "--no-edit"]);
    if (editedByBoth.length > 0) log(`This version also changed files you recorded as edited. Read them, git may have combined both without asking:\n  ${editedByBoth.join("\n  ")}`);
    log(conflicts.length === 0 ? `Merged template ${target.name}. Now run: npm ci, npm run check:template, npm run typecheck, npm test` : `Settle these files, then "git add" them and "git commit":\n  ${conflicts.join("\n  ")}`);
    log(`Last, read CHANGELOG.md${result.current ? `, every entry after ${result.current.name}` : ""}: the part "Check in your app" says what to look at here.`);
}

if (isMain(import.meta)) {
    const root = path.join(import.meta.dirname, "../..");
    const [command, folder] = process.argv.slice(2);
    if (command === "pull-request") publishPullRequest(root, folder);
    else if (command === "issue") publishIssue(folder);
    else if (command === "prepare") {
        fetchTemplate(root);
        const { outcome, target } = writeResult(root, folder, process.env.BASE_BRANCH);
        console.log(`${target?.name ?? "No newer version"}: ${outcome}`);
        fs.appendFileSync(process.env.GITHUB_OUTPUT, `outcome=${outcome}\n`);
    } else {
        fetchTemplate(root);
        updateHere(root);
    }
}
