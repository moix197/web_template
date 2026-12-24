---
name: new-industry
description: Create a new proof-of-concept industry for a client with the scaffold tool. Triggers on "create a POC for <client>", "generate a new industry for <company>", "set up a test industry for <name>".
---

# Skill: Create a new POC industry

Create a new proof-of-concept industry for a client using the scaffold tool.

## User request patterns

- "Create a POC for [client name]"
- "Generate a new industry for [company]"
- "Set up a test industry for [name]"

## Workflow

1. **Ask for a key and label.**

   - **Key:** lowercase slug (3–20 chars), letters and digits only, must start with a letter, no hyphens or spaces; `common`, `system`, `lovebooks`, `custom` are reserved. Examples: `acme`, `demo123`, `startups`. Confirm it is not already used.
   - **Label:** full client or project name, e.g., "Acme Dental", "Startup Hub".

2. **Generate the industry.**

   Run:
   ```
   npm run new:industry -- <key> --label "<label>" [--no-snapshot]
   ```

   The command creates the industry folder, registers it, and refreshes the `rbacReadMatrix` snapshot (`-u`). It does not run typecheck or the full tests. With `--no-snapshot` it skips the refresh; run that test with `-u` before committing. Confirm the output shows the created files and the snapshot diff.

3. **Review and customize (optional).**

   - Edit `apps/base-app/src/industries/<key>/config/*` to rename categories or adjust fields.
   - Edit `apps/base-app/src/industries/<key>/home.ts` to customize the dashboard widgets.
   - Edit `apps/base-app/src/industries/<key>/industry.ts` to set branding (appName, primaryColor, logo) or enable features (billing, gmail, files, etc.).

4. **Test locally.**

   Run:
   ```
   npm run typecheck
   npm test
   ```

   Confirm tests pass. If desired, start the dev server and test the UI:
   ```
   npm run dev
   ```

5. **Commit and push.**

   ```
   git add .
   git commit -m "Add client POC: <key>"
   git push origin <branch>
   ```

   **Rule:** never push (any branch) without the user's explicit instruction; commit locally and ask first.

6. **Deploy to the POC host (user-triggered).**

   Wait for the user to confirm the shared POC host has deployed the new code (this may be automatic or manual depending on the host setup).

7. **System owner creates the workspace (user-triggered).**

   The user (system owner) signs in and uses the operator form at `/dashboard/workspaces/new` to create a workspace for the new industry.

8. **Load demo data (optional).**

   If a demo seed is available, run:
   ```
   npm run seed:demo -- <key> --tenant <slug>
   ```

   **Rule:** never run `seed:demo` against a remote database (one needing `--yes`) without the user's explicit instruction; local DBs and `--dry-run` on local are fine.

   The workspace must be active, match the industry and have an active owner. `--dry-run` previews. For a remote database, add `--yes` (also needed with `--dry-run`):
   ```
   DB_CONN_STRING=<uri> DB_NAME=<name> npm run seed:demo -- <key> --tenant <slug> --yes
   ```

   This is idempotent; running twice will skip existing records.

9. **Invite the client (user-triggered).**

   The user adds the client's email to the workspace members and sends them the sign-in link.

## Defaults

- **Industry visibility:** `internal` (hidden POC). Change to `public` if the industry should appear in the public industry registry.
- **Roles:** standard (owner, member, viewer). Switch to `custom` if the client needs fine-grained permissions.
- **Demo seed:** included; runs idempotently and never modifies other workspaces.

## Outputs

- Industry folder: `apps/base-app/src/industries/<key>/`
- Registration: `apps/base-app/src/industries/registry.ts`
- RBAC snapshot update: `apps/base-app/src/__tests__/product/__snapshots__/rbacReadMatrix.test.ts.snap`

## Limitations

- No `--remove` mode: deletion is manual (edit `registry.ts` and delete the folder).
- Two default categories only: add more by editing the config files.
- Standard roles only: custom roles require manual editing of the roles registry file.

## See also

- `docs/new-poc.md` for the full "New POC in 30 minutes" guide.
- `docs/new-poc.md` "Graduating a client" for tier-2 (Vercel) or tier-3 (fork) setup.
- `CLAUDE.md` for the `industries/<key>/` folder convention.
