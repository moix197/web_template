// Scans every commit a push or an outside pull request brings, with gitleaks:
// also commits that arrive through a merge, and what was typed while merging.
//   secret-scan.mjs <gitleaks program>      in .github/workflows/secret-scan.yml
import { execFileSync, spawnSync } from "node:child_process";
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

/** The newest commit to scan, and the commits whose history is already known. */
export function findRange(root, event) {
    if (event.pull_request) return { to: event.pull_request.head.sha, known: [event.pull_request.base.sha] };
    const { before, after, ref } = event;
    if (!NOTHING.test(before) && !hasCommit(root, before)) fetchCommit(root, before);
    if (!NOTHING.test(before) && hasCommit(root, before)) return { to: after, known: [before] };
    // A new permanent branch is scanned whole: two pushed together would each count on the other.
    return { to: after, known: PERMANENT.some((name) => ref === `refs/heads/${name}`) ? [] : permanentBranchesExcept(root, ref) };
}

/** Only commit ids get in here, never a branch name or another text someone chose. */
export function toLogOptions({ to, known }) {
    for (const commit of [to, ...known]) if (!COMMIT.test(commit)) throw new Error("Not a commit id");
    // A merge shows only what differs from git's own result; its other changes are in its commits.
    return ["--full-history", "--remerge-diff", to, ...known.map((commit) => `^${commit}`)].join(" ");
}

if (isMain(import.meta)) {
    const root = process.cwd();
    const range = findRange(root, JSON.parse(fs.readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")));
    const options = toLogOptions(range);
    const count = execFileSync("git", ["rev-list", "--count", range.to, ...range.known.map((commit) => `^${commit}`)], { encoding: "utf8" }).trim();
    console.log(`Scanning ${count} commits, merged ones included`);
    const { status, error } = spawnSync(process.argv[2], ["git", "--no-banner", "--redact", "--verbose", `--log-opts=${options}`, root], { stdio: "inherit" });
    if (error) throw error;
    process.exitCode = status ?? 1;
}
