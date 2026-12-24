# Changelog

What each template version brings to the apps built on it. Newest first. The version rules and how to make a release: [docs/template-updates.md](docs/template-updates.md).

An entry has the heading `## 1.2.3 (date)` and says what is new, then, where they apply: **Your app must** (major versions), **New settings** and **Migrations**.

## 1.0.0 (not released yet)

The first version that apps can start from and be updated from.

- **A place for the app.** Brand, colours, landing page, menus, icons, industries, roles, data models, payments, jobs, migrations, plans, languages, headers and own API routes live in the product folder. From this version on the template does not change it.
- **A boundary check.** `npm run check:template` and CI say when an app changed core without recording it.
- **Updates as pull requests.** New versions arrive by themselves with their changelog, new settings and migrations.
- **A script for a new startup**, `npm run new:startup`.
- **The secret scan** covers every new commit of every push, also those that arrive through a merge, a force push or a new branch, and once a week the whole history.

**New settings**

- `TEMPLATE_UPDATE_CLIENT_ID`, `TEMPLATE_UPDATE_PRIVATE_KEY` and optionally `TEMPLATE_UPDATE_BRANCH`, in the app's GitHub settings: switch the updates on.
- `CODEQL_ENABLED`, in GitHub, optional: only for a private app whose GitHub plan includes code scanning.

**Migrations**

- `2026-12-14-unset-comment-emails`, `2026-12-23-notification-dedup-index` and `2026-12-23-store-provider-subscription-ids`. A new database has nothing to change.
