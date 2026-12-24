// Fails when an app changed core, or when the template changed the app's places.
//   npm run check:template [-- --app | --template]
// It looks at the last commit, not at unsaved changes. Rules: docs/template-updates.md
import path from "node:path";
import { TEMPLATE_REPO, PATCHES_FILE, checkApp, checkTemplate, fetchTemplate, git, isMain } from "./boundary.mjs";

/** `owner/name` of this checkout: GitHub says it in a workflow, else the `origin` remote does. */
function readRepoName(root) {
    if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
    const url = git(root, ["remote", "get-url", "origin"]).trim();
    return /[/:]([^/:]+\/[^/]+?)(\.git)?$/.exec(url)?.[1] ?? "";
}

const bullets = (files) => files.map((file) => `  ${file}`).join("\n");

export function reportApp({ baseline, version, rolledBackTo, unrecorded, stale, recorded }) {
    const base = `template ${rolledBackTo ?? version?.name ?? "without a version"} (${baseline.slice(0, 8)})`;
    const problems = [];
    if (unrecorded.length > 0) {
        problems.push(
            `These core files differ from ${base}:\n${bullets(unrecorded)}\n` +
                `Move the change to the product folder, or ask for a setting in the template. As a last resort, record it in ${PATCHES_FILE}: { "edits": { "<file>": "<reason>" } }.\n` +
                `If you undid a template update, see "Going back" in docs/template-updates.md.`,
        );
    }
    if (stale.length > 0) problems.push(`These files are recorded in ${PATCHES_FILE} but equal ${base}. Remove them from the list:\n${bullets(stale)}`);
    return { ok: problems.length === 0, text: problems.join("\n\n") || `Core equals ${base}. Recorded edits: ${recorded.length}.` };
}

export function reportTemplate({ version, changed }) {
    if (!version) return { ok: true, text: "No version is released yet: the app-owned places may still change." };
    if (changed.length === 0) return { ok: true, text: `The app-owned places are as ${version.name} left them.` };
    return { ok: false, text: `These places belong to the apps and are frozen since v1. They differ from ${version.name}:\n${bullets(changed)}\nMake the change in core, as an optional setting with a default.` };
}

if (isMain(import.meta)) {
    const root = path.join(import.meta.dirname, "../..");
    const asTemplate = process.argv.includes("--template") || (!process.argv.includes("--app") && readRepoName(root) === TEMPLATE_REPO);
    fetchTemplate(root);
    const { ok, text } = asTemplate ? reportTemplate(checkTemplate(root, "HEAD")) : reportApp(checkApp(root, "HEAD"));
    console.log(text);
    if (!ok) process.exitCode = 1;
}
