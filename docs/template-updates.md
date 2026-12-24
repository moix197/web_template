# Template versions, updates and new startups

Each startup ("app") is a private repository of its own that shares its git history with this template. A new template version reaches it as a pull request. The app's own places are never touched, and a check keeps both sides in their own files.

## Who may change what

| Place | Template | App |
|---|---|---|
| `packages/product/`, `apps/base-app/src/app/(product)/`, `apps/base-app/src/app/api/product/`, `apps/base-app/public/product/`, `apps/base-app/src/__tests__/product/`, `apps/base-app/src/__tests__/integration/product/` | never after v1 | freely |
| `apps/e2e/tests/product/` (browser tests of the app's own pages, since 1.2.0) | never creates it | freely |
| `.github/README.md` (GitHub shows it as the front page), `.github/workflows/app-*.yml` | never creates them | freely |
| `package-lock.json` | yes | yes: npm keeps one lockfile for all workspaces, so the app's own npm packages are listed in it. No package in it may be older than in the template, unless recorded |
| `plans/` | yes | yes: working notes, one file per plan |
| `.gitleaksignore` | yes | yes: the app's own false alarms of the secret scan |
| `.github/dependabot.yml`, `.github/workflows/codeql.yml` | yes | may delete them; an update does not bring them back |
| Everything else ("core") | yes | only as a recorded edit |

`npm run check:template` compares the last commit with the template, and CI runs it as "Template Boundary". In an app it fails when a core file differs from the merged template version, when the lockfile holds an older library than that version, and when an update was undone without recording it. In the template it fails when an app's place differs from the last version. It downloads the template's versions, so it needs a connection. `-- --app` or `-- --template` overrides what it takes the repository for.

### Recording a core edit

First try the product folder, then ask for an optional setting in the template. As a last resort edit the core file and record it in `packages/product/core-patches.json`:

```json
{ "edits": { "apps/base-app/vercel.json": "The cron must run in the evening here" } }
```

Each recorded file can conflict in a later update. The root `package.json` is core too: npm reads `overrides` only there, so an app that needs one records it. When the template takes over the same change, the check asks for the entry to be removed.

The lockfile check goes by package and folder. Recording `package-lock.json` as a core edit switches it off, so do that only when an older library is really wanted.

## Versions

| Version | Meaning | Examples |
|---|---|---|
| Patch, `1.4.1` | A safe fix. The app does nothing | security fix, bug fix, library update |
| Minor, `1.5.0` | Something new and optional. Untouched apps work as before | new setting with a default, new package, migration that only adds |
| Major, `2.0.0` | An app must do something | renamed or removed setting, category or environment variable; a library jump the product folder feels |

- A removal takes two versions: a minor one adds the new shape and copies the data, the next major one removes the old shape. The update job therefore never skips a major version: it first brings the newest version of the app's own major.
- A new environment variable needs a default. Without one the version is major.

### Making a release

1. Write the entry at the top of `CHANGELOG.md` on `develop`: what is new, then "Your app must" (major only), "Check in your app", "New settings" and "Migrations". Apps read this text in their pull request, so write it for someone who does not know the change.
2. Bring `develop` to `main` with a merge commit, and wait until every check on `main` is green.
3. Tag that commit and push the tag. This is the release:

   ```bash
   git fetch origin
   git tag -a v1.1.0 -m "v1.1.0" origin/main
   git push origin v1.1.0
   ```

4. Move `develop` forward to the tagged commit. It changes no file, but "Template Boundary" compares with the newest version a commit contains, and only `main` contains the new one until then:

   ```bash
   git push origin "v1.1.0^{commit}:refs/heads/develop"
   ```

   If git refuses, `develop` has newer commits: merge `main` into it instead. Never force it.

Never move or delete a pushed tag: apps have already merged it. A mistake gets a new patch version. Test versions such as `v1.1.0-rc.1` are not offered to apps.

**A fix for an older major version:** fix it on `main` first. Then make `release/1.x` from the last `v1` tag, `git cherry-pick -x` the fix, and tag `v1.4.2` there. Only the previous major version gets this.

**A major version that has to change the example in the product folder** (for example a library jump) makes "Template Boundary" red in the template until the tag exists. That is the only good reason to merge over it. Apps keep their own copy, so the changelog must say what to change there.

**A change of what the standard roles may do** has the same effect in any version: `apps/base-app/src/__tests__/product/__snapshots__/` lists what each role of the example can read, so the template has to accept that one snapshot. Only the snapshot may differ, nothing else in the app's places. "Template Boundary" names it until the new tag exists. Apps on the standard roles accept the same change in their own copy; the changelog says so.

## How an update reaches an app

`.github/workflows/template-update-check.yml` looks for a new version every morning; "Run workflow" in the Actions tab, on the default branch, looks right away. When there is one, `template-update.yml` merges it on the branch `template-update/<version>` and opens a pull request. It shows the changelog, new settings, migrations, changed workflow files and your recorded edits that the version also changed.

What you do: read it, let the checks finish, back up the database when it has migrations, and press **"Create a merge commit"**.

- **Never squash or rebase.** Git would forget that the version was merged. The next update then often conflicts; it stops and says how to repair it.
- Closing the pull request skips that version. The next one brings everything. Only the last version before a major one cannot be skipped: an issue then says that no updates come until you take it.
- An app that is several versions behind gets one pull request with all of them.
- Files in the app's places always stay as the app has them.
- When the job cannot go on (a conflict, an unrecorded core edit, an update that was undone, or squashed and now in conflict), it merges nothing. It opens the issue "The template update needs your help" with the files and the commands, and closes it once all is well.

**By hand:** `npm run template:update` merges the next version into the branch you are on, and names it first. It leaves only the real conflicts to settle. When it is done, read the entries of `CHANGELOG.md` that are new to the app: "Check in your app" lists what to look at. After a squashed update it first merges that one again; run it once more for the next.

### Switching it on

Create a GitHub App **for each app repository** (GitHub settings, Developer settings, GitHub Apps). One App for all would work too, but then its key, copied into every repository, opens all of them. An App is needed because the built-in token may not push workflow files, and pull requests it opens start no checks.

- Repository permissions: **Contents**, **Pull requests** and **Workflows**, all "Read and write". Nothing else. No webhook. "Only on this account".
- Install it on that one repository only ("Only select repositories"), never on the template.
- In the template, protect the tags `v*` (Settings, Rules, Rulesets: restrict creating, updating and deleting, with yourself as the only exception), and keep two-factor sign-in on.

In each app repository, under Settings, Secrets and variables, Actions:

| Name | Kind | Value |
|---|---|---|
| `TEMPLATE_UPDATE_CLIENT_ID` | variable | the App's client ID. While it is empty the job does nothing |
| `TEMPLATE_UPDATE_PRIVATE_KEY` | secret | a private key made on the App's page |
| `TEMPLATE_UPDATE_BRANCH` | variable, optional | the branch that receives updates, e.g. `develop`; else the default branch |

**What you trust.** GitHub runs the checks of an update as soon as its branch is pushed, before you read the pull request, and with the workflow files of that branch. A changed workflow file can use every secret of the repository. So whoever can publish a template version can reach the secrets of every app: that is why the tags need protecting. An app with secrets that must not depend on this keeps them in a GitHub Environment limited to its main branch (private repositories need a paid plan for that).

The template must stay public, or the job cannot read it. The job runs the app's own copy of these scripts, so a change to them takes effect only after you merged it.

## Going back

- **Fast:** redeploy the previous build. This works when the version only added to the database.
- **In git:** revert the merge commit of the update, and in the same pull request record the version you went back to in `packages/product/core-patches.json`: `"rolledBackTo": "v1.0.0"`. The boundary check then compares with that version. Without the record the check fails. The check recognises a `git revert` or GitHub's "Revert" button by its commit message, and any other undo by the core files and the lockfile. It cannot see a change that is lost only in files you recorded as edited, when it was undone by hand or by reverting a squashed update. So always `git revert` the merge commit, and record the version. Before version 1 there is nothing to record: going back from it means taking it again as soon as you can.
- **Data:** migrations do not run backwards. Restore the backup if the old version cannot read the new data.

Git still counts the undone version as merged, so the next update would silently leave it out. The job notices and waits. To go forward again, follow the issue it opens: revert the revert, remove `rolledBackTo`, and merge that with a merge commit.

## An app that is older than version 1

Before version 1 the template's product folder held a real product, and one merge (`<M>` below) replaced it with a neutral example. In this template `<M>` is `d046cc2c608fa214fbc3af368715c40e012f3868`. An app that still uses the old product must not lose it. The update keeps the app's own places as they are, so let the update bring that merge, never a plain `git merge`:

```bash
git fetch --no-tags upstream main
git merge --no-ff "<M>^1"
npm run template:update
npm install --package-lock-only --ignore-scripts
git commit -am "chore: the lockfile lists this app's own packages again"
npm ci
```

1. `<M>^1` is the template just before the removal. It is a plain merge, and it brings the update commands, so these must be in the template before the removal is.
2. `npm run template:update` merges version 1: all of core, nothing in the app's places. If it names files to settle, settle them, `git add` them and `git commit`. For `package-lock.json` that is `git checkout refs/template/tags/v1.0.0 -- package-lock.json`. Go on only when `npm run template:update` says that the app has the newest version.
3. The two npm lines repair the lockfile: the version lists the packages of the example product, not those of this app. There may be nothing to commit.
4. Run `npm run check:template`, `npm run typecheck` and `npm test`. The removal can also take something out of core that the app's own code or tests still use. The app then drops it, or keeps it in its own product folder.

**When that way is not possible** (the update commands are not in `<M>^1`, or the removal has to come in before version 1 exists), record the removal as merged and take its core part by hand:

```bash
git merge --no-ff "<M>^1"
git merge --no-ff -s ours -m "Record the removal as merged, without applying it" "<M>"
git diff --name-status --no-renames "<M>^1" "<M>"
```

The last command lists what the removal did. For every file outside the app's places, `package-lock.json` included: `git checkout "<M>" -- <file>` when it says A or M, `git rm <file>` when it says D. If the app edited such a file, merge that edit in by hand. Then commit, and repair the lockfile as above. Do not skip this: git now counts the removal as merged and never offers these files again. `npm run check:template` names every one that is missing after the app has version 1, except in `package-lock.json`, `plans/` and `.gitleaksignore`.

If the removal is not one merge but several commits in a row, use the parent of the first one in place of `<M>^1` and the last one in place of `<M>`. This only works when nothing else was committed between them.

## A new startup

You need git, Node, and the GitHub command line signed in (`gh auth login`), with a released template version.

1. `npm run new:startup -- <owner/name> <folder>` shows what it would do; add `--run` to do it. It creates a **private** repository with the template's history, switches squash and rebase merging, both deploy workflows and Dependabot off, sets the template as a read-only `upstream`, and makes a checkout in `<folder>`. If it stops halfway, Actions is still off and nothing runs. Do not use GitHub's "Fork" (always public here) or "Use this template" (drops the history).
2. Fill in the product folder: README "Product folder" says what goes where. The example industry, texts, icons and tests in it are yours to replace. `npm run new:industry` writes to core, so do not use it here. Put the front page in `.github/README.md`.
3. `npm ci`, `npm run check:template`, `npm run typecheck`, `npm test`, then push.
4. Switch template updates on (above).
5. Set up its own database and hosting. Never share a database between apps.
6. Only when the server and its secrets exist: `gh workflow enable deploy-staging.yml --repo <owner/name>`, and the same for `deploy-production.yml`. They use fixed folders, container names and ports, so two apps cannot share one server as they are. For another way to deploy, write `.github/workflows/app-deploy.yml` and leave the two switched off.

**On a free GitHub plan** a private repository cannot block a merge, so look at the checks yourself. CodeQL needs a paid plan there: it is skipped, unless the variable `CODEQL_ENABLED` is `true`. Library updates come only through the template. The secret scan runs on every push and once a week over the whole history. Dependabot alerts may stay on in the app; its automatic security pull requests should stay off.
