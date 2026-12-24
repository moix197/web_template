// What the owner reads about an update: the pull request, or the issue when it needs help.
import { LOCKFILE, PATCHES_FILE, TEMPLATE_REPO, changedFiles, commitOf, compareVersions, git, isAppOwned, listFiles, parseVersion, readPatches, versionRef } from "./boundary.mjs";

/** GitHub refuses a text over 65,536 characters. */
const CHANGELOG_LIMIT = 40_000;
const LIST_LIMIT = 50;

export const branchName = (target) => `template-update/${target.name}`;

/** Text of another repository: its `#12` and `@name` must not close issues or call people here. */
export const defuse = (text) => text.replace(/([#@]|\bGH-|\/(?:issues|pull)\/)(?=\w)/gi, "$1\u200B").replace(/<(?=[!/?a-z])/gi, "<\u200B");

const code = (text) => `\`${text.replace(/[`\r\n]/g, "")}\``;
function bullets(items) {
    const rest = items.length - LIST_LIMIT;
    return items.slice(0, LIST_LIMIT).map((item) => `- ${code(item)}`).join("\n") + (rest > 0 ? `\n- and ${rest} more` : "");
}
const shell = (lines) => `\`\`\`bash\n${lines.join("\n")}\n\`\`\``;

/** The entries of CHANGELOG.md after `current`, up to `target`, newest first. */
export function readChangelog(text, current, target) {
    const parts = text.replace(/\r\n/g, "\n").split(/^(?=## )/m);
    return parts
        .filter((part) => {
            const name = /^## \[?v?(\d+\.\d+\.\d+)\b/.exec(part)?.[1];
            const version = name && parseVersion(`v${name}`);
            return version && compareVersions(version, target) <= 0 && (!current || compareVersions(version, current) > 0);
        })
        .map((part) => part.trim())
        .join("\n\n");
}

/** Every match of `pattern` in some files of a commit. */
function findAll(root, commit, pattern, paths) {
    try {
        return new Set(git(root, ["grep", "-hoE", pattern, commit, "--", ...paths]).split("\n").filter(Boolean));
    } catch (error) {
        if (error.status === 1) return new Set();
        throw error;
    }
}

const CORE_CODE = ["apps/*.ts", "apps/*.tsx", "apps/*.mjs", "packages/*.ts", "packages/*.tsx", "packages/*.mjs", ":!*/__tests__/*", ":!packages/product/*"];
const NAME = "[A-Z][A-Z0-9]*_[A-Z0-9_]+";

function readSettingNames(root, commit) {
    const found = [
        ...findAll(root, commit, `\\benv\\.${NAME}`, CORE_CODE),
        ...findAll(root, commit, `"${NAME}"`, ["apps/base-app/src/config/env/"]),
        ...findAll(root, commit, `\\b(secrets|vars)\\.${NAME}`, [".github/workflows/"]),
    ];
    return new Set(found.map((match) => match.replace(/^.*\.|"/g, "")));
}

const readMigrationIds = (root, commit) =>
    new Set([...findAll(root, commit, `\\bid: *"[0-9]{4}-[0-9]{2}-[0-9]{2}-[a-z0-9-]+"`, ["apps/base-app/src/migrations/"])].map((match) => match.split('"')[1]));

const added = (before, after) => [...after].filter((item) => !before.has(item)).toSorted();

/** What the version changes that a person should know, read from the code itself. */
export function readFacts(root, { base, baseline, target }) {
    const to = commitOf(root, versionRef(target));
    const changed = changedFiles(root, baseline, to);
    const { edits } = readPatches(root, base);
    const hasChangelog = listFiles(root, to).includes("CHANGELOG.md");
    return {
        changelog: hasChangelog ? git(root, ["show", `${to}:CHANGELOG.md`]) : "",
        settings: added(readSettingNames(root, baseline), readSettingNames(root, to)),
        migrations: added(readMigrationIds(root, baseline), readMigrationIds(root, to)),
        workflows: changed.filter((file) => file.startsWith(".github/workflows/")),
        editedByBoth: changed.filter((file) => Object.hasOwn(edits, file)),
        examples: changed.filter(isAppOwned),
    };
}

function describeMajor(current, target) {
    if (!current || current.parts[0] === target.parts[0]) return "";
    return `**This is a major version: the app has to change something.** Follow "Your app must" below. Before you merge it, ${code(current.name)} must have run in production, because this version may remove what that one still kept.\n\n`;
}

const section = (title, body) => (body ? `### ${title}\n\n${body}\n\n` : "");
const listOrNone = (items) => (items.length > 0 ? bullets(items) : "None found.");

export function describeUpdate({ current, target, stale }, facts) {
    // Its headings go below the ones of this text.
    const all = defuse(readChangelog(facts.changelog, current, target)).replace(/^#+ /gm, "##$&");
    const changelog = all.length > CHANGELOG_LIMIT ? `${all.slice(0, CHANGELOG_LIMIT)}\n\n(shortened)` : all;
    const title = `Update the template to ${target.name}`;
    const body =
        `Brings this app from ${current ? code(current.name) : "an unreleased template"} to ${code(target.name)} of [the template](https://github.com/${TEMPLATE_REPO}/tree/${target.name}). The app's own places are exactly as they were.\n\n` +
        describeMajor(current, target) +
        `> **Merge this with "Create a merge commit", never with squash or rebase.** Otherwise git forgets this update and the next one conflicts everywhere.\n\n` +
        section("New settings the code reads", `${listOrNone(facts.settings)}\n\n"What is new" below says which ones this app needs.`) +
        section("Database migrations", facts.migrations.length > 0 ? `${bullets(facts.migrations)}\n\nThey run once, when the new version first starts, and do not run backwards. **Back up the database first**, and never point a preview at the live database.` : "None.") +
        section("Your recorded core edits that this version also changed", facts.editedByBoth.length > 0 ? `${bullets(facts.editedByBoth)}\n\nGit combined both without a conflict. Read these files before you merge.` : "") +
        section("Recorded edits you can drop", stale.length > 0 ? `${bullets(stale)}\n\nThey equal the template now: it took over the same change, or a file you had deleted came back. In the second case delete it again. Otherwise remove them from ${code(PATCHES_FILE)} on this branch; until then the boundary check fails.` : "") +
        section("Workflow files that changed", facts.workflows.length > 0 ? `${bullets(facts.workflows)}\n\nA new workflow file starts switched on. Switch it off if this app does not use it.` : "") +
        section("Changed only in the template's example", facts.examples.length > 0 ? `${bullets(facts.examples)}\n\nNone of this came in: this app's places are as they were. When something it used moved there, "What is new" says so.` : "") +
        // Last, so nothing in it can hide what stands above.
        section("What is new", changelog || "The template's CHANGELOG.md has no entry for this version.");
    return { title, body };
}

const updateByHand = (branch, baseBranch) =>
    shell(["git fetch origin", `git switch -c ${branch} "origin/${baseBranch}"`, "npm run template:update", "# only if it names files to settle: settle them, then", "git add <the files>", "git commit", "# in any case:", `git push -u origin ${branch}`]);
/** How to get the template's library versions back without losing the app's own packages. */
export const repairLockfile = (ref) => `${code(`git checkout ${ref} -- ${LOCKFILE}`)}, then ${code("npm install --package-lock-only --ignore-scripts")}`;

function describeConflict({ target, files }, baseBranch) {
    return (
        `Template ${code(target.name)} and this app changed the same lines, so it was not merged. Nothing in the app changed.\n\nTo settle:\n\n${bullets(files)}\n\n` +
        `On your computer, in an up-to-date checkout without unsaved changes:\n\n` +
        updateByHand(branchName(target), baseBranch) +
        `\n\nThen open a pull request and merge it with a merge commit. If ${code(LOCKFILE)} is one of the files: ${repairLockfile(versionRef(target))}.`
    );
}

const BLOCKERS = {
    squashed: ({ version }, baseBranch) =>
        `The core files of template ${code(version.name)} are here, but git does not know they came from it: that update was merged with squash or rebase, or copied by hand. The next one conflicts because of that.\n\nMerge ${code(version.name)} once more. This also brings whatever of it is still missing:\n\n` +
        updateByHand(`template-again/${version.name}`, baseBranch) +
        `\n\nRead the recorded files it names: git may have put the template's line back where you had chosen another one. Open a pull request, merge it with a merge commit, and switch squash and rebase merging off in the repository settings. The next run then offers the new version.`,
    "rolled-back": ({ version, revert }) =>
        `This app went back to template ${code(version.name)}. Git still counts the newer version as merged, so the next update would leave out everything that was undone, without a word.\n\n${parseVersion(version.name) ? `To stay there for now, record it in ${code(PATCHES_FILE)}: ${code(`"rolledBackTo": "${version.name}"`)}. ` : ""}To go forward again, take the undone version back:\n\n` +
        shell([...(revert ? [`git revert ${revert}`] : ["git log --oneline --grep='^This reverts commit'   # find the commit that undid the update", "git revert <that commit>"]), `# remove "rolledBackTo" from ${PATCHES_FILE}, if it is there, and commit`, "npm run check:template"]) +
        `\n\n${revert ? `If its changes are back already, say so instead: ${code(`git commit --allow-empty -m "This reverts commit ${revert}."`)}.\n\n` : ""}Merge that with a merge commit. The next run then offers the new version. To go live with both at once, run ${code("npm run template:update")} on the same branch before you merge it.`,
    "core-edited": ({ files, has }) =>
        `These core files differ from the template version this app has, and nobody recorded why:\n\n${bullets(files)}\n\nMove each change to the product folder, or record it with its reason in ${code(PATCHES_FILE)}. ${files.includes(LOCKFILE) ? `${code(LOCKFILE)} holds an older version of a library than the template, or cannot be read. Run ${code("npm run check:template")}, then ${repairLockfile(has)}. ` : ""}If an update was undone here, take it back first ("Going back" in docs/template-updates.md). ${code("npm run check:template")} shows when all is well.`,
};

function describeBlocker({ target, blocker }, baseBranch) {
    const start = target ? `Template ${code(target.name)} is waiting. It was not merged, because something in this app has to be put right first. Nothing in the app changed.` : "Something in this app has to be put right before the next template version can come in.";
    return `${start}\n\n${BLOCKERS[blocker.reason](blocker, baseBranch)}`;
}

/** The pull request of this version is over, but the app does not have the version. */
export function describeEnded({ state, url, target, later, baseBranch }) {
    if (state === "MERGED") return `${url} was merged, but git does not know that this app has template ${code(target)}: it was merged with squash or rebase. Merge the version once more; this also brings back what was undone since:\n\n${updateByHand(`template-again/${target}`, baseBranch)}\n\nOpen a pull request and merge it with a merge commit.`;
    return `You closed ${url}, and template ${code(later)} is out. A major version comes only after the last one before it, so **this app gets no more updates** until it takes ${code(target)}. Reopen that pull request and merge it with a merge commit.`;
}

export const HELP_FOOTER = "This issue updates itself, and closes itself once there is nothing left to settle.";

export const HELP_TITLE = "The template update needs your help";

export function describeProblem(result, baseBranch) {
    const text = result.outcome === "conflict" ? describeConflict(result, baseBranch) : describeBlocker(result, baseBranch);
    return { title: HELP_TITLE, body: `${text}\n\n${HELP_FOOTER}` };
}
