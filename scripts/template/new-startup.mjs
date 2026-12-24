// Starts a startup: a private repository of its own that shares the template's history.
//   npm run new:startup -- <owner/name> <folder>          shows the steps
//   npm run new:startup -- <owner/name> <folder> --run    does them
// Deploys stay off. What to do by hand afterwards: docs/template-updates.md
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { TEMPLATE_REPO, TEMPLATE_URL, fetchTemplate, git, isMain, listVersions, versionRef } from "./boundary.mjs";

const DEPLOYS = ["deploy-staging.yml", "deploy-production.yml"];
const runGh = (args) => execFileSync("gh", args, { encoding: "utf8" });

function readPlan(args) {
    const [repo, folder] = args.filter((arg) => !arg.startsWith("--"));
    if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(repo ?? "") || !folder) throw new Error("Usage: npm run new:startup -- <owner/name> <folder> [--run]");
    if (repo === TEMPLATE_REPO) throw new Error("That is the template itself");
    return { repo, folder: path.resolve(folder), run: args.includes("--run") };
}

/** The template at its newest version, with `upstream` for reading only. */
function createCheckout(folder, templateUrl, originUrl) {
    git(".", ["clone", "--quiet", "--origin", "upstream", "--branch", "main", "--single-branch", "--no-tags", templateUrl, folder]);
    fetchTemplate(folder, templateUrl);
    const version = listVersions(folder).at(-1);
    if (!version) throw new Error("The template has no released version yet");
    git(folder, ["reset", "--quiet", "--hard", versionRef(version)]);
    git(folder, ["branch", "--unset-upstream"]);
    git(folder, ["remote", "set-url", "--push", "upstream", "DISABLED-never-push-to-the-template"]);
    git(folder, ["remote", "add", "origin", originUrl]);
    git(folder, ["rm", "--quiet", ".github/dependabot.yml"]);
    git(folder, ["commit", "--quiet", "-m", "chore: library updates come through the template"]);
    return version;
}

function configure(repo, gh) {
    gh(["api", "--method", "PATCH", `repos/${repo}`, "-F", "allow_merge_commit=true", "-F", "allow_squash_merge=false", "-F", "allow_rebase_merge=false", "--silent"]);
}

/** Every step leaves the repository without a running workflow until the last one. */
export function createStartup({ repo, folder }, { gh = runGh, log = console.log, templateUrl = TEMPLATE_URL, originUrl = `https://github.com/${repo}.git` } = {}) {
    if (fs.existsSync(folder)) throw new Error(`${folder} already exists`);
    const version = createCheckout(folder, templateUrl, originUrl);
    log(`1. ${folder} holds template ${version.name}`);
    gh(["repo", "create", repo, "--private"]);
    if (gh(["repo", "view", repo, "--json", "visibility", "--jq", ".visibility"]).trim() !== "PRIVATE") throw new Error(`${repo} is not private. Nothing was pushed.`);
    gh(["api", "--method", "PUT", `repos/${repo}/actions/permissions`, "-F", "enabled=false"]);
    configure(repo, gh);
    log(`2. ${repo} exists: private, merge commits only, Actions off`);
    git(folder, ["push", "--quiet", "--set-upstream", "origin", "HEAD:refs/heads/main"]);
    for (const workflow of DEPLOYS) gh(["workflow", "disable", workflow, "--repo", repo]);
    gh(["api", "--method", "PUT", `repos/${repo}/actions/permissions`, "-F", "enabled=true", "-f", "allowed_actions=all"]);
    log(`3. main is pushed, both deploy workflows are off, Actions is on\n\nNext: "A new startup" in docs/template-updates.md, from step 2.`);
}

if (isMain(import.meta)) {
    const plan = readPlan(process.argv.slice(2));
    if (plan.run) createStartup(plan);
    else console.log(`Would create the private repository ${plan.repo} with the template's newest version and its history, and a checkout in ${plan.folder}.\nSquash and rebase merging, both deploy workflows and Dependabot would be off. Add --run to do it.`);
}
