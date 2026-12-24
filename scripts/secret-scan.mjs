// Scans every commit a push or an outside pull request brings, with gitleaks:
// also commits that arrive through a merge, and what was typed while merging.
//   secret-scan.mjs <gitleaks program>      in .github/workflows/secret-scan.yml
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import { git, gitSays, isMain } from "./template/boundary.mjs";

const NOTHING = /^0+$/;
const COMMIT = /^[0-9a-f]{40,64}$/;
/** Their pushes are always scanned in full, so a new branch need not repeat them. */
const PERMANENT = ["main", "develop"];

const hasCommit = (root, commit) => gitSays(root, ["rev-parse", "--verify", "--quiet", `${commit}^{commit}`]);

/** After a force push the old commit is on no branch, so the checkout does not bring it. */
function fetchCommit(root, commit) {
    try {
        git(root, ["fetch", "--quiet", "--no-tags", "origin", commit]);
    } catch {
        // GitHub no longer has it: hasCommit() says so, and more is scanned instead of less.
    }
}

function permanentBranchesExcept(root, ref) {
    return PERMANENT.filter((name) => ref !== `refs/heads/${name}`)
        .map((name) => `refs/remotes/origin/${name}`)
        .filter((name) => hasCommit(root, name))
        .map((name) => git(root, ["rev-parse", name]).trim());
}

/** The newest commit to scan, and the commits whose history is already known; `undefined` means everything. */
export function findRange(root, event) {
    if (event.schedule) return undefined;
    if (event.pull_request) return { to: event.pull_request.head.sha, known: [event.pull_request.base.sha] };
    const { before, after, ref } = event;
    if (!NOTHING.test(before) && !hasCommit(root, before)) fetchCommit(root, before);
    if (!NOTHING.test(before) && hasCommit(root, before)) return { to: after, known: [before] };
    // A new permanent branch is scanned whole: two pushed together would each count on the other.
    return { to: after, known: PERMANENT.some((name) => ref === `refs/heads/${name}`) ? [] : permanentBranchesExcept(root, ref) };
}

/** Only commit ids get in here, never a branch name or another text someone chose. */
export function toRevisions(range) {
    if (!range) return ["--all"];
    for (const commit of [range.to, ...range.known]) if (!COMMIT.test(commit)) throw new Error("Not a commit id");
    return [range.to, ...range.known.map((commit) => `^${commit}`)];
}

/**
 * How git shows the commits. A merge shows only what differs from git's own
 * result; its other changes are in its commits. Git cannot do that for a merge
 * of three or more branches, so those are shown whole, in a second round.
 */
export const ROUNDS = [["--full-history", "--remerge-diff"], ["--full-history", "--diff-merges=first-parent", "--min-parents=3"]];

/** Git's empty tree instead of the .gitattributes files: `*.ts -diff` in one of them would hide every such file from the scan. */
export const SCAN_ENV = { GIT_ATTR_SOURCE: "4b825dc642cb6eb9a060e54bf8d69288fbee4904" };

if (isMain(import.meta)) {
    const root = process.cwd();
    const revisions = toRevisions(findRange(root, JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"))));
    for (const round of ROUNDS) {
        const count = Number(git(root, ["rev-list", "--count", ...round.filter((option) => option.startsWith("--min")), ...revisions]));
        console.log(`Scanning ${count} commits (${round.at(-1)})`);
        if (count === 0) continue;
        const options = [...round, ...revisions].join(" ");
        const { status, error } = spawnSync(process.argv[2], ["git", "--no-banner", "--redact", "--verbose", `--log-opts=${options}`, root], { stdio: "inherit", env: { ...process.env, ...SCAN_ENV } });
        if (error) throw error;
        if (status !== 0) process.exitCode = 1;
    }
}
