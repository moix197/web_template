# Creating and Graduating POC Industries

This guide walks through two workflows: creating a new POC industry on a shared host in under 30 minutes, and graduating a client to their own Vercel deployment.

## New POC in 30 minutes

A proof of concept (POC) industry runs on the shared POC host. The system owner can create multiple client workspaces there and invite the client to test the platform.

**Time budget:** ~25 minutes total (excluding deploy wait).

### Step 1: Generate the industry (5 min)

```bash
npm run new:industry -- <key> --label "Client Name" [--no-snapshot]
```

Replace `<key>` with a lowercase slug: 3–20 characters, letters and digits only, must start with a letter (no hyphens or spaces). `common`, `system`, `lovebooks` and `custom` are reserved. Examples: `acme`, `demo123`.

This command:
- Creates `apps/base-app/src/industries/<key>/` with two example categories
- Registers the industry in `apps/base-app/src/industries/registry.ts`
- Refreshes the RBAC read-matrix snapshot (`rbacReadMatrix` test run with `-u`; the diff stat is printed). It does not run typecheck or the full test suite; you run those in Step 2.
- With `--no-snapshot` the snapshot step is skipped: run the `rbacReadMatrix` test with `-u` yourself before committing.

**Output:** review the printed diff stat; it should show the industry folder and a small snapshot change. If the key is already used or invalid, the command stops and changes nothing.

### Step 2: Customize and test (5 min)

Navigate to `apps/base-app/src/industries/<key>/` and optional edits:

**Configs** (`config/<key>_items.ts`, `config/<key>_activities.ts`):
- Rename the example categories or add more (keep 2+ for the demo seed to populate).
- Adjust field types (text, textarea, number, checkbox, date, select) or add hooks.

**Home widget** (`home.ts`):
- Edit the stats and recent-items widget text to match the client's domain.

**Branding** (`industry.ts`):
- Change `appName` to the full display name.
- Adjust `primaryColor`, `logo` URL, or other branding fields.

**Features** (in `industry.ts`):
- Set the `billing`, `payments`, `gmail`, `aiEmail`, `files`, `realtime` flags to `true` if the client needs them (all `false` by default).

**Local test:**
```bash
npm run typecheck
npm test
```

Confirm all tests pass. If you added hooks or custom logic, run a quick local dev check: `npm run dev`, then sign in and test the client's workflow in the browser.

### Step 3: Commit and push (2 min)

```bash
git add .
git commit -m "Add client POC: <key>"
git push origin <branch>   # e.g. develop, or the branch your POC host deploys from
```

### Step 4: Deploy to the POC host (5 min + wait)

The shared POC host deploys from a designated branch (`<branch>`). Once you push:
- Trigger a deploy on the host (e.g., `git pull && npm run build`), or the host auto-deploys on push.
- Wait for the deployment to finish.
- If the host has an `ENABLED_INDUSTRIES` env var set, add `<key>` to the comma-separated list and restart. An unknown key is reported by the startup env check.

**Verification:** visit the host URL in your browser and confirm the system is live.

### Step 5: Create the workspace (3 min)

From the host URL, sign in as the system owner (use the account listed as `SYSTEM_OWNER_EMAIL`).

1. Click **Workspaces** (in the top nav or sidebar).
2. Click **New Workspace**.
3. Fill in:
   - **Industry:** select the new `<key>`.
   - **Workspace Name:** e.g., "Acme Dental".
4. Click **Create**.

The workspace is now ready. The system owner is an owner-level member.

### Step 6: Load demo data (2 min)

If Docker Mongo is running locally or you have remote DB access:

```bash
npm run seed:demo -- <key> --tenant <slug>
```

Replace `<slug>` with the workspace slug created in Step 5 (shown on the workspace page or derived from the name; lowercase letters, digits and hyphens).

The command refuses unless the workspace exists, is not the system workspace, is `active`, has the same industry as `<key>`, and has an active owner membership. Add `--dry-run` to preview counts without writing. A database on any host other than localhost, 127.0.0.1, host.docker.internal or mongo needs `--yes`, including with `--dry-run`.

For a remote database:
```bash
DB_CONN_STRING=<uri> DB_NAME=<name> npm run seed:demo -- <key> --tenant <slug> --yes
```

The command loads the industry's demo seed (3 items, 2 activities) into the workspace, idempotently. Run it again to confirm it skips existing records.

### Step 7: Invite the client (2 min)

1. In the workspace, click **Members** or **Team**.
2. Add the client's email(s).
3. Set their role to **Viewer** (read-only) or **Member** (create/update their own records).
4. Send them the workspace URL and their sign-in email.

The client can now explore the POC on the shared host.

---

## Graduating a client

When a POC is ready for production, move the client to one of three tiers:

### Tier 1: Shared POC host

The client's workspace runs on the shared POC host alongside other POCs. Data is shared infrastructure; the platform team manages backups and updates.

