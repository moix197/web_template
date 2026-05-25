# Plan: Sync MCP Meta-Schema & Mandate MCP Updates in Planning Skills

**Created:** 2026-05-25
**Branch:** fix/sync-mcp-meta-schema
**Status:** not started

## Context

Two recent features (`bulk-item-creation` and `add-datasource-config`) introduced new config keys and changed usage counts without updating the MCP server's `categoryConfigMetaSchema.ts`. This causes `validate_config` to flag `allowCreateInBulk` as an unknown key, and `get_config_api` to report stale counts for `dataSource`. The root cause is that no planning skill mandates updating the MCP meta-schema when config shape changes — only `validate_config` calls are required, but not updates to the schema that `validate_config` checks against. This plan fixes the immediate data gaps and closes the process gap.

## Risk: low

All changes are to static data declarations and markdown documentation. No runtime behavior changes.

## Dependencies & Risks

- None. All edits are to the MCP meta-schema (static data), its tests, and planning/process documentation.

## Phases

### Phase 0: Create worktree

**This phase is always first. No exceptions.**

Use the `git-wt` skill to create a worktree for this plan's branch.

**Steps:**

- [ ] Confirm branch name and base ref with the user
- [ ] Run `git-wt create fix/sync-mcp-meta-schema --from develop --local`
- [ ] Verify worktree is active and on the correct branch

---

### Phase 1: Update MCP meta-schema data + tests

**Risk:** low
**Mode:** afk
**Type:** config
**Success criteria:** Running `validate_config` on `contacts` and `plans` no longer flags `allowCreateInBulk` as an unknown key. The `dataSource` entry shows `usedByCount: 3` with `exampleConfigs: ["invites", "queueJobHistory", "userActivity"]`, and `getAll` subkey shows `usedByCount: 2`.
**Commit message:** `fix(mcp): add allowCreateInBulk to meta-schema, update dataSource counts`

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `apps/mcp-server/src/data/categoryConfigMetaSchema.ts` | Add `allowCreateInBulk` key to `uiExtensionKeys`; update `dataSource` usedByCount from 1→3, exampleConfigs to include queueJobHistory + userActivity; update `getAll` subkey usedByCount from 0→2 |
**Steps:**

- [ ] Add `allowCreateInBulk` entry to `uiExtensionKeys` array in `categoryConfigMetaSchema.ts`:
  - `name: "allowCreateInBulk"`, `type: "boolean"`, `tier: "ui-extensions"`, `required: false`
  - `description: "When true, enables bulk creation UI for this category (multi-item create form + /api/bulkCreate endpoint)."`
  - `usedByCount: 2`, `exampleConfigs: ["contacts", "plans"]`
- [ ] Update `dataSource` entry in `rareKeys`:
  - `usedByCount`: 1 → 3
  - `exampleConfigs`: `["invites"]` → `["invites", "queueJobHistory", "userActivity"]`
  - `getAll` subkey `usedByCount`: 0 → 2
- [ ] Run meta-schema tests: `pnpm test --filter mcp-server` (existing tests use dynamic assertions — no hardcoded counts to update)

**Tests:**

No new test files — justified because: existing tests in `configMetaSchema.test.ts` already validate shape-check behavior dynamically (unknown-key detection, tier membership, exampleConfigs file existence). Adding the key to the meta-schema makes all existing tests pass without modification.

**Verification:**

- [ ] Automated tests pass: `pnpm test --filter mcp-server`
- [ ] `validate_config` called on `contacts` — no "unknown key" warning for `allowCreateInBulk`
- [ ] `validate_config` called on `plans` — no "unknown key" warning for `allowCreateInBulk`

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing
- [ ] Documentation updated (see Documentation section)
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `fix(mcp): add allowCreateInBulk to meta-schema, update dataSource counts`
- [ ] Phase marked complete

---

### Phase 2: Mandate MCP meta-schema updates in planning skills + CLAUDE.md

**Risk:** low
**Mode:** hil
**Type:** docs
**Success criteria:** CLAUDE.md §5 and §6 include explicit meta-schema update guidance, and all four planning skills (write-prd, plan-sequential, plan-issues, execute-prd) enforce the same mandate when a plan introduces or removes a config top-level key.
**Commit message:** `docs: mandate MCP meta-schema updates when config shape changes` (for CLAUDE.md only — skill files are gitignored)

