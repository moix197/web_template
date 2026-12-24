# Weddings

The industry of this app: `industry.ts` is its entry, registered in `../settings.ts` (browser) and `../server.ts` (models, roles, payments, AI drafts).

- `config/`: its categories. File and internal names (`video_projects`, `wedding_videography_tasks`) differ from the category names used in addresses and records (`projects`, `tasks`): `industry.ts` maps them. The internal names are only used in memory; the category names are stored, so keep those.
- `models/`: Mongoose models, each built with the tools core passes in (`finishedModels.ts` lists them)
- `roles.ts`: the whole role set
- `extras.ts`, `planFields.ts`: plans, expenses and add-ons are sold on projects, and what a plan includes
- `aiEmail.ts`: what AI email drafts may use. Sold plans: name, contents, price and status, found through the projects whose client wrote the email
- `home.ts`: dashboard widgets

## From a plan to tasks

The platform supports fully automated project scaffolding through a plan-based generation chain:

```
Project → Applied Plan → Shoot Sessions + Deliverables → Tasks
```

### How It Works

1. A **Project** is created
2. A plan is sold on it from the project's page, which creates an **Applied Plan** linked to the project
3. For the first plan of a project, core goes through the lists of `extras.ts`: the plan's `includedSessions` and `includedDeliverables` arrays, creating one **Shoot Session** and one **Applied Deliverable** per entry
4. Each **Shoot Session's** `afterNew` hook auto-creates a **filming task** (kind: `filming`, with `meta.shootSessionId`)
5. Each **Applied Deliverable's** `afterNew` hook auto-creates an **edit task** (kind: `edit`, with `meta.deliverableId`)
6. The entire chain runs atomically via MongoDB session threading — if any step fails, everything rolls back

### Categories Involved

| Category | Purpose | Key Fields |
|---|---|---|
| `plans` | Plan templates with `includedSessions[]` and `includedDeliverables[]` | `includedSessions`, `includedDeliverables` |
| `applied_plans` | Instance of a plan applied to a project | `planId`, `scopeId`, `planName`, `preventDuplicateCreate` guard |
| `shoot_sessions` | Standalone shoot day containers (extracted from old `weddings.segments[]`) | `label`, `kind`, `date`, `stops[]`, `totalHours`, `scopeId` → project |
| `applied_deliverables` | Deliverable instances with versioning workflow | `deliverableName`, `status` (draft→in_progress→sent→revision→approved), `currentVersion`, `versions[]`, `assignedTo` |
| `tasks` | Auto-generated filming/edit tasks | `meta.shootSessionId` or `meta.deliverableId` links back to source |
| `projects` | Project with plan selector and cross-linked related sections | `shoot_sessions`, `applied_deliverables`, `tasks`, `applied_plans` as related sections |

### Cross-Linking UI

Tasks created from shoot sessions or deliverables display their source item in the task detail view:
- **Edit tasks** show a "Linked Deliverable" section (matched via `meta.deliverableId`)
- **Filming tasks** show a "Linked Shoot Session" section (matched via `meta.shootSessionId`)
- Both use `allowAddNew: false` — these are managed from the project level, not from within tasks

Project detail shows all shoot sessions, deliverables, and tasks as related sections.

### Deliverable Versioning

Applied deliverables follow a status machine: `draft → in_progress → sent → revision → approved`. When status transitions to `revision`, an `atomicVersionCreate` hook automatically increments `currentVersion` and pushes a new entry to the `versions[]` array. Status transitions are enforced by `validateStatusTransition`.