- **Industry:** POC industry (created as above).
- **Database:** shared production Mongo.
- **Deployment:** shared host (e.g., https://poc.example.com).
- **System owner:** shared admin account (SYSTEM_OWNER_EMAIL).
- **Who creates workspaces:** platform team operator.

### Tier 2: Dedicated Vercel project

The client gets their own Vercel project on this repository, with dedicated infrastructure.

**Setup (one-time):**

1. **Create a new Vercel project** (or use an existing deployment):
   - Connect to this GitHub repository.
   - Set deployment source to your production branch.
   - Add the following six environment variables (required), plus the Vercel flags below the table:

   | Variable | Value | Notes |
   |---|---|---|
   | `DB_CONN_STRING` | `mongodb+srv://user:pass@cluster.mongodb.net/?retryWrites=true&w=majority` | Dedicated MongoDB cluster (Atlas, etc.); never change this after first deployment |
   | `DB_NAME` | `<client>_db` | Name of the client's database in the cluster; keep it unique per client |
   | `APP_SECRET` | (auto-generated) | Generate a strong random 32+ byte secret; unique per project; **never change this on a live deployment** |
   | `SYSTEM_OWNER_EMAIL` | `owner@client.com` | Email of the client's admin; they sign in and create the workspace |
   | `SMTP_URL` | `smtps://user:pass@smtp.example.com` | Mail relay (SES triple or Google sign-in are alternatives; see README "Startup env validation") |
   | `CRON_SECRET` | (auto-generated) | Bearer token for scheduled jobs (`/api/cron/tick`); generate 32+ bytes |

   Also required on Vercel (see README "Serverless deployment"): `QUEUE_DRIVER=inline`, `NEXT_PUBLIC_REALTIME_DRIVER=none`, `STORAGE_ENVIROMENT=supabase`. The Supabase keys (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are needed only when an enabled industry uses files.

2. **Wait for deployment** to finish.

3. **System owner sign-in:** direct the client's admin to the Vercel URL and have them sign in with `SYSTEM_OWNER_EMAIL` to create their workspace.

4. **Load production data:**

   Once the workspace exists, from your local machine (or a bastion host with DB access):

   ```bash
   DB_CONN_STRING="<Mongo URI>" DB_NAME="<client>_db" npm run seed:demo -- <key> --tenant <slug> --yes
   ```

   Or restore from a tier-1 POC backup using `mongodump` / `mongorestore`, filtering by `tenantId`.

**Operations:**
- Each Vercel project is independent and isolated.
- Data is not shared with other deployments.
- Apply updates by pushing to the deployment branch.
- To roll back, revert the commit and push again.
- Secrets (database credentials, `APP_SECRET`, `CRON_SECRET`) are set in Vercel and never changed once live.

**Cost:** baseline tier 2 is a Vercel hobby plan + dedicated MongoDB. Scaling is per-deployment.

### Tier 3: Fork or independent repo

The client maintains their own fork of this repository or a separate deployment pipeline. They pull updates from `upstream/develop` as needed and manage their own CI/CD and infrastructure.

**Setup:**

1. **Clone or fork** this repository.
2. Add as an upstream remote: `git remote add upstream <this-repo-url>`.
3. Put the client's brand, colours, landing page and icons, and its own industry, roles, jobs, migrations and API routes, in the product folder (root README "Product folder"). `npm run new:industry` still writes to `apps/base-app/src/industries/<key>/`, which is core.
4. Merge `upstream/develop` regularly to get platform updates and security fixes.
5. Deploy as a Docker container or to Vercel using their own environment variables (same 6 values as tier 2).

**Integration rule:** when deploying, `APP_SECRET` **must** be the same value used initially. Never rotate it on a live deployment.

---

## Migration rule: `APP_SECRET` stability

The `APP_SECRET` is the root key that derives all internal secrets (session key, encryption keys, etc.). Once a deployment is live with a client:

- **Never rotate `APP_SECRET` on an existing deployment.** Sessions, encrypted data and scheduled jobs will break.
- **On tier 2 (new Vercel project):** set `APP_SECRET` once and document it securely. It stays the same until the deployment is retired.
- **On tier 3 (fork or independent):** apply the same rule: generate once, set, never change.
- **Migration from tier 1 to tier 2 or 3:** if you restore encrypted or session data from the source deployment, reuse its `APP_SECRET`; a new one cannot decrypt that data.

---

## Troubleshooting

**"Key already registered" or invalid key:**
- Run `npm run new:industry -- <key> --label "..."` again with a different key (3–20 chars, lowercase letters and digits, starts with a letter, not reserved).

**Seed command refuses with "wrong industry":**
- Confirm the workspace's industry matches the seed key: `DB_CONN_STRING=... npm run seed:demo -- <key> --tenant <slug> --dry-run --yes` to preview.

**Seed takes a long time or times out:**
- For large seeds, run with `--dry-run` first to check counts.
- Ensure the database is accessible: `mongosh <DB_CONN_STRING>` to test connectivity.

**Vercel deploy fails:**
- Check that all 6 env vars are set (typos in keys cause silent failures).
- Verify `DB_CONN_STRING` and `SMTP_URL` are reachable from Vercel (Atlas network access must allow it).
- Check logs: Vercel UI → Deployments → Logs.

**Client cannot sign in:**
- Confirm `SYSTEM_OWNER_EMAIL` is spelled correctly and matches the email used in Vercel.
- Check the workspace exists: system owner should see it in the workspace list.
- If still stuck, check app logs and the browser console for errors.