> **Important:** `.claude/skills/` is in `.gitignore` and does not propagate to worktrees. Skill edits in this phase MUST target the main `C:\proyectos\web_template\.claude\skills\` directory, NOT the worktree path. CLAUDE.md is tracked and edited in the worktree normally.

**File changes:**
| Action | File | What changes |
|---|---|---|
| modify | `CLAUDE.md` | Add step 8 to Change Strategy (§5) mandating meta-schema update when adding/removing config top-level keys. Add mandatory call to §6 for meta-schema updates. |
| modify | `.claude/skills/plan-sequential/SKILL.md` | Add MCP meta-schema update step to phase verification template and Final-Verification checklist |
| modify | `.claude/skills/plan-issues/SKILL.md` | Add MCP meta-schema update step to card acceptance criteria guidance and Final-Verification card rules |
| modify | `.claude/skills/write-prd/SKILL.md` | Add MCP meta-schema awareness to specialist agent prompt requirements |
| modify | `.claude/skills/execute-prd/SKILL.md` | Add MCP meta-schema update check to Final-Verification checklist |

**Steps:**

- [ ] **CLAUDE.md §5** — Add step 8: `8. **Update MCP meta-schema** — if any phase adds or removes a config top-level key, update \`apps/mcp-server/src/data/categoryConfigMetaSchema.ts\` (add/remove the key, set correct tier/type/counts/examples) and run \`pnpm test --filter mcp-server\` to verify. This keeps \`validate_config\` and \`get_config_api\` accurate.`
- [ ] **CLAUDE.md §6** — Add mandatory call: `- After adding/removing a config top-level key → update \`categoryConfigMetaSchema.ts\` + run meta-schema tests`
- [ ] **plan-sequential** (edit in main dir) — In the phase verification template (line ~100), add: `- [ ] If this phase adds/removes a config top-level key: \`categoryConfigMetaSchema.ts\` updated + \`pnpm test --filter mcp-server\` passes`
- [ ] **plan-sequential** (edit in main dir) — In the Final-Verification checklist (line ~140), add: `- [ ] MCP meta-schema reflects any new/removed config top-level keys (check \`categoryConfigMetaSchema.ts\`)`
- [ ] **plan-issues** (edit in main dir) — In the acceptance criteria guidance (line ~237-241), add MCP meta-schema update as an acceptable verification step alongside `validate_config`
- [ ] **plan-issues** (edit in main dir) — In the Final-Verification card rules (line ~406-412), add: `meta-schema updated for any new/removed config keys`
- [ ] **write-prd** (edit in main dir) — In the specialist agent prompt requirements (line ~125-139), add a bullet: `- **MCP meta-schema awareness** — if the plan introduces a new config top-level key, include a step in the relevant phase to update \`apps/mcp-server/src/data/categoryConfigMetaSchema.ts\` and run \`pnpm test --filter mcp-server\`.`
- [ ] **execute-prd** (edit in main dir) — In the Final-Verification checklist (line ~407-412), add: `- MCP meta-schema updated for any new/removed config top-level keys`

**Tests:**

No automated tests — justified because: pure documentation/process change with no executable behavior. Skill files are gitignored and not part of the build.

**Verification:**

- [ ] CLAUDE.md renders valid markdown with no broken formatting
- [ ] The new guidance is consistent between CLAUDE.md §5, §6, and all 4 skill files (same trigger condition: "adds/removes a config top-level key")
- [ ] Each edited skill file is valid markdown with no broken formatting
- [ ] No existing guidance was accidentally removed or broken

**Phase review:**

- [ ] All Steps and Verification checkboxes above ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block as the final message of this turn
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent has verified this phase
- [ ] Any changes made in response to code-reviewer suggestions have been reflected back into this plan file
- [ ] Tests for this phase written and passing — or no-tests justification accepted
- [ ] Orchestrator (user) has verified and approved this phase
- [ ] Changes committed: `docs: mandate MCP meta-schema updates when config shape changes` (CLAUDE.md only; skill edits are gitignored)
- [ ] Phase marked complete

---

### Phase 3: Final Verification

**This phase runs after all other phases are complete.**
**Mode:** hil

**Overall success criteria:**

- `validate_config` on `contacts`, `plans`, `invites`, `queueJobHistory`, and `userActivity` produces no unknown-key warnings related to `allowCreateInBulk` or `dataSource`
- `get_config_api` shows `allowCreateInBulk` in the ui-extensions tier and `dataSource` with correct counts
- CLAUDE.md §5 and §6 contain meta-schema update guidance
- All 4 planning skills (plan-sequential, plan-issues, write-prd, execute-prd) contain consistent guidance about updating the MCP meta-schema when config shape changes
- `pnpm test --filter mcp-server` passes

**Steps:**

- [ ] Every preceding phase's Steps/Verification/Phase review checkboxes are ticked in the plan file
- [ ] Reviewer handoff prompt emitted in a fenced code block (scoped to end-to-end review)
- [ ] Orchestrator cleared context (`/clear`) and pasted the handoff prompt into a fresh session
- [ ] Code-reviewer agent reviews the entire change end-to-end
- [ ] Any changes made in response to the final code-reviewer review have been reflected back into this plan file
- [ ] All tests pass
- [ ] MCP `validate_config` called on any touched configs
- [ ] No CLAUDE.md invariants violated
- [ ] Feature tested manually (golden path + edge cases)
- [ ] Overall success criteria met
- [ ] All phase checkboxes above are ticked

## Documentation

| Change | Documentation location |
|---|---|
| New `allowCreateInBulk` key in meta-schema | `apps/mcp-server/README.md` — update key count and tier listing if present |
| MCP update mandate in CLAUDE.md | CLAUDE.md §5 and §6 (done as part of Phase 2) |
| MCP update mandate in planning skills | `.claude/skills/` (4 files, done as part of Phase 2 — gitignored, not committed) |

Documentation is added as a step within each relevant phase, not as a separate phase.

## Tests

| Phase | Logic under test | Test file |
|---|---|---|
| Phase 1 | Meta-schema data correctness (shape check, exampleConfigs existence) | `apps/mcp-server/src/__tests__/configMetaSchema.test.ts` (existing tests, no modifications) |
| Phase 2 | Pure docs/process — no automated tests | Covered by structural review |

## Human Summary

We discovered that two recent features added config keys (`allowCreateInBulk`) and changed usage patterns (`dataSource` on more configs) without updating the MCP server's meta-schema. This makes `validate_config` report false positives and `get_config_api` return stale data.

Phase 1 fixes the immediate data: adds the missing key and corrects the counts. Phase 2 updates CLAUDE.md (tracked, committed in the worktree branch) and the four planning skills (gitignored, edited directly in the main working directory) so they all enforce the same mandate in future plans. This is the same pattern we already follow for documentation and tests — now MCP gets the same treatment.

The end result: the MCP server stays in sync with the actual config contract, and no future feature can silently drift from it.
