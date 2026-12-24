# Base Template Monorepo

> ⚠️ **Work in Progress**: This project is under active development.

**A data-driven Next.js monorepo that auto-generates CRUD operations, forms, and UI components from simple configuration files.**

## 🚀 Quick Start

**With Docker (nothing else to install).** MongoDB, Redis and a local inbox are included. Create `.env` in the repo root:

```bash
APP_SECRET=<output of: openssl rand -hex 32>
SYSTEM_OWNER_EMAIL=you@example.com   # your address: the first sign-in owns the system
```

Then run `docker compose up`, open [http://localhost:3000](http://localhost:3000), sign in with that address and click the link that arrives in the local inbox at [http://localhost:8025](http://localhost:8025). Details: [Docker Deployment](#-docker-deployment).

**With Node (hot reload).** You need a MongoDB **replica set** (transactions do not work without one) and a way to send the sign-in email. Both can run in Docker:

```bash
docker run -d --name web-template-mongo -p 127.0.0.1:27017:27017 mongo:7.0 --replSet rs0
docker exec web-template-mongo mongosh --quiet --eval "rs.initiate({_id:'rs0',members:[{_id:0,host:'localhost:27017'}]})"
docker run -d --name web-template-mail -p 127.0.0.1:1025:1025 -p 127.0.0.1:8025:8025 axllent/mailpit:v1.34.1
```

If `mongosh` cannot connect yet, wait a few seconds and repeat the second command. Create `apps/base-app/.env.local`:

```bash
DB_CONN_STRING=mongodb://localhost:27017/?replicaSet=rs0
DB_NAME=web_template
APP_SECRET=<output of: openssl rand -hex 32>   # derives the session secret and the other internal ones
SYSTEM_OWNER_EMAIL=you@example.com
NEXTAUTH_URL=http://localhost:3000
BASE_URL=http://localhost:3000
SMTP_URL=smtp://localhost:1025
EMAIL_FROM=no-reply@localhost
NEXT_PUBLIC_REALTIME_WS_URL=http://localhost:4001
REALTIME_URL=http://localhost:4001
ENABLE_QUEUE_WORKERS=false                     # no Redis needed
```

```bash
npm ci            # Install dependencies
npm run dev:app   # App on :3000 and realtime server on :4001
npm run build     # Build for production
```

`npm run dev` does the same but first starts a local Redis with `docker-compose`; use it with `ENABLE_QUEUE_WORKERS=true` and `REDIS_HOST=localhost`. Every variable is listed in [Environment Variables](#️-environment-variables).

**Requirements:** Node >= 22.22.2 (the repo pins Node 22 in `.nvmrc`) and MongoDB server >= 4.2 (Docker and tests use 7.0), both required by Mongoose 9 / MongoDB driver 7. Mongoose 9 hooks take no `next` callback: a `pre` hook returns (or awaits) to continue and throws to fail; `apps/base-app/src/__tests__/mongooseHooksNoNext.test.ts` fails on any `.pre(..., function (next` in source. Update pipelines (`updateOne(filter, [ ... ])`) are refused unless the query passes `{ updatePipeline: true }`.

**Toolchain:** TypeScript `~6.0.3` (tilde because `typescript-eslint`, pulled by `eslint-config-next`, peers `<6.1.0`). No tsconfig uses the options 6.0 deprecates (`baseUrl`, `moduleResolution: "node"`) or `ignoreDeprecations`: `paths` are relative to their tsconfig, the emitted Node app (`apps/mcp-server`) uses `nodenext`, the rest `bundler`. `tsconfig.base.json` (and `packages/ai`) set `types: ["node"]`, and the base sets `noUncheckedSideEffectImports: false`, keeping the pre-6.0 behaviour. TypeScript 7 (Go-native compiler) is skipped until its JS API is stable (Next.js builds use it) and `typescript-eslint` accepts it.

## 📁 Project Structure

```
├── apps/
│   ├── base-app/               # Main Next.js application
│   ├── e2e/                    # Browser tests
│   └── mcp-server/             # MCP server that describes this codebase to AI tools
└── packages/
    ├── ai/                    # LLM client
    ├── ai-email/              # AI email drafts
    ├── base-dashboard/        # @moix197/dashboard: dashboard UI
    ├── base-ui/               # Core UI components
    ├── book/                  # Book editor
    ├── db/                    # Database operations
    ├── email-integrations/    # Gmail connection
    ├── filex_explorer/        # @moix197/file_explorer: file explorer and storage
    ├── forms/                 # Forms
    ├── helpers/               # Shared utilities (frontend and backend)
    ├── i18n/                  # Translations
    ├── mailer/                # Email service (SES or SMTP, queue)
    ├── next-server/           # API route handler and middleware
    ├── next-ui/               # Next.js UI components
    ├── notifications/         # Notifications
    ├── observability/         # Logging, metrics, circuit breaker
    ├── payments/              # Payment integrations
    ├── pdf_handler/           # PDF handling
    ├── product/               # App-owned: brand, colours, navigation, texts (see "Product folder")
    ├── queue/                 # Background jobs (BullMQ or inline)
    ├── rate-limit/            # Rate limiting
    ├── realtime-server/       # Socket.io server (separate process)
    ├── server-helpers/        # Backend-only utilities
    ├── test-utils/            # Test database, fixtures and mocks
    ├── text_editor/           # @moix197/text-editor: rich text editor
    ├── validation/            # Form validation
    ├── web_auth/              # @moix197/auth: authentication
    └── workspaces/            # Workspaces
```

A folder is imported as `@moix197/<folder>` unless its comment gives another name.

## 🧩 Product folder

Everything that makes this app a particular product lives in four reserved folders. An app built on this template edits only these; the template never edits them once apps exist, so updates merge without conflicts. Versions, updates and starting a new app: [docs/template-updates.md](docs/template-updates.md).

| To change | Edit |
| --- | --- |
| Name, tab title, description, browser bar colours, colour of emails | `packages/product/brand.ts` |
| Page colours, light and dark (button and tab texts follow them: white or black, whichever can be read; in dark mode a resting button is `--color-third-darker` with white text); quick menu, message box and sign-in links | `packages/product/theme.css` |
| Menu of the public pages | `packages/product/navigation.ts` |
| Landing page texts (they mention the name too) | `packages/product/landing.ts` |
| Text next to the sign-in form, plain or `{ en, es }` | `packages/product/signInPanel.ts` (today it repeats the landing texts) |
| Landing page layout, its search-engine texts (they mention the name too), own pages | `apps/base-app/src/app/(product)/` |
| Icons (keep the file names) and own images | `apps/base-app/public/product/` |
| Industries with their categories, what plans, expenses and add-ons are sold on, changes to core categories, languages and replaced texts, the feature each own API route needs | `packages/product/settings.ts` (can reach the browser) |
| Data models, roles, what can be paid for, AI email drafts, recurring jobs, migrations, paid plans, sitemap pages, environment variables | `packages/product/server.ts` (never reaches the browser) |
| Response headers, stricter content security policy | `packages/product/headers.mjs` |
| Own API routes | `apps/base-app/src/app/api/product/` (see its README) |

Rules, checked by `apps/base-app/src/__tests__/productBoundary.test.ts`:

- **Core** (only `apps/`, so no package cycles appear) reads only `@moix197/product`, `/server`, `/headers` and `/theme.css`, never a file deeper inside. The shapes it expects are the `Product…` types in `@moix197/helpers` (`packages/helpers/src/types/productTypes.ts`), where every setting is explained.
- **Product code** imports core packages by their entry points (`@moix197/base-ui`, `@moix197/i18n/server`), plus `@/lib/siteUrl`, `@/lib/customApiHandler` and `@/lib/workspaceItems`. Nothing else from `@/`.
- **Nothing secret:** everything `packages/product/index.ts` exports can reach the browser; `server.ts` cannot (`productServerOnly.test.ts`). Secrets themselves stay in environment variables.
- **New settings are optional.** When core adds a setting or a colour, it supplies a default, so an existing app keeps working untouched. For a colour: `var(--new-colour, <default>)`.

`SYSTEM_TENANT_NAME`, when set, still replaces the brand name in the sign-in email and the branded email layout. An industry's own `branding` still replaces the name and colour inside its workspaces.

**What the settings can and cannot do.** Every setting is optional; without it the app is as core makes it. A setting that is wrong stops startup with a message naming the file and the entry.

- **Industries** get their own collections and the owner, member and viewer roles, unless they bring a role set. Write the options of a select as `{ value, name }`: a plain text is accepted but shows blank. Core builds each data model from the forms; list `models` in `server.ts` for fields it cannot build (lists, nested values), or build the whole Mongoose model yourself in `finishedModels` when it needs hooks, methods or another collection name. Such a model must have a required `tenantId`, an index that starts with it, and start every unique index with it. A key core uses is refused.
- **Changes to a core category** rename it, hide it from the menu, change labels, make a field required, add choices to a fixed list, or add simple fields (list sections keep core's texts). They cannot remove a field, a check or a limit. When core no longer has the category or field, startup stops.
- **Roles** are added to an industry; core's stay as they are. A role can work with the industry's categories and the everyday ones (contacts, files, expenses, packages), and read the workspace and its members (`tenants:read` and `userTenants:read` are required, the dashboard does not open without them; with `userTenants:readOwn` instead, a person reads only their own membership, not the other members). Its own notifications it reads and marks as read without listing that (see "Personal data"). It can never hold a right on billing, payment or email credentials, history, jobs, invites or accounts, change members or the workspace, or rank as the owner. Everything else it does not list is refused.
- **A whole role set** (`roles: "custom"` in the industry, `roleSets` in `server.ts`) replaces core's owner, member and viewer. `owner` is required, ranks 100 and, with a role that inherits it, may also hold invoices, subscriptions, payment and email credentials, invites, members and the workspace. `admin` may hold members, invites, subscriptions, the workspace's settings and AI drafts, never credentials or invoices. Any other role has the limits above. Nobody can delete the workspace, read accounts or history, or change more of an email or AI draft than core's owner can. The system's owner is core's alone.
- **Jobs** run on their own queue with both queue drivers, in UTC, on a five-part cron schedule. With `QUEUE_DRIVER=inline` each time slot runs once across instances. Write them so that running twice does no harm.
- **Migrations** run once per database after core's, with ids like `product-2026-01-31-what-it-does`. See "Database migrations".
- **Plans** replace core's example paid plan; `FREE` always exists. Each start creates the listed plans whose code is missing, also in an existing database, and never changes one that exists: change it in the dashboard. A plan deleted there comes back while it is listed, and one no longer listed stays. With `SYSTEM_TENANT_ID` set, nothing is created.
- **Payments** (`payments` in `server.ts`): a one-time checkout can be for a record of one of the app's categories (`{ Visit: "visits" }`), in the caller's workspace, next to core's plans. The list is fixed at startup: only the app's own categories, never a name core uses. The names are stored on invoices, so do not rename them.
- **Plans, expenses and add-ons sold on a record** (`extras` in `settings.ts`): `parents` lists the app's categories they can be sold on. The list is fixed at startup, stored with each item, and the server refuses any other category, a record of another workspace and a caller without the right. It sits in `settings.ts` because the forms need it too. `planLists` adds list sections to a plan's form (`planFields` in `server.ts` says what they store) and `planCreates` says what the first plan sold on a record creates from them. To manage add-ons in the dashboard, also list `addons` and `applied_addons` in the industry's `navCategories`; without that their pages say "Nothing here". Without `extras` the four categories (`addons`, `applied_addons`, `applied_expenses`, `applied_plans`) are hidden and refused in every industry; items already stored stay. Each sold plan keeps a copy of what the plan included, in `planContents` (features, entitlements, limits, interval, allowed add-ons, `planLists` and fields added to plans; `apps/base-app/src/lib/soldPlanContents.ts`): show that, never the plan as it is today. `planContents.originalUnknown` marks a copy that was made after the sale. A sale whose plan was gone by then has no copy. A one-time plan checkout keeps the same copy on its invoice (`planName`, `planContents`; an unpaid invoice the customer opens again follows the plan; while a payment is on its way it keeps what was bought, and a changed plan gets no new order; an `invoiceId` your own code sends is charged as it is), and a subscription on its own record: made when the customer chooses the plan or schedules a downgrade, or when a new workspace gets its trial, and kept by every renewal. Both are server-only: no form shows them and filters on them are ignored. Read them on the server with `getDataFromDb`.
- **AI email drafts** (`aiEmail` in `server.ts`, by industry): the tone, and which records a draft may use for each kind of email. Each category needs a rule that says which records are the sender's (`scopes`); without one startup stops. A core category that hangs from the app's records, such as sold plans, also names the `fields` a draft may use. Name `fields` for the app's own categories too: without them a draft gets the whole record except write-only fields, the workspace, and notes and ids, which are known by their name only. Core's rules for contacts, invoices, plans and add-ons cannot be changed: they send a fixed list of fields (of a contact its names, email and phone numbers). `planFields` adds values of the app's own plan fields and lists (`"includedSessions.label"`), as do the `details` of sold plans.
- **Headers and environment rules** add to core's or tighten them; core's security headers and required variables stay.
- **API routes** answer 404 until they are listed in `settings.ts`, and need sign-in, a workspace and a permission. A test fails when one forgets.
- **Jobs, migrations, category hooks and direct database calls are trusted code:** nothing limits them to one workspace. Put `tenantId` in every read and write.

**Still in core:** public API routes (no sign-in), demo data (`npm run seed:demo`), `npm run new:industry`, allowing something core's headers block (such as the camera), and email texts beyond English and Spanish.

**Tests.** Core's tests run with a small neutral example app (`apps/base-app/src/__tests__/exampleApp/`: a `workshop` with repairs, appointments and inspections, and an empty `kiosk`) in place of what the app set, so an app that adds, changes or removes industries keeps them green. A core test uses the example's names, never the app's. The app's own tests go in `apps/base-app/src/__tests__/product/` (today one small example; database tests in `integration/product/`), its browser tests in `apps/e2e/tests/product/` (see "Browser tests"). `productSettings.test.ts` loads what the app really set, and `productRoutes.test.ts` checks its API routes.

## ⚡ Core Features

-   🏗️ **Data-Driven Architecture**: Define configs, get full CRUD automatically
-   🔄 **Multi-Config Support**: Multiple workflows sharing same database
-   🎨 **Auto-Generated UI**: Forms, tables, and validation from configs
-   🔐 **Scope-Aware Permissions**: Granular access control per parent category
-   👁️ **Visibility System**: Query-level access control with configurable rules
-   🔗 **Access Mirroring**: Automatic permission propagation to related items
-   💳 **Payment Integration**: Secure payment processing with auto-encryption
-   ⚡ **Background Job Queue**: BullMQ + Redis for async processing
-   📧 **Async Email Sending**: Non-blocking emails with automatic retries
-   📱 **Responsive Design**: Mobile-first with dark mode support

## 🎯 How It Works

### 1. Define Your Data Structure

Create a config file in `./src/data/config/`:

```typescript
// ./src/data/config/projects.ts
const projects = {
    data: {
        name: "projects",
        singularName: "Project",
        pluralName: "Projects",
    },
    forms: {
        create: [
            {
                name: "title",
                label: "Project Title",
                type: "text",
                validation: "letters",
            },
            {
                name: "client",
                label: "Client",
                type: "searchableSelect",
                options: "contacts", // Loads from contacts collection
            },
            {
                name: "dueDate",
                label: "Due Date",
                type: "date",
                validation: "date",
            },
        ],
    },
};
```

When a form and its model hold the same fixed list of choices (expense units, for example), write the list once in `./src/data/choices.ts`: the config takes the options, the model takes the values. A list typed twice drifts apart, and then the form offers what the database refuses.

### 2. The System Auto-Generates

-   ✅ Database model with MongoDB/Mongoose
-   ✅ API endpoints (`/api/create`, `/api/update`, `/api/getData`)
-   ✅ Dashboard UI with create/edit forms
-   ✅ Data validation and security checks
-   ✅ Search, filter, and pagination

### 3. How a Dashboard Page Loads

When a browser opens a `/dashboard` page, the server sends it with its data already in the HTML, so nothing has to be requested before the content shows:

1. `app/dashboard/layout.tsx` calls `preloadDashboard()` (`src/lib/dashboardPreload.ts`) with the request's headers. It reads the session, workspaces, role-filtered configs, membership, preferences, notifications and the lists of the page itself (home widgets, or the first page of a category list without URL params).
2. Every read goes **through the real API route handler** with the user's own cookie, so access checks and field filtering are the API's; never query the database here. The URL only selects among the workspaces the API returned for that user. Nothing is cached between requests.
3. `DashboardShell` starts its providers from that result (`DashboardPageSeed`). From then on the client data layer works as always: edits, live updates, workspace switches and in-app navigation fetch from the API.

A read that is denied, fails or is slow (`ESSENTIALS_DEADLINE_MS`, `LISTS_GRACE_MS`) is left out and the browser requests it as usual. Only the home and plain list pages are rendered on the server; other pages get the data around them and render in the browser. Code in those rendered pages must give the same first render on the server and in the browser: no `localStorage`, `window` or browser-locale formatting outside effects.

## 🔧 Advanced Features

### Multi-Config Single Database

Perfect for industry-specific workflows:

```typescript
// Event planner projects
const eventProjects = {
    data: {
        name: "event-projects",
        model: "projects", // ← Same database table
    },
    forms: {
        create: [
            { name: "eventDate", type: "date" },
            { name: "venue", type: "text" },
            { name: "guestCount", type: "number" },
        ],
    },
};

// Repair projects
const repairProjects = {
    data: {
        name: "repair-projects",
        model: "projects", // ← Same database table
    },
    forms: {
        create: [
            { name: "visitDate", type: "date" },
            { name: "equipment", type: "text" },
            { name: "parts", type: "text" },
        ],
    },
};
```

### Hierarchical Navigation

Create nested, expandable navigation menus with dual-purpose interaction and automatic prefetching:

**Parent Configuration:**

```typescript
// the industry's config/repair_projects.ts
const repair_projects = {
    data: {
        name: "repair_projects",
        pluralName: "Repair Projects",
        icon: FaTools,
        menuPosition: 1, // Position in nav
    },
    // ... rest of config
};
```

**Child Configurations:**

```typescript
// the industry's config/repair_tasks.ts
const repair_tasks = {
    data: {
        name: "repair_tasks",
        pluralName: "Repair Tasks",
        navParent: "repair_projects", // ← Nest under parent
        navOrder: 1, // ← Order within parent (optional)
    },
};

// the industry's config/events.ts
const events = {
    data: {
        name: "events",
        pluralName: "Events",
        navParent: "repair_projects", // ← Same parent
        navOrder: 2,
    },
};
```

**Navigation Result:**

```
🏠 Home
🔧 Repair Projects [clickable + expandable]
  ✅ Repair Tasks
  📅 Events
⚙️ Settings
```

**Interaction Behavior:**

-   **Click label**: Navigate to parent page + ensure menu is open
-   **Click chevron**: Toggle children visibility (no navigation)
-   **Hover/Touch**: Automatic prefetching for instant navigation

**Key Features:**

-   ✅ Automatic prefetching on hover/touch for instant page loads
-   ✅ Children can only close via chevron (label always keeps menu open)
-   ✅ Supports unlimited nesting depth
-   ✅ Works with any config category
-   ✅ Mobile-responsive with touch support

## 📊 Dashboard Widgets System

Transform your dashboard homepage with **role-based, configurable widgets** that show relevant data based on user role and industry.

### Overview

The dashboard widgets system provides:

-   **Generic, reusable widgets** that work with any data category
-   **Config-driven** - no code changes needed to add widgets
-   **Role-based** - different roles see different widgets
-   **Industry-specific** - a workshop shows different widgets than a clinic
-   **DRY architecture** - reuses existing components and patterns

### Available Widget Types

#### 1. RecentItemsWidget

Shows the N most recent items from a category in a compact table.

```typescript
{
    type: "recent",
    props: {
        title: "Recent Projects",
        category: "projects",
        limit: 5,
        displayFields: [
            { key: "clientName", label: "Client" },
            { key: "eventDate", label: "Date" },
            { key: "status", label: "Status" }
        ],
        linkPattern: "/dashboard/{tenantSlug}/projects/{_id}",
        filters: {} // Optional filters
    }
}
```

#### 2. StatsWidget

Displays count, sum, or average statistics with optional icon.

```typescript
{
    type: "stats",
    props: {
        title: "Active Projects",
        category: "projects",
        filters: { status: "active" },
        statType: "count", // "count" | "sum" | "average"
        field: "totalPrice", // Required for sum/average
        icon: "FaBriefcase" // Optional Font Awesome icon
    }
}
```

#### 3. UpcomingItemsWidget

Shows upcoming items sorted by a date field (future dates only).

```typescript
{
    type: "upcoming",
    props: {
        title: "Upcoming Events",
        category: "projects",
        dateField: "eventDate",
        limit: 5,
        displayFields: [
            { key: "clientName", label: "Client" },
            { key: "eventDate", label: "Date" },
            { key: "venue", label: "Venue" }
        ],
        linkPattern: "/dashboard/{tenantSlug}/projects/{_id}"
    }
}
```

### Configuration

A `title` and the `label` of a column are plain text, or one per language: `title: { en: "Next visits", es: "Próximas visitas" }`. A box stays folded when the person changes language; its key comes from the English title.

Create a dedicated home config file for your industry (e.g., `packages/product/workshop/home.ts`):

```typescript
import type { HomeConfig } from "@/types/configs";

export const homeWorkshopConfig: HomeConfig = {
    dashboardWidgets: {
        owner: [
            {
                type: "stats",
                props: {
                    title: "Total Repairs",
                    category: "repairs",
                    statType: "count",
                    icon: "FaHeart",
                },
            },
            {
                type: "upcoming",
                props: {
                    title: "Upcoming Events",
                    category: "repairs",
                    dateField: "eventDate",
                    limit: 5,
                    displayFields: [
                        { key: "title", label: "Client" },
                        { key: "eventDate", label: "Date" },
                    ],
                },
            },
        ],
        user: [
            {
                type: "recent",
                props: {
                    title: "My Assigned Projects",
                    category: "projects",
                    filters: { "assignees.subjectId": "{userTenantId}" },
                    limit: 5,
                    displayFields: [
                        { key: "title", label: "Client" },
                        { key: "eventDate", label: "Date" },
                    ],
                },
            },
        ],
        viewer: [
            {
                type: "stats",
                props: {
                    title: "Total Projects",
                    category: "projects",
                    statType: "count",
                },
            },
        ],
    },
};

export default homeWorkshopConfig;
```

**Then set it as the `home` of the industry's registry entry** (see "Industry registry" below). `getHomeConfig(industry)` in `configs.ts` reads `industryRegistry.homeByIndustry` and returns `null` for an industry without a `home` or without an entry.

### Industry registry (adding an industry)

Every industry is declared once, as an entry: core's in `apps/base-app/src/industries/`, the app's own in `packages/product/settings.ts` (see "Product folder"). The app's come first in every list. The config map and home configs are derived from the registry, so adding an industry no longer means editing `configs.ts`.

**1. Write the entry** (convention: `src/industries/<key>/industry.ts`, next to that industry's own code):

```typescript
import { defineIndustry } from "../_core/defineIndustry";
import patients from "../../data/config/patients";
import homeClinics from "../../data/config/home_clinics";

export default defineIndustry({
    key: "clinics",                              // stored as Tenant.industry
    label: { en: "Clinics", es: "Clínicas" },
    visibility: "public",                         // "public" | "internal"
    roles: "custom",                              // "custom" | "standard"
    categories: { patients },                     // category key -> config
    home: homeClinics,                            // optional
    navCategories: ["patients"],                  // optional
});
```

| Field | Required | Meaning |
|---|---|---|
| `key` | yes | Industry id stored on the tenant. Must match `/^[a-z][a-z0-9_]*$/`; `common` and the legacy keys (`lovebooks`, `custom`) are reserved. |
| `label` | yes | `{ en, es }` display name. |
| `visibility` | yes | `public` industries can be offered to users; `internal` ones (e.g. `system`) are not. |
| `roles` | yes | `custom`: hand-written role set in `data/roles/registry.ts`. `standard`: the generated least-privilege preset below (no edit to the roles file). |
| `categories` | yes | Category key -> config, overlaid on the common categories for this industry. |
| `navCategories` | no | Dashboard nav categories (may include common keys). Defaults to all the keys of `categories`. |
| `home` | no | Dashboard home widgets (`HomeConfig`). |
| `generatedModels` | no | Keys of `categories` whose Mongoose model is generated (see "Generated category models" below). Omitted: every category needs a hand-written model. |

`defineIndustry` rejects unknown fields at compile time. Use relative imports in entries: the MCP server `require`s `configs.ts` at runtime without the `@/` alias.

**2. Register it** in `apps/base-app/src/industries/registry.ts`, the one registration list: one import between `// @industry-imports:start` and `// @industry-imports:end`, and one element of `industryList` between `// @industry-list:start` and `// @industry-list:end`.

**Derived from the registry** (`industryRegistry`: `list`, `byKey`, `keys`, `categoriesByIndustry`, `homeByIndustry`, `generatedModelSpecs`):

- `getConfigByCategory(industry)`: the common configs overlaid with the entry's `categories`. A legacy or unknown value gets the common configs only.
- `getHomeConfig(industry)`: the entry's `home`, or `null`.
- `basicConfigs`: also gains any entry config that `configs.ts` does not list yet.
- The "new workspace" industry select (`tenants.ts`, `buildIndustrySelect`): the `public` entries in registration order (`{ value: key, name: label }`); the default is the first one.
- The `Tenant.industry` enum and `Industry` type (`Tenants.model.ts`): every registry key plus the legacy keys. A deployment subset may filter the select, never the enum (stored tenants must stay valid).
- `industryRoleRegistry` (`data/roles/registry.ts`, built by `buildIndustryRoleRegistry` in `data/roles/standardRoles.ts`): the hand-written sets first, then the preset for each `standard` entry. It throws `Role registry: …` at module load when a `custom` entry has no hand-written set, a hand-written set has no entry, or a `standard` entry also has a hand-written set.
- The dashboard nav (`DashboardContext.tsx`, via `industries/_core/dashboardNav.ts`): `common` (`COMMON_NAV_CATEGORIES`) plus one bucket per registry key, filtered by `navCategories ?? Object.keys(categories)` in config order. The empty and loading configs have one empty bucket per key. Adding an industry needs no edit in `DashboardContext.tsx`.
- The nav metadata (`buildConfigMetadata`): the icon is read from each category's own `data.icon` for the active industry (the API cannot send components). This is an intended change: `applied_plans`, `applied_expenses` and `applied_addons` now show the icon their config declares. Local `itemsTable.customActions` are merged back only when an action holds a function value (today: none).

**Standard role preset** (`buildStandardRoles(ownCategoryKeys)`; "own" = the keys of the entry's `categories`). Only `owner` has field limits:

| Role (rank) | Permissions |
|---|---|
| `owner` (100) | `["*"]` with `globalVisibility: ["*"]`, but on an incoming email only `mailboxStatus` and on an AI draft only `editedReply` and `status` can be changed |
| `member` (50) | `<own>:create`, `<own>:read`, `<own>:update` for each own category, `contacts:read` with `globalVisibility: ["contacts"]` (all the workspace's contacts, to pick a customer; no create, edit or delete), `tenants:read`, `userTenants:read`, `userPreferences:*` |
| `viewer` (10) | `<own>:read` for each own category, `tenants:read`, `userTenants:readOwn` (own membership only), `userPreferences:*` |

Only `owner` manages members, roles, invites and the workspace; `member` and `viewer` hold no delete grant and no `tenants`/`userTenants`/`invites` write grant, so the membership guard's rank and last-owner checks never let them act.

**Legacy industry keys** (`LEGACY_INDUSTRY_KEYS`: `lovebooks`, `custom`) are stored values with no entry. They stay valid in the Tenant enum and resolve fail-closed, like any unknown value: common configs only, no role set (`expandPermissions` grants nothing, `getRoleOptionsForIndustry` returns `[]`) and no home (`null`).

**Category-key rules** (category keys are global; `buildIndustryRegistry` and `assertCategoryKeysUnique` throw at module load, naming the key and both owners):

- An industry key may equal a common key only when its config is already a `basicConfigs` value (no industry does this today). `tasks` belongs to the industry that has it: core brings no empty `tasks` category.
- Two industries may declare the same key only with the same config object.
- An industry key may not reuse a `basicConfigs` key that holds a different config.
- Industry keys must be unique and well-formed.

**Generated category models** (opt-in, `generatedModels: ["patients", ...]`). `buildIndustryRegistry` turns every listed key into `generatedModelSpecs` (`{ industry, category, config }`), and `data/models/models.ts` spreads `buildGeneratedModels(...)` (`@moix197/db`) over the hand-written models (`handWrittenModels`, unchanged) into `basicModels`. The generated model is tenant-scoped (`tenantId` + per-tenant `seqId`, compound indexes), and its collection is the category key. Create, read and validation go through the normal services: validation reads only the config, never the model.

- `buildIndustryRegistry` throws `Industry registry: …` when a listed key is not a key of the entry's `categories`, or when its config has a `data.model` other than the key, or a `data.name` other than the key without `data.model` set to the key.
- `buildGeneratedModels` throws at module load when a config is not simple or not tenant-scoped, or when the key collides with a hand-written model or an existing collection, or another entry generates the same key; one refused spec registers no model.
- v1 limits: field types `text`, `textarea`, `number`, `checkbox`, `date`, `select` (static string options) and `searchableSelect` with `validation: "objectId"` only; no `fieldList` / `arrayList`, files, rich text, nested (dotted) paths or unique fields; no `requiresActiveTenant: false`, `skipRoleCheckForCreate` or `related` / `userOnly` scope.
- Write a hand-written model (and add it to `handWrittenModels`) when a category needs any of those, custom indexes or hooks, or shares a collection with another config. Existing models are not converted. Full rules: [`packages/db/README.md`](packages/db/README.md) ("Generated category models").

**Client safety:** the registry is in the client bundle. Nothing reachable from `industries/registry.ts` may import roles, models, `mongoose`, `@moix197/db`, `@moix197/server-helpers`, `server-only`, `configs.ts` or `tenants.ts`; the import-graph guard in `apps/base-app/src/__tests__/industryRegistry.test.ts` fails otherwise. Keep server-only industry code (seeds, custom routes) out of the entry's imports.

### Industry features

Each registry entry may declare `features` (`apps/base-app/src/industries/_core/features.ts`): `billing`, `payments`, `aiEmail`, `gmail`, `files`, `realtime`. An omitted `features` (or key) means on, so every current industry keeps today's behaviour. `resolveFeatures(entry)` resolves them.

```typescript
export default defineIndustry({
    key: "clinics",
    // ...
    features: { billing: false, gmail: false }, // everything else stays on
});
```

- **`billing` vs `payments`.** `billing` is platform billing: subscriptions, checkout sessions and invoices kept in the system tenant (routes `payments/subscription`, `subscriptions/cancel-scheduled`, `admin/billing/*`, `payments/merchant-accounts/connect`; category `subscriptions`; tenants related `subscriptions`). `payments` is the workspace's own customer payments (routes `payments/checkout`, `payments/capture`; categories `plans`, `merchantAccounts`, `payments`, `transactions`, `invoices`, `checkoutSessions`; tenants related `merchantAccounts`). `webhooks/[provider]` serves both and is open when the deployment has either.
- **Fail closed.** Legacy and unknown industries (`lovebooks`, `custom`, anything not in the registry) have no features. `system` has a feature when some other registry industry has it. The deployment's industries come from one source, `listActiveIndustries()` (`apps/base-app/src/industries/activeIndustries.ts`), read by both the server gate and the client-safe `featureKeys.ts`.
- **Route gate.** `ROUTE_FEATURES` (`apps/base-app/src/lib/industryFeatures.ts`) maps every `app/api/**/route.ts` folder to a feature, a feature list or `"none"`; `featureRouteInventory.test.ts` fails on a route without an entry. `featureGateMiddleware` runs in `customApiHandler` right after auth on every route: **404** when no enabled industry has the route's feature (also covers unauthenticated webhooks), **403** `errors.featureNotEnabled` when the caller's workspace industry lacks it. It never reads permissions (owners hold `"*"`). A pathname with no entry is 404.
- **Exceptions.** `/api/upload` authenticates in-handler (multipart), so it calls `assertIndustryFeature(userTenant, "files")` itself. Routes outside `customApiHandler` are listed in `ENFORCED_ELSEWHERE` with the reason they are safe (the Gmail OAuth callback and the Gmail push webhook call `refuseUndeployedRoute` (`apps/base-app/src/lib/routeDeploymentGate.ts`) themselves, so they are 404 without `gmail`; Gmail push is also dropped per tenant in the ingest worker). On a feature route where auth ran but resolved no membership, the gate fails closed (403).
- **Configs.** `getConfigByCategory(industry)` drops the categories (and tenants related sections) of features the industry lacks, so their nav entries and generic CRUD disappear. A missing industry (`null`, bootstrap) stays unfiltered.
- **Billing off means always active.** A workspace created in a registry industry with `billing` off gets `status: "active"` and no trial subscription (tenants `beforeNew`/`afterNew` hooks with `condition: { path: "industry", in: industriesWithoutFeature("billing") }` / `industriesWithFeature("billing")`, from the client-safe `apps/base-app/src/industries/featureKeys.ts`). Billing-on industries get the same trial subscription as before.
- **Read-only gate.** Mutating routes call `assertWorkspaceWritable(userTenant, category?, skipCategories?)` (`apps/base-app/src/lib/workspaceWritable.ts`), never `assertTenantActive` directly (`writeGuardInventory.test.ts` scans `app/api`). It fails closed first (an unpopulated tenant or one without a string `status` throws), then lets a known billing-off industry (`billingMode(industry) === "off"`) write even when `paused`, and otherwise calls `assertTenantActive` unchanged. Legacy and unknown industries (`billingMode` `"unknown"`) stay subject to the freeze.
- **Industry is locked after creation.** `industry` is not in the tenants update form, and the Tenant model marks it `immutable: true`, so nobody can move a workspace into a billing-off industry to escape payment.
- The `MIDDLEWARE_ENABLED=false` kill switch skips the middleware chain (auth middleware included); `customApiHandler` still applies the deployment layer (`assertRouteDeployed`). Routes relying on middleware auth fail closed without the chain; `/api/upload` keeps its in-handler check.
- **Deployment subset (`ENABLED_INDUSTRIES`).** Optional, comma-separated registry keys (e.g. `ENABLED_INDUSTRIES=workshop`); unset or empty means all, `system` is always enabled, and an unknown key throws (also reported by the startup env check; `parseEnabledIndustries` / `isIndustryEnabled` in the client-safe `apps/base-app/src/industries/enabledIndustries.ts`; read on every call, no memo). It narrows views only: `listActiveIndustries()` (so the feature gate, `featureKeys.ts` and job predicates), and `getConfigByCategory`. The Tenant enum and roles keep the full key list, so a disabled industry's tenant still validates on save.
- **Disabled industry (known, outside the subset).** `isIndustryAvailable(key)` is false (`isIndustryDisabled(key)` true). Sign-in works and the user can switch workspaces, but the workspace has no features, `getConfigByCategory` returns `common` only (minus every feature category), `getFilteredConfigs` answers **403** `errors.industryNotAvailable` (shown by `WorkspaceLoadErrorScreen`, which also lists the person's other workspaces and a way to log out) and `assertWorkspaceWritable` refuses writes with the same error. A legacy or unknown industry (such as one the app removed) gets the same answer and message, and has no roles, so nothing in it can be read or written; its records stay in the database. Known risk: with no features its `billingMode` is `"off"`, so billing status writers (deduped webhooks, sweeps) skip its tenants; after re-enabling an industry, check its workspaces' billing status.
- **Hidden industries (`visibility: "internal"`).** The public "New workspace" select (`publicIndustryOptions()`, client-safe `apps/base-app/src/industries/industryOptions.ts`) lists enabled, non-legacy `public` entries only; internal entries and `system` are left out, so the select enforcement rejects them on `/api/create` for everyone. `ENABLED_INDUSTRIES` is server-only (the client-evaluated tenants config lists every public industry), so the "New workspace" page asks `GET /api/workspaceIndustries` (any signed-in user) for the list and preselects its first entry; the form renders once the list is known, and falls back to the config's own select only when the call fails. Only the system owner can create a workspace in an internal industry:
  1. Open **Create new workspace** while signed in as the system owner. The page asks `GET /api/admin/workspaces` for `operatorIndustryOptions()` (every enabled, non-legacy, non-system industry, internal ones suffixed "(hidden)") and submits to `POST /api/admin/workspaces` (`{ data: { name, industry, language?, timezone? } }`). On any error it falls back to the public list; authorization is server-side only.
  2. The route (`apps/base-app/src/lib/operatorWorkspaces.ts`) requires the system owner with an owner membership of the SYSTEM tenant (`requireSystemOwner` in `lib/billingAdmin.ts`, the guard `admin/billing/*` uses), validates the industry (400 `errors.industryNotAllowedForWorkspace` for `system`, legacy, unknown or disabled keys), then runs the same tenant create lifecycle as `/api/create` on a copy of the tenants config whose industry select is the operator list. The slug and owner membership come from the usual hooks, and the billing condition still applies (billing off: active, no trial).
  3. It is idempotent on retry: when the derived slug belongs to a workspace in the same industry where the caller holds an active `owner` membership, it returns that workspace with `created: false`; any other workspace with that slug is **409** `errors.workspaceSlugTaken`. Both checks run before any insert.
  4. Open the workspace, go to **Manage workspace** and invite the client as `owner` through the existing invite flow. The operator stays an owner member.
- **Derived-key warning per feature.** `warnIfDerivedKeyUsedByEnabledFeatures(env, log?)` (`apps/base-app/src/config/env/rules/features.ts`) calls app-secret's `warnIfDerivedEncryptionKeyInUse` with the enabled features among `billing`, `payments` and `gmail`, read from the given env only (`featuresUsingEncryptionKey(env)` via `deploymentFeaturesFromEnv`; `null` on an invalid `ENABLED_INDUSTRIES`, which falls back to the generic warning). `instrumentation.ts` (Node.js, not `next build`) runs `const warned = warnIfDerivedKeyUsedByEnabledFeatures(process.env)` then `reportAppSecretStatus(process.env, console, { derivedKeyWarning: !warned })`, so a derived pair logs exactly one warning: feature-named when an enabled feature uses the pair, otherwise the generic one as before. A rejected `APP_SECRET` logs only its error; an explicit pair logs nothing.
- **Branding.** An entry may declare `branding: { appName?, logo?, primaryColor? }` (`apps/base-app/src/industries/_core/defineIndustry.ts`; `resolveBranding(entry)` in the client-safe `_core/branding.ts` merges per field over `DEFAULT_BRANDING`, the app name in `packages/product/brand.ts`). `primaryColor` must be a hex colour (`#rgb`, `#rrggbb`, `#rrggbbaa`) and `logo` a site-relative path with a single leading `/` (e.g. `/brands/acme.svg`, served from `public/`); a name longer than 60 characters or an unsafe colour or logo is dropped and that field falls back to the default. `GET /api/getFilteredConfigs` returns the resolved `branding` (already membership-gated), `DashboardContext` exposes it through `useDashboardRoot()`, `app/dashboard/layout.tsx` feeds it to `SideNav` (title and logo), and `BrandingSyncer` sets `document.title` (only for a non-default `appName`; default branding keeps the root metadata title) and overrides `--color-third-dark` (the variable the button colours and their readable text are made from, `app/theme-defaults.css`; any brand colour works), restoring both on a workspace switch with no reload. Industries without `branding` keep the app name from `packages/product/brand.ts`. **The PWA manifest, landing pages and emails stay global**: the manifest is fetched per origin with no workspace, so a shared host cannot brand installs per workspace; a dedicated client deployment edits `packages/product/brand.ts`. Server-rendered per-workspace titles are out of scope (they would need a slug lookup outside the membership gate).

### Dynamic Value Interpolation

Use `{placeholder}` syntax for dynamic values:

-   **`{userTenantId}`** - Current user's tenant membership ID
    -   Use in filters: `{ "assignees.subjectId": "{userTenantId}" }`
-   **`{tenantSlug}`** - Current tenant's URL slug
    -   Use in links: `"/dashboard/{tenantSlug}/projects/{_id}"`

The system automatically replaces these placeholders at runtime.

### Example Use Cases

**Owner Dashboard:**

```typescript
dashboardWidgets: {
    owner: [
        {
            type: "stats",
            props: {
                title: "Total Revenue",
                category: "invoices",
                statType: "sum",
                field: "totalAmount",
            },
        },
        {
            type: "upcoming",
            props: {
                title: "This Week's Events",
                category: "events",
                dateField: "startDate",
            },
        },
        {
            type: "recent",
            props: { title: "Recent Clients", category: "clients", limit: 10 },
        },
    ];
}
```

**Team Member Dashboard:**

```typescript
dashboardWidgets: {
    user: [
        {
            type: "upcoming",
            props: {
                title: "My Tasks",
                category: "tasks",
                filters: { assigneeId: "{userTenantId}", status: "active" },
                dateField: "dueDate",
            },
        },
    ];
}
```

### Technical Details

**Components:**

-   `DashboardWidgets` - Main wrapper component
-   `RecentItemsWidget` - Recent items table
-   `StatsWidget` - Count/sum/average display
-   `UpcomingItemsWidget` - Future-dated items sorted by date

**Reused Components:**

-   `SectionBorder` - Card wrapper
-   `useDashboardData` - Data fetching hook
-   `getByPath` - Nested field access helper
-   `Link` - Navigation

**See:** `packages/product/services/home.ts` for a complete working example of an industry home config.

## Relationships Collection

Graph-like relationship tracking between entities using a generic
collection.

Structure:
{
\_id: ObjectId(),
tenantId: ObjectId(),
from: { kind: 'tasks', id: ObjectId() },
to: { kind: 'projects', id: ObjectId() },
rel: 'child_of' | 'has_data' | 'member_of',
meta: { custom: 'fields' },
createdAt: Date,
updatedAt: Date
}

Relationship Types:

-   child_of - Hierarchical parent-child (task → project)
-   has_data - Data association (project → event)
-   member_of - Access membership (userTenant → scope)

Auto-Creation:
Relationships are automatically created via afterNew hooks with recursive execution:

-   **Tasks**: Creates `child_of` relationship to parent
-   **Events**: Creates `has_data` relationship to project
-   **Memberships**: Creates `member_of` relationship to scope
-   **Applied Addons**: Creates `applied_to` relationship to parent
-   **Applied Plans**: Creates `applied_to` relationship to parent

**Recursive Hook Execution**:
Nested items now automatically trigger their own afterNew hooks!

Example - Creating a project that has events:

1. Project created (depth 0)
2. Project's afterNew → creates task with `triggerAfterHooks: true` (depth 1)
3. Task's afterNew → creates relationship automatically (depth 2) ✅
4. Project's afterNew → creates event with `triggerAfterHooks: true` (depth 1)
5. Event's afterNew → creates relationship automatically (depth 2) ✅
6. Project's afterNew → creates membership with `triggerAfterHooks: true` (depth 1)
7. Membership's afterNew → creates relationship automatically (depth 2) ✅

Configuration:

```typescript
afterNew: [
    {
        type: "newItem",
        category: "tasks",
        triggerAfterHooks: true, // Enable recursive hooks
        staticValues: { scope: "projects" },
        insertedItemValues: { scopeId: "_id" },
    },
];
```

Safety features:

-   Max depth: 3 levels (prevents infinite recursion)
-   Transaction integrity: All operations atomic
-   Full rollback on any error

**Auto-Deletion**:
Relationships automatically cleaned up on deletion via afterDelete hooks:

```typescript
afterDelete: [
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "from.id": "_id", // Field reference - resolves to actual ID
            "from.kind": "tasks", // Static value - used as-is
        },
    },
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "to.id": "_id",
            "to.kind": "tasks",
        },
    },
];
```

All deletions execute in atomic transactions - either ALL succeed or ALL rollback.

Query Helpers:

```typescript
import { getRelationships, getRelatedItems } from "@moix197/helpers";

// Get all relationships for an item
const rels = await getRelationships({
    tenantId,
    entityKind: "tasks",
    entityId: taskId,
    direction: "from", // or 'to' or 'both'
    models,
});

// Get related items directly
const projects = await getRelatedItems({
    tenantId,
    entityKind: "tasks",
    entityId: taskId,
    direction: "from",
    relType: "child_of",
    targetKind: "projects",
    models,
});
```

Status: ✅ Backend complete, ✅ Recursive hooks complete, ✅ Transaction support complete, ✅ Auto-deletion complete

### Lifecycle Hooks with Dot Notation

Auto-populate data when creating records:

```typescript
beforeNew: [
    {
        type: "addValue",
        userValues: {
            "createdBy.email": "userTenant.displayName", // Nested objects
            "owner.id": "userTenant._id",
        },
        staticValues: {
            industry: "workshop",
            status: "active",
        },
        fromDbValues: [
            {
                // Pull data from other collections
                name: "contacts",
                valuesToUse: [
                    {
                        key: "client.info.name",
                        value: "profile.displayName",
                    },
                ],
            },
        ],
    },
];
```

### Email Hooks

Send automated emails from lifecycle hooks using Amazon SES:

```typescript
afterUpdate: [
    {
        type: "sendEmail",
        triggerFields: ["status"], // Only when status changes
        condition: {
            path: "status",
            equals: "accepted",
        },
        recipients: {
            type: "specificUsers", // Same as notification recipients
            fields: ["userTenantId"],
        },
        email: {
            subject: "Your application to {title} was accepted!",
            body: `
                <div style="font-family: sans-serif; padding: 20px;">
                    <h2>Application Accepted!</h2>
                    <p>Good news, {userDisplay.name}!</p>
                    <p>Your application has been accepted.</p>
                    <a href="https://app.com/{scope}/{scopeId}"
                       style="background:#3b82f6;color:white;padding:10px 20px;text-decoration:none;">
                        View Details
                    </a>
                </div>
            `,
        },
    },
];
```

**Features:**

-   ✅ **Reuses notification recipient system** - Same 5 recipient types
-   ✅ **String interpolation** - Use `{field}` syntax for dynamic content
-   ✅ **Multiple templates** - Custom HTML, workspaceInvite, or verification
-   ✅ **Conditional execution** - Optional conditions and triggerFields
-   ✅ **Error isolation** - Email failures don't break main operations

**Recipient Types:** `members`, `roles`, `specificUsers`, `relatedMembers`, `self`

See `CLAUDE.md` for complete email hooks documentation and examples.

### sendNotification Hook Type

Send in-app notifications from lifecycle hooks. Notifications are **queued via BullMQ** and processed by a dedicated worker after the transaction commits. This ensures `fromDbValues` lookups see committed data and notifications are never sent if the transaction rolls back.

```typescript
afterNew: [
    {
        type: "sendNotification",
        recipients: {
            type: "relatedMembers", // Same 5 types as email hooks
            relationField: "scopeId",
            scope: "scope",
        },
        notification: {
            title: "New comment on {projectTitle}",
            message: "{senderDisplay.name} left a comment",
            type: "info", // info | success | warning | error
            priority: "normal", // low | normal | high
            linkTo: {
                category: "projects",
                itemId: "scopeId",
            },
        },
        fromDbValues: [
            {
                name: "projects",
                dynamicData: [{ key: "_id", value: "scopeId" }],
                valuesToUse: [{ key: "projectTitle", value: "title" }],
            },
        ],
    },
];
```

**Features:**

-   **Queue-based processing** - Uses `@moix197/queue` (BullMQ) for async delivery via the `notifications` queue
-   **Inline fallback** - When Redis/workers are unavailable (local dev without Redis), notifications process synchronously
-   **Transaction-safe** - Runs after commit via `executeSideEffects`, so `fromDbValues` lookups always see committed data
-   **Same recipient types as email hooks** - `members`, `roles`, `specificUsers`, `relatedMembers`, `self`
-   **String interpolation** - Use `{field}` syntax in title and message
-   **Error isolation** - Notification failures never break the main operation

**Worker registration** (`apps/base-app/src/config/setupWorkers.ts`):

The notification worker is initialized at app startup alongside other workers, using the DI pattern (models and DB functions injected via closure, not serialized in job payload).

**Recipient Types:** `members`, `roles`, `specificUsers`, `relatedMembers`, `self`

### deleteItem Hook Type

Automatically delete related items when a record is deleted:

```typescript
afterDelete: [
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "from.id": "_id", // Resolves to deleted item's ID
            "from.kind": "tasks", // Static value
        },
    },
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "to.id": "_id",
            "to.kind": "tasks",
        },
    },
];
```

**Filter Resolution Rules**:

-   **Static values**: Used as-is (e.g., `"tasks"`, `"userTenants"`)
-   **Field references (with `_`)**: Resolved from deleted item (e.g., `"_id"` → actual ID)
-   **Field references (without `_`)**: Resolved if field exists in deleted item (e.g., `"userId"` → actual user ID)

**Transaction Safety**:
All delete operations (main item + hook deletions) execute atomically in a MongoDB transaction:

-   If ANY deletion fails, ALL deletions rollback
-   No orphaned data
-   Clean error messages

**Example - Complete Cleanup**:

```typescript
// When a membership is deleted:
afterDelete: [
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "from.id": "userId", // membership.userId
            "from.kind": "userTenants",
        },
    },
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "to.id": "userId",
            "to.kind": "userTenants",
        },
    },
    {
        type: "broadcastRefetch", // Non-delete hooks run after transaction
    },
];
```

Result: Membership + all its relationships deleted atomically. If relationship deletion fails, membership stays intact (rollback).

## 📋 Form Field Types

| Type               | Description         | Example              |
| ------------------ | ------------------- | -------------------- |
| `text`             | Text input          | Name, description    |
| `email`            | Email validation    | Contact email        |
| `number`           | Numeric input       | Price, quantity      |
| `date`             | Date picker         | Due date, event date |
| `select`           | Dropdown            | Status, category     |
| `searchableSelect` | Searchable dropdown | Client selection     |
| `updateToggle`     | Boolean switch      | Active/inactive      |

### Date Field Options

```typescript
{
    name: "eventDate",
    type: "date",
    dateView: "full",      // "full" | "month" | "year" | "month-year"
    minDate: new Date(),   // Restrict date range
    maxDate: new Date(2030, 11, 31)
}
```

## 📊 List & Table Display

The `itemsTable` property inside `arrayList` or `related` config entries controls how items render in the dashboard — as a table grid, stacked card list, or grouped into collapsible sections.

### Config Shape

```typescript
itemsTable: {
    values: TableValue[],                   // Column/field definitions (required)
    indexValueName?: string,                // Row numbering label
    quickMenu?: string[],                   // Legacy action items
    initialLimit?: number,                  // Show N items, then "Show all" button
    displayMode?: "table" | "list",         // Default display mode (default: "table")
    allowDisplayModeToggle?: boolean,       // Let users switch between table/list (default: false)
    groupBy?: string,                       // Field to group items by (dot-notation supported)
    groupOrder?: string[],                  // Explicit group ordering (applies only when grouping by the groupBy field)
    allowGroupToggle?: boolean,             // Dropdown to pick any visible column to group by (default: false)
}
```

### Property Reference

| Property | Type | Default | Description |
|---|---|---|---|
| `values` | `TableValue[]` | required | Column/field definitions — each entry has `value`, `label`, `type`, etc. |
| `indexValueName` | `string` | — | Row numbering label |
| `initialLimit` | `number` | — | Truncates the list and shows a "Show all X items" button |
| `displayMode` | `"table" \| "list"` | `"table"` | `"table"` = traditional grid (TableHover), `"list"` = two-line card layout (StackedList) |
| `allowDisplayModeToggle` | `boolean` | `false` | Shows a toggle icon so users can switch between table and list views. Preference persisted in localStorage |
| `groupBy` | `string` | — | Groups items into collapsible sections by this field. Supports dot-notation (e.g., `"meta.type"`) |
| `groupOrder` | `string[]` | — | Explicit ordering of groups. Groups in this array appear first (in order), remaining groups alphabetically. Groups in `groupOrder` with no matching items show as empty collapsed sections. Only applies when the active group field matches `groupBy` |
| `allowGroupToggle` | `boolean` | `false` | Shows a dropdown so users can pick any visible column to group by. The `groupBy` field becomes the default selection; users can switch to any other column or "None" for flat view. Selection persisted in localStorage |

### Display Modes

**Table mode** (`"table"`, default) — Traditional grid with column headers. Sticky header when >10 items. Sortable columns.

```
┌──────────────┬──────────┬────────────┬───┐
│ Title        │ Status   │ Due Date   │ ⋮ │
├──────────────┼──────────┼────────────┼───┤
│ Invoice #12  │ Pending  │ 03/28/2026 │ ⋮ │
│ Invoice #13  │ Paid     │ 04/01/2026 │ ⋮ │
└──────────────┴──────────┴────────────┴───┘
```

**List mode** (`"list"`) — Two-line card layout in a responsive grid (up to 3 columns on desktop). Fields auto-classified by type:

```
┌──────────────────────────────────────────────────────┐
│ Invoice #1234                       [Pending]    [⋮] │
│ Client: Acme Corp                       03/28/2026  │
└──────────────────────────────────────────────────────┘
```

-   **Top line**: primary field (first non-index column) + badge/status fields + quick menu
-   **Bottom line**: text metadata as `label: value` pairs + date fields

### Grouping

When `groupBy` is set, items are split into collapsible sections (using `SectionBorder`). Each group shows a badge with its item count. Terminal-status groups (e.g., "done", "canceled") are collapsed by default.

When `allowGroupToggle` is `true`, a dropdown appears next to the section header. Users can group by any visible column or choose "None" for a flat view. The selection is persisted in localStorage.

`groupOrder` only takes effect when grouping by the config's `groupBy` field. For any other field selected via the dropdown, groups sort alphabetically with "Other" last.

### Visual Enhancements

Both display modes include:

-   **Status left-border stripe** — 4px colored left border on each row, keyed to the item's status/badge field
-   **Column visual hierarchy** — Primary column (first) rendered semibold; secondary columns muted
-   **Show-more truncation** — When `initialLimit` is set, only N items shown with a "Show all X items" button

Table mode additionally has:

-   **Sticky header** — Column headers pin to the top when scrolling lists with >10 items

### Config Examples

**Simple — truncation only:**

```typescript
itemsTable: {
    initialLimit: 10,
    values: [
        { value: "title", label: "Title" },
        { value: "status", label: "Status", type: "badge" },
        { value: "dueAt", label: "Due", type: "date" },
    ],
}
```

**List view with toggle:**

```typescript
itemsTable: {
    displayMode: "list",
    allowDisplayModeToggle: true,
    values: [
        { value: "title", label: "Title" },
        { value: "status", label: "Status", type: "badge" },
        { value: "clientDisplay.name", label: "Client" },
        { value: "dueAt", label: "Due", type: "date" },
    ],
}
```

**Full-featured — grouping + display toggle + truncation:**

```typescript
itemsTable: {
    initialLimit: 15,
    displayMode: "list",
    allowDisplayModeToggle: true,
    groupBy: "status",
    groupOrder: ["todo", "in_progress", "review", "done", "canceled"],
    allowGroupToggle: true,
    values: [
        { value: "title", label: "Title" },
        { value: "status", label: "Status", type: "badge" },
        { value: "documentName", label: "Document" },
        { value: "dueAt", label: "Due", type: "date" },
        { type: "quickMenu" },
    ],
}
```

## 📅 Flexible Date Tracking System

The system supports **flexible, industry-specific date milestones** through a `dates` array, while maintaining root-level dates for common queries.

### Why Flexible Dates?

Different industries need different date milestones:

-   **Events**: Lead date, booked date, opening date, closing date
-   **Subscriptions**: Membership start, trial end, renewal date
-   **Repairs**: Visit date, parts due, delivery date
-   **Consulting**: Discovery call, proposal sent, contract signed, project start

### Model Structure

Both **Projects** and **Tasks** support flexible dates:

```typescript
// DateEntry interface (shared by both models)
interface DateEntry {
    _id?: ObjectId;
    kind: string;        // "lead" | "booked" | "event" | "opening" | custom
    label?: string;      // Human-readable: "Lead created", "Opening"
    utc: Date;           // Canonical timestamp (required)
    tz?: string;         // IANA timezone: "America/Chicago"
    meta?: object;       // Optional metadata
}

// Projects Model
{
    // Root-level dates (frequently-queried, indexed)
    startsAt?: Date,        // When work begins
    dueAt?: Date,           // Final deadline
    completedAt?: Date,     // When completed

    // Flexible industry-specific milestones
    dates?: DateEntry[]
}

// Tasks Model
{
    // Root-level dates (frequently-queried, indexed)
    startAt?: Date,         // Task start
    dueAt?: Date,           // Task deadline
    completedAt?: Date,     // Task completion

    // Flexible milestone tracking
    dates?: DateEntry[]
}
```

### Helper Functions

Use the date helpers from `@moix197/helpers` to work with the dates array:

```typescript
import {
    getDateByKind,
    setDateByKind,
    removeDateByKind,
    getLatestDate,
    getEarliestDate,
    sortDatesByTime,
} from "@moix197/helpers";

// Set a date milestone
const updatedDates = setDateByKind(
    project.dates,
    "lead", // kind
    new Date(), // utc
    "Lead created", // label
    "America/Chicago" // timezone
);

// Get a specific date
const openingDate = getDateByKind(event.dates, "opening");
console.log(openingDate?.utc); // Date object
console.log(openingDate?.label); // "Opening"
console.log(openingDate?.tz); // "America/Chicago"

// Get latest milestone
const lastMilestone = getLatestDate(project.dates);

// Get earliest milestone
const firstMilestone = getEarliestDate(project.dates);

// Sort all dates chronologically
const sortedDates = sortDatesByTime(project.dates, "asc");

// Remove a date milestone
const updatedDates = removeDateByKind(project.dates, "lead");
```

### Industry Examples

**Event**:

```typescript
// Event project with several dates
const eventProject = {
    title: "Smith Conference",
    startsAt: new Date("2025-06-01"), // Start prep work
    dueAt: new Date("2025-07-15"), // Final delivery
    dates: [
        {
            kind: "lead",
            label: "Lead created",
            utc: new Date("2025-01-10"),
            tz: "America/New_York",
        },
        {
            kind: "booked",
            label: "Contract signed",
            utc: new Date("2025-02-01"),
            tz: "America/New_York",
        },
        {
            kind: "opening",
            label: "Opening",
            utc: new Date("2025-06-20T18:00:00"),
            tz: "America/Chicago",
        },
        {
            kind: "closing",
            label: "Closing talk",
            utc: new Date("2025-06-20T19:00:00"),
            tz: "America/Chicago",
        },
    ],
};
```

**Membership**:

```typescript
// Membership project
const memberProject = {
    title: "John Smith Membership",
    startsAt: new Date("2025-01-01"), // Membership start
    dueAt: new Date("2026-01-01"), // Renewal date
    dates: [
        {
            kind: "trial_start",
            label: "Free trial begins",
            utc: new Date("2024-12-15"),
            tz: "America/Los_Angeles",
        },
        {
            kind: "trial_end",
            label: "Trial expires",
            utc: new Date("2024-12-31"),
            tz: "America/Los_Angeles",
        },
        {
            kind: "membership_start",
            label: "Full membership activated",
            utc: new Date("2025-01-01"),
            tz: "America/Los_Angeles",
        },
        {
            kind: "assessment",
            label: "First assessment",
            utc: new Date("2025-01-05"),
            tz: "America/Los_Angeles",
        },
    ],
};
```

**Consulting Project**:

```typescript
// Consulting engagement
const consultingProject = {
    title: "Digital Transformation Project",
    startsAt: new Date("2025-02-01"), // Engagement start
    dueAt: new Date("2025-08-31"), // Project end
    dates: [
        {
            kind: "discovery_call",
            label: "Initial discovery call",
            utc: new Date("2025-01-10T10:00:00"),
            tz: "America/New_York",
        },
        {
            kind: "proposal_sent",
            label: "Proposal delivered",
            utc: new Date("2025-01-15"),
            tz: "America/New_York",
        },
        {
            kind: "contract_signed",
            label: "Contract executed",
            utc: new Date("2025-01-25"),
            tz: "America/New_York",
        },
        {
            kind: "kickoff",
            label: "Project kickoff meeting",
            utc: new Date("2025-02-01T09:00:00"),
            tz: "America/New_York",
        },
    ],
};
```

### Backward Compatibility

The system maintains backward compatibility with existing date fields:

```typescript
// Deprecated fields (still work, kept for migration)
leadAt?: Date;
bookedAt?: Date;
eventDate?: Date;  // Projects only
```

These fields continue to work but new code should use the `dates` array for industry-specific milestones and root-level fields (`startsAt`, `dueAt`, `completedAt`) for common dates.

### Performance

-   **Root-level dates are indexed** for fast queries and sorting
-   **Dates array supports flexible milestones** without schema changes
-   **Timezone preservation** maintains event context across regions

## 🔒 Security & Multi-Tenancy

### Built-in Security

-   **Authentication**: Google OAuth integration + email magic links. Magic-link tokens are stored only as SHA-256 hashes (`@moix197/auth/src/server/magicLinkToken`), are single use, expire after 30 minutes (`MAGIC_LINK_TTL_MINUTES`; the OTP code shares the same lifetime), and a successful sign-in (link or OTP) revokes the email's other pending links / codes (best effort). Every sign-in path (magic link, OTP, Google) finds the user through one resolver (`apps/base-app/src/lib/userAccountResolver.ts`): the normalised email (trim + lowercase) first, then a case-insensitive match for rows stored before normalisation: one match is used and its `account` rewritten lowercase, several matches **refuse the sign-in** (logged with the user ids; fix them by hand), none creates the user lowercase (`users.account` has `lowercase` + `trim`). `npm run users:normalize-accounts` (in `apps/base-app`, dry run by default, `-- --apply` to rewrite the non-colliding rows) reports mixed-case accounts and collisions (user ids and normalised addresses only). New rows are always stored lowercase, so an exact hit needs no second look. A database with users from before the normalisation can also hold a twin (a legacy `Bob@X.com` beside `bob@x.com`): set `AUTH_LEGACY_ACCOUNT_CHECK=on` (default off) to look for one on every sign-in and refuse it the same way, at the cost of one extra regex scan of `users` per sign-in, until the script reports 0 collisions and 0 rewrites. Links mailed before the normalisation deploy fail like an unknown link (request a new one). `callbackUrl` values are accepted only as same-origin relative paths (`toSafeRelativePath` / `isSafeRelativePath` in `@moix197/helpers`): send-magic-link drops unsafe ones, the login/verify pages and the NextAuth `redirect` callback fall back to `/dashboard`. Sessions last `AUTH_SESSION_MAX_AGE_SECONDS` (default 7 days), but the cookie is never trusted alone: `requireUserWithRole` / `getVerifiedSessionUser` (`@moix197/auth`) re-read the `users` record by id on every request and reject deleted or banned (`role: "banned"`) users, failing closed on DB errors; system-role checks use the current DB role, so bans/demotions apply on the next request. Banned users also cannot sign in (NextAuth `signIn` callback, `/api/auth/verify-otp`). `users.role` is the platform-wide system role: no form or generic write route (`/api/update`, `/api/bulkUpdate`) can change it, for anyone; a ban is set directly in the database. The edge proxy (`src/proxy.ts`) is only a cookie-presence redirect gate. The `jwt` callback still refreshes the role shown in the client session every `AUTH_ROLE_REFRESH_SECONDS` (default 5 min)
-   **Rate limiting**: `/api/auth/send-magic-link` is limited per client IP by its `routeConfig.rateLimit` (5/min, fixed window, `@moix197/rate-limit`) then per normalized email (trim + lowercase, `normalizeEmail`) in two tiers per 15 minutes (`apps/base-app/src/lib/magicLinkRateLimit.ts`): 3 per email + client IP (`MAGIC_LINK_RATE_LIMIT_PER_EMAIL_IP`; only when the client IP is known, IPv6 keyed by /64), then a ceiling of 5 per email across all IPs (`MAGIC_LINK_RATE_LIMIT_PER_EMAIL`; window `MAGIC_LINK_RATE_LIMIT_WINDOW_MS`). Requests refused by an earlier check don't count against later ones. One source gets at most 3 mails into an address per window, all sources together at most 5. Aliases are **distinct addresses** with their own budgets (`a+1@x.com`, `a.b@gmail.com`), so one real inbox can receive more through aliases. Email-limited requests get the normal success response but send no email. Issuing a link **never revokes earlier ones** (they expire with `MAGIC_LINK_TTL_MINUTES`), so nobody can invalidate a link the owner already received. All are `durable` limits (the email ones pinned to Mongo, see "Durable rate limits"): counted in Redis or Mongo, so they hold across serverless instances; if the counter store fails the request fails (closed). The client IP for every per-IP limit comes from `extractIp` (`@moix197/rate-limit`): Vercel's `x-real-ip` when `VERCEL` is set (never set `VERCEL` off Vercel: the header is then trusted blindly); behind your own reverse proxy set `RATE_LIMIT_TRUSTED_PROXY` to the number of proxies that **append** `X-Forwarded-For` (`1` for a single nginx with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`), and the N-th entry from the right is used (client-supplied entries are ignored; fewer entries than N = no IP). A proxy that only sets `X-Real-IP` does **not** work: Next.js fills `X-Forwarded-For` itself, so every client would resolve to the proxy's address (warned once at runtime). Without either, no client IP is known: an ERROR is logged on every boot in production (and repeated hourly while it holds), per-IP limits are skipped, and the unauthenticated email/write endpoints count in one site-wide no-IP bucket each (see the table under "Durable rate limits"). Magic-link tokens are stored only as SHA-256 hashes and are single-use.
-   **OTP brute force**: the 6-digit OTP (900,000 codes, `randomInt(100000, 1000000)`) is stored only as an HMAC keyed with the session secret and bound to the address (`lib/otpCodeHash.ts`; changing that secret invalidates pending codes), and allows 5 attempts per issued token, counted atomically before a constant-time compare; reaching the cap disables only that token's OTP (its magic link stays valid until expiry). verify-otp checks the newest token only, and at most 5 tokens per address are issued per 15 min, so an attacker gets at most 25 guesses per address per fixed 15-minute window: success probability about 25 / 900,000 = 0.0028% per window and 96 x 25 = 2,400 / 900,000 = about 0.27% per day (at the default ceiling of 5; raising `MAGIC_LINK_RATE_LIMIT_PER_EMAIL` raises both proportionally). These bounds hold however many IPs the attacker uses.
-   **Workspace invites**: `/api/generateWorkspaceInvite` (tenant owners only, always writes to `invites`) is limited per membership (20/h, `routeConfig.rateLimit`), per tenant (100/day) and per inviting user (50/h) via `consumeWorkspaceInviteBudget` (`apps/base-app/src/lib/inviteRateLimit.ts`). `/api/acceptinvite` validates `tenantId`/`token`, refuses existing members and claims the invite with one conditional `pending -> accepted` update, so a double accept cannot create two memberships.
-   **Authorization**: Role-based permissions per tenant. `requireUserWithRole` only looks up a `userTenants` membership with an explicit ObjectId `data.tenantId` (any call with `requiredPermissions` or tenant roles must pass the active tenant)
-   **Data Isolation**: All data filtered by `tenantId`. Read routes apply it last via `scopeFilterToTenant()` (`@moix197/helpers`) so client filters can't override it. Client filters go through `parseFiltersAndSort()` (drops `$`-operator keys and object values, escapes and caps regex input at 100 chars) or `sanitizeEqualityFilter()` (primitive equality only, optional key allow-list). `/api/getAssignedItems` refuses (400 `invalidCategory`) any category with a custom `/api/getData` fetcher (`DATA_FETCHERS`, e.g. redacted `queueJobHistory`), since it reads with `getDataFromDb` directly. `/api/getData` and `/api/getAssignedItems` pass the caller's read access (`FilterFieldAccess`): filters and `_sort` on declared fields outside the caller's readable set are dropped, and so are those on `data.privateFields` (stored fields no form shows, e.g. a contact's `taxId`, `notes` and `vendorProfile`), so their values cannot be guessed; undeclared reference keys (`scopeId`, `userId`, `memberId`, ...) only match by exact equality / `$in`, and `_id`/`tenantId`/`createdAt`/`updatedAt` always pass. `buildDataScopeFilter()` throws (fails closed) when a user-scoped category has no `userTenant._id`
-   **Single-item writes**: `/api/delete` and `/api/update` require a 24-hex ObjectId string and match the filter built by `buildScopedItemFilter()` (`@moix197/server-helpers`): `{ _id, tenantId }` from the verified membership (`buildTenantItemFilter()` / `getMembershipTenantId()`) AND the category data scope (`buildDataScopeFilter()`, same rule as reads), so items of user-scoped categories (`userOnly` notifications, default-scoped filterPresets, ...) can only be changed by their owner (or a global-visibility role when the scope isn't `userOnly`); `tenants` items must be the active tenant and `users` items the caller. Out-of-scope items return 404. `/api/bulkUpdate` runs the same per-item path (`updateItemForCaller()` in `apps/base-app/src/app/api/update/updateItem.ts`). After the write, server-side effects (`afterUpdate` hooks, side effects, access mirroring, parent hooks, the item event) reload the item by `{ _id, tenantId }` only, so they still run when the update moved it out of the caller's scope (e.g. reassigned to another member); the document returned to the caller is still read with the scoped filter, and an item no longer visible to them yields only the id + written values. The primary delete runs as `deleteOne` (`single: true` transaction op)
-   **Input Validation**: Config-driven validation rules. User HTML (`richText` fields, comment bodies, book pages) goes through the allow-list sanitizer `sanitizeRichTextHtml()` (`@moix197/helpers/src/sanitizeHtml`, built on `sanitize-html`) on write in `validateValuesFromDataModelAndReturnOnlyValidOnes` and again before any `dangerouslySetInnerHTML`; never render user HTML without it. Book pages render with `sanitizeBookHtml()`, which additionally allows a few inline styles (color, background-color, text-align, font-weight, font-style, text-decoration) and https iframes from YouTube / youtube-nocookie / player.vimeo.com; comments keep the strict profile
-   **Request bodies (API convention)**: routes that read fields from a JSON body declare it once as a Zod schema (classic `zod`, server-only) and read it with `parseRequestBody(schema, body, toError)` (`apps/base-app/src/lib/parseRequestBody.ts`) inside the handler, after auth: it returns the typed output (unknown keys stripped) or throws `UserFacingError(toError(firstIssue))`, where `toError` maps the first issue (schema key order; a non-object body is one root issue) to the route's existing key and status, so responses don't change. A schema lists every key the handler reads and reproduces the old acceptance (no extra tightening); `tenantIdFrom` resolvers keep reading the raw body, the server `tenantId` always wins, and a parsed body is never spread into a query. Used by `/api/auth/send-magic-link` (`email` non-empty string → else 400 `errors.emailRequired`; `callbackUrl` any type, unsafe values dropped) and `/api/auth/verify-otp` (after the session-secret check; `email` then `otpCode` non-empty strings → 400 `errors.emailRequired` / `errors.otpCodeRequired`, no token lookup). A JSON `null` body on these two routes now answers that 400 (it was a 500). Also used by `/api/acceptinvite` (before auth, as before: `token` non-empty string and `tenantId` ObjectId string, else 400 `errors.invalidId`), `/api/subscriptions/cancel-scheduled` (`subscriptionId` ObjectId string, else 400 `errors.invalidId`; the lookup uses `ctx.tenantId`) and `/api/delete` (`category` as the auth middleware requires it, else 400 `errors.invalidCategory`; `id || _id || itemId` coalesced and checked after the paused-workspace check, else 400 `errors.itemIdRequired`; a non-string `activeTenant._id` falls back to the membership tenant for broadcasts). `/api/payments/capture` (`orderId` non-empty string) and `/api/payments/subscription` (`newPlanId` ObjectId string, optional `merchantAccountId` ObjectId string; checked after the system tenant resolves) use `schema.safeParse` and keep returning their `{ err: true, message }` literal with no DB read or provider call. `/api/admin/queue/[action]` parses after the owner check and the action allowlist: `confirm: true` (else, or a non-object / invalid JSON body, 400 `errors.confirmationRequired`), then the `queueName` allowlist (non-strings fail it, 400 `errors.invalidQueueName`) and, for `retry` / `remove`, a string `jobId` (non-strings are ignored, 400 `errors.jobIdRequired`). `/api/admin/billing/actions/[action]` keeps its per-action validation in `@moix197/payments`
-   **Select options**: `select` / `searchableSelect` / `multiSearchableSelect` fields with static `options` (string arrays or `{ value, name }` objects) reject values outside the list (e.g. `tenants.industry` only accepts the industries listed in its create form). String option sources are only enforced when the caller injects `resolveOptions` into `validateValuesFromDataModelAndReturnOnlyValidOnes`; `buildOptionsResolver(industry)` (`apps/base-app/src/data/roles/utils.ts`) resolves `"roles"` to the tenant industry's role keys (wired in `/api/generateWorkspaceInvite`). Other DB-backed sources (`"contacts"`, `"userTenants"`, ...) are not resolved
-   **Records to keep**: categories with `preventDelete: true` (`invoices`, `transactions`, `userActivity`, `queueJobHistory`) can't be deleted through `/api/delete` by anyone, whatever the role's permissions (403 `errors.deleteNotAllowed`), and their related lists show no delete button; void an invoice instead. The `transactions`, `userActivity` and `queueJobHistory` models also refuse every delete themselves (`keepRecords`, `apps/base-app/src/lib/keptRecords.ts`: cascades, hooks, scripts); activity and job history can't be updated either, and a transaction keeps its tenant, invoice, provider and ids while its status can still change. Database expiry still applies: activity after 90 days, job history after 14
-   **Membership hierarchy**: every role in `roles/registry.ts` has a numeric `rank` (owner highest). `userTenants` runs the `validateMembershipChange` hook (`@moix197/server-helpers`) on update and delete: members can only manage and assign roles ranked at or below their own, cannot change their own role or status, and the last active owner cannot be demoted, deactivated or deleted (checked inside the write transaction, race-safe against concurrent demotions). `userTenants` also sets `disableBulkUpdate: true` so memberships are only changed one at a time
-   **Payment Security**: Merchant credentials are write-only (`writeOnly: true` in `merchantAccount.ts`): the browser only learns which ones are saved, and the form replaces one by typing a new value. Auto-encrypted merchant credentials (MerchantAccounts / EmailIntegration hooks encrypt `credentials` in `$set`, top-level operator-less updates and dotted `credentials.x` keys and `$setOnInsert.credentials`; pipeline (array) updates touching credentials are refused; `apps/base-app/src/lib/mongooseCredentialHooks.ts`)

### Security Headers & CI Hardening

-   **Headers** (`apps/base-app/next.config.mjs` `headers()`): `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options: DENY` + enforced CSP `frame-ancestors 'none'` (the app is not embedded anywhere), `Permissions-Policy`, and HSTS in production only. Works in both standalone and `VERCEL` builds.
-   **CSP rollout**: the full policy ships as `Content-Security-Policy-Report-Only` (`cspReportOnly` in `next.config.mjs`). Watch the browser console for violations on real flows (PayPal, MercadoPago, Supabase storage, video embeds), adjust the allow-lists, then promote it by changing the header key to `Content-Security-Policy` (keep `'unsafe-inline'` for scripts until the theme bootstrap script uses a nonce).
-   **CI**: `npm audit --omit=dev --audit-level=high` is blocking: a new high/critical advisory in a production dependency fails CI, and so blocks deploys, until it is updated; the moderate report is non-blocking; the browser tests run in a job of their own, without secrets, and keep their report for 7 days when they fail; CodeQL (public repos, or `CODEQL_ENABLED=true`) and gitleaks run in `.github/workflows/`; Dependabot opens weekly grouped npm and GitHub Actions updates. The secret scan covers every new commit of every push, merged ones included, and once a week the whole history (`scripts/secret-scan.mjs`); the gitleaks version and its fingerprint are pinned in `secret-scan.yml` and raised by hand. False alarms: `.gitleaks.toml` for patterns, `.gitleaksignore` for single findings.
-   **Coverage**: `npm run test:coverage` prints a summary and writes `coverage/` (no thresholds yet).
-   **Route boundaries**: `error.tsx`, `global-error.tsx`, `not-found.tsx` and `loading.tsx` in `apps/base-app/src/app` (plus dashboard `error.tsx`/`loading.tsx`) show a generic message with a retry button and never print the error message or stack. The manual PayPal harness at `/dashboard/[tenantSlug]/test-paypal-payment` returns 404 in production.

### Permission System

The system supports two permission models that can be used together:

#### Category-Level Permissions

Grant broad access to all instances of a category:

```typescript
// roles/registry.ts
workshop: {
    owner: {
        // Full access to all categories
        permissions: ["projects:*", "contacts:*", "payments:*"]
    },
    planner: {
        // Read-only access to projects
        permissions: ["projects:read", "contacts:*"]
    }
}
```

**Format:** `"{category}:{action}"` where action is `create`, `read`, `update`, `delete`, or `*` (all)

#### Scope-Aware Field Permissions

Restrict permissions based on parent category context using `fieldPermissions`:

```typescript
workshop: {
    technician: {
        // Category-level: Can work with tasks
        permissions: ["tasks:*"],

        // Scope-based: Different access per parent category
        fieldPermissions: {
            comments: {
                read: {
                    tasks: ["*"],              // Can read all comment fields on tasks
                    projects: [],              // Cannot read comments on projects
                },
                create: {
                    tasks: ["content", "attachments"],  // Limited fields when creating
                },
            },
            fileSystem: {
                read: {
                    tasks: ["*"],              // Can see files on tasks
                    // No access to files on projects/events
                }
            }
        }
    }
}
```

**Format:** `fieldPermissions.{category}.{action}.{parentCategory}: string[]`

**Reads under a parent-scoped grant** (`/api/getData`, `/api/getBulkData`, via `fetchCategoryData`): the request must send `parentCategory` (an own config key of the tenant's industry) and `parentItemId` (ObjectId); the caller must be able to read that parent through the normal read path (permissions, data scope, visibility; otherwise `allowed: false`, same as not found); the child query is then pinned server-side to `{ scope: parentCategory, scopeId: parentItemId }` (fileSystem: files whose `rootName` is the parent id). A `parentCategory` without `parentItemId` reads nothing. Roles without a parent-scoped grant are unaffected.

**Field Arrays:**

-   `["*"]` - All fields (full access)
-   `["field1", "field2"]` - Specific fields only
-   `[]` - No access (empty array)
-   Omitted - No access (undefined)

#### How It Works

1. **Permission Check Flow:**

    ```
    User views task → Opens comments
    ↓
    Check: Does user have "comments:read"? (category-level)
    ↓ No
    Check: Does user have fieldPermissions.comments.read.tasks? (scope-based)
    ↓ Yes: ["*"]
    ↓
    User can see all comment fields on this task
    ```

2. **Mixed Permissions:**

    ```typescript
    {
        permissions: ["comments:create"],  // Category-level: can create everywhere
        fieldPermissions: {
            comments: {
                read: {
                    tasks: ["*"],       // Scope-based: read only on tasks
                    projects: ["*"]     // Scope-based: read only on projects
                }
            }
        }
    }
    ```

    Result:

    - ✅ Can **create** comments on tasks, projects, events (category-level)
    - ✅ Can **read** comments on tasks (scope-based)
    - ✅ Can **read** comments on projects (scope-based)
    - ❌ Cannot **read** comments on events (no scope permission)

3. **Automatic Related Items Filtering:**

    Related items in forms are automatically filtered based on permissions:

    ```typescript
    // Technician viewing a task
    // Has: fieldPermissions.comments.read.tasks: ["*"]

    // Config returned to frontend:
    forms.update.related = [
        { name: "comments", ... }  // ✅ Included
    ]

    // Same technician viewing a project
    // No permission for comments on projects

    // Config returned to frontend:
    forms.update.related = []  // ✅ Empty - no access
    ```

#### Real-World Example

A workshop with restricted access:

```typescript
workshop: {
    technician: {
        permissions: ["tasks:*", "interests:create"],

        fieldPermissions: {
            // Can only see comments on their assigned tasks
            comments: {
                read: { tasks: ["*"] },
                create: { tasks: ["*"] },
                update: { tasks: ["*"] },
                delete: { tasks: ["*"] },
            },

            // Can only access files on their tasks
            fileSystem: {
                read: { tasks: ["*"] },
                create: { tasks: ["*"] },
            },

            // Can see limited project info
            projects: {
                read: ["title", "dueDate", "client"]
            }
        }
    }
}
```

**Result:**

-   Full CRUD on tasks (category-level)
-   Can create interests anywhere (category-level)
-   Comments visible ONLY on tasks (scope-based)
-   Files visible ONLY on tasks (scope-based)
-   Projects show limited fields (field-level)
-   Related items automatically filtered based on context

#### Permission Precedence

When both patterns exist:

1. **Category-level** checked first (e.g., `comments:read`)
2. **Scope-based** checked if no category-level permission
3. **Field-level** checked last for field restrictions

**Example:**

```typescript
permissions: ["comments:read"],  // ← Takes precedence (grants access everywhere)
fieldPermissions: {
    comments: {
        read: { tasks: ["*"] }   // ← Ignored (category-level already grants access)
    }
}
```

#### Global Visibility

Registry-based configuration that allows specific roles to see **ALL items** in certain categories, bypassing normal membership/visibility filtering while still respecting permission checks.

**Configuration:**

```typescript
// apps/base-app/src/data/roles/registry.ts
workshop: {
    owner: {
        permissions: ["projects:*", "tasks:*", ...],
        globalVisibility: ["*"],  // See all items in ALL categories
    },

    admin: {
        permissions: ["projects:*", "tasks:*"],
        globalVisibility: ["projects", "tasks"],  // Only specific categories
    },

    projectManager: {
        permissions: ["projects:*", "tasks:read"],
        globalVisibility: ["projects"],  // Only see all projects
    },

    technician: {
        permissions: ["tasks:read"],
        // No globalVisibility - sees only assigned items
    }
}
```

**Options:**

-   `["*"]` - See all items in all categories (typical for owner)
-   `["projects", "tasks"]` - See all items in specific categories only
-   Omit or `[]` - Normal visibility/membership rules apply

**Key Features:**

-   ✅ Works with role inheritance (child inherits parent's `globalVisibility`)
-   ✅ Still requires category-level permission (e.g., `projects:read`)
-   ✅ No hardcoding required - single source of truth in registry
-   ✅ Category-specific control for fine-grained access

**Example Use Cases:**

1. **Tenant Owner**: Full visibility across all categories

    ```typescript
    owner: {
        permissions: ["*"],
        globalVisibility: ["*"],  // See everything
    }
    ```

2. **Project Manager**: Limited to work-related items

    ```typescript
    projectManager: {
        permissions: ["projects:*", "tasks:*"],
        globalVisibility: ["projects", "tasks"],  // Only work items
    }
    ```

3. **Team Member**: Normal visibility rules (assigned items only)
    ```typescript
    teamMember: {
        permissions: ["tasks:read", "projects:read"],
        // No globalVisibility property
    }
    ```

**Shipped roles:** the owner of every industry (hand-written and `roles: "standard"`) has `["*"]`, and the standard member has `["contacts"]`. A role without it that reads a category with no `data.scope` gets only rows whose `userTenantId` is its own, so for collections without that field (invites, invoices, subscriptions) the list is empty: list the category in `globalVisibility`, or set `data.scope: "all"`.

**Personal data:** `data.scope: "userOnly"` (`notifications`, `userPreferences`, `filterPresets`) always stays limited to the current user, also for `["*"]`.

**Own notifications:** every role that has at least one right may read its own notifications and mark them as read, also a role an app wrote itself; `data/roles/ownNotifications.ts` adds `notifications:read` and `notifications:update`, so no role needs to list them. A `fieldPermissions` entry for `notifications` still limits the fields in the app, not in the daily summary email. In a paused (read-only) workspace they can be read but not marked as read. Deleting one's own needs `notifications:delete`, also through `notifications:*` or an inherited role (core's owner has it), and the bell shows the delete button only to those. Only the server creates notifications: the category has no create form. A notification belongs to one membership (`recipientId` is a `userTenants` id), so a person in two workspaces has two separate lists, a message for a whole workspace is one notification per active member, and a member who was paused or removed reads nothing. Someone invited again after a removal starts with an empty list.

**Important:** `globalVisibility` only bypasses visibility/membership filtering, NOT permission checks. Users still need the appropriate permissions to access categories.

## 💳 Payment Integration

Secure payment processing with multiple providers:

```typescript
// Frontend sends only IDs (never amounts)
const checkout = {
    planId: "plan_123", // ✅ Safe
    merchantAccountId: "acc_456", // ✅ Safe
    // amount: 100                // ❌ Never trust frontend for amounts
};

// Backend gets authoritative data from YOUR database
const plan = await getDataFromDb({ category: "plans", data: { _id: planId } });
const amount = plan.price; // ✅ Use YOUR data
```

### Credential encryption keys

Merchant account credentials, email integration credentials and PWA-bridge Gmail tokens are encrypted at rest (AES-256-GCM, per-tenant key) with the `PAYMENT_ENCRYPTION_KEY` / `PAYMENT_ENCRYPTION_SALT` pair, resolved by `getPaymentEncryptionKeys()` (`@moix197/helpers/src/server/appSecrets`):

-   **Both set** → used verbatim. Existing deployments keep decrypting what they stored; adding `APP_SECRET` changes nothing.
-   **Both unset** → both derived from `APP_SECRET` (see "`APP_SECRET`: one root secret").
-   **Only one set** → no keys: saving or updating credentials throws `Missing encryption keys in environment variables`, as before. An explicit half is never combined with a derived half.

At server startup (not during `next build`) `reportAppSecretStatus()` logs one **warning** when the pair is derived and one **error** when `APP_SECRET` is set but rejected; neither prints a value. A derived pair ties every stored credential to `APP_SECRET`: **never change `APP_SECRET`** (the credentials become undecryptable), and pin the pair with `npm run secrets:print` if you want it independent of `APP_SECRET`.

## 🔄 Queue System (BullMQ + Redis)

Domain-agnostic background job processing infrastructure. The `@moix197/queue` package is pure BullMQ infrastructure with zero business logic — consumer packages own their queue names, job data types, and worker processors.

### Overview

The queue system provides reliable background job processing using **BullMQ** and **Redis**. It handles:

-   ⏰ **Subscription Lifecycle**: Automated subscription state transitions (cancel expired, activate scheduled, PayPal grace period) — owned by `@moix197/payments`
-   📧 **Async Email Sending**: Non-blocking emails with automatic retries and sync fallback — owned by `@moix197/mailer`
-   📨 **Email Ingestion**: Gmail Pub/Sub push notifications and watch renewals — owned by `@moix197/email-integrations`
-   🤖 **AI Pipeline**: Email classification, context building, draft generation — owned by `@moix197/ai-email`
-   🔄 **Automatic Retries**: 3 attempts with exponential backoff for failed jobs
-   📊 **Job Scheduling**: Cron-based recurring tasks

**Architecture:** Each consumer package defines its own queue name as an `as const` local constant (e.g., `SUBSCRIPTION_QUEUE = "subscriptions" as const` in `packages/payments/src/constants.ts`). Workers register themselves via `QueueManager.registerWorker()` with the local constant. The queue package has no knowledge of domain queues — queues are created lazily on first `addJob()` or `registerWorker()` call.

**Drivers:** `QUEUE_DRIVER=bullmq` (default) uses Redis via `REDIS_URL` (`rediss://` enables TLS) or `REDIS_HOST`/`REDIS_PORT`. `QUEUE_DRIVER=inline` needs no Redis: jobs run in-process and recurring jobs run through `/api/cron/tick`. See [Serverless deployment (Vercel Hobby)](#️-serverless-deployment-vercel-hobby) and the `@moix197/queue` README.

### Quick Start

**1. Install Redis** (Production/Staging only)

```bash
# Ubuntu/Debian
sudo apt-get install redis-server
sudo systemctl enable redis
sudo systemctl start redis

# macOS
brew install redis
brew services start redis

# Docker
docker run -d -p 6379:6379 redis:latest
```

**2. Configure Environment Variables**

```env
# Enable workers (false for local dev, true for staging/production)
ENABLE_QUEUE_WORKERS=true

# Redis Configuration
REDIS_HOST=localhost
REDIS_PORT=6379
# Or one URL (takes precedence; rediss:// enables TLS, carries user/password/db)
# REDIS_URL=redis://user:password@host:6379/0

# Queue Settings (optional, has defaults)
QUEUE_CONCURRENCY_SUBSCRIPTION=5       # Subscription worker concurrency
QUEUE_CONCURRENCY_EMAIL=10            # Email worker concurrency
QUEUE_MAX_RETRIES=3                   # Max retry attempts
QUEUE_BACKOFF_DELAY=5000              # Retry delay (ms)
QUEUE_SUBSCRIPTION_CRON=*/15 * * * *  # Every 15 minutes

# Optional: resolved from the database by the system bootstrap when unset
SYSTEM_TENANT_ID=your-system-tenant-id  # For subscription workers
```

`SYSTEM_TENANT_ID` is optional. Resolution order: the env value when set (non-blank), else the id the [system bootstrap](#system-seed-automatic-first-boot-bootstrap) resolved from the database. A set value must be the system tenant's 24-hex ObjectId. Every request-time filter pinned to the system tenant reads it through `requireSystemTenantId()` (`apps/base-app/src/lib/systemTenant.ts`), which throws when the id is unresolved or malformed, so a missing value fails the request instead of collapsing `{ tenantId }` into a filter that matches every tenant (`/api/global/data`, `system.*` bulk reads, admin queue / user-activity routes, payment and subscription routes, payment webhooks). Those routes run after the bootstrap gate, so the id is resolved by then.

**3. Start Your Application**

Workers initialize automatically on app startup via `setupAllModules()`.

**Console Output:**

```
[Setup] Initializing BullMQ workers...
[Queue] Queue system initialized
[SubscriptionWorkers] Worker registered
[SubscriptionWorkers] Scheduled cancel-expired job (*/15 * * * *)
[SubscriptionWorkers] Scheduled activate-scheduled job (*/15 * * * *)
[SubscriptionWorkers] Scheduled cancel-paypal job (*/15 * * * *)
[SubscriptionWorkers] Scheduled cancel-superseded job (*/15 * * * *)
[SubscriptionWorkers] Scheduled sweep-unpaid-active job (*/15 * * * *)
[EmailWorkers] Worker registered successfully
[Setup] All workers initialized successfully
```

### Subscription Lifecycle Workers

Automated workers manage subscription state transitions (the main ones below; also `expire-trials`, `activate-paid`, `cleanup-duplicate-active`, see `packages/payments/README.md`):

#### 1. Cancel Expired Subscriptions

**Runs:** Every 15 minutes
**Finds:** Subscriptions where `status="active"` AND `cancelAt <= now()`, or a comp that ran out (`meta.compedBy.until <= now()`)
**Action:** Sets `status="cancelled"` (compare-and-set) and re-derives the tenant: with no other active paid platform subscription the workspace goes **read-only** (tenant `paused`, like an expired trial) and the bill-to contact gets the "payment not received" lapse email (once). When the tenant has a due `scheduled` downgrade the tenant is left to `activate-scheduled` (no pause, no email here: the successor can only activate once this row ended). Then it finishes every due `meta.pendingTenantSync` (a run that died between the two writes, a failed-payment suspension whose unpaid grace ran out, or a downgrade that has since activated).

**Why:** When users downgrade or cancel subscriptions, they keep access until the billing period ends (`cancelAt`). This worker automatically cancels access when that date arrives.

#### 2. Activate Scheduled Subscriptions

**Runs:** Every 15 minutes
**Finds:** Subscriptions where `status="scheduled"` AND `scheduledActivationDate <= now()`
**Action:**

-   **Another plan of the workspace is still active and has not run out** (for example one an operator gave it): nothing happens, the scheduled plan waits for the next run. Meanwhile the owner can cancel the scheduled one, also after its date.
-   **Free plan** (`price` 0): sets `status="active"`, calculates `currentPeriodStart` and `currentPeriodEnd` (tenant status from the plan, as before).
-   **Paid plan**: never activates on its own (a downgrade creates no checkout and no provider subscription, so nothing would ever bill it). The row becomes `payment_session_pending` with `meta.awaitingCheckout = { reason: "scheduled_downgrade", since }`, the tenant is set `paused` (the same read-only billing freeze an expired trial gets) and the bill-to contact gets a "complete payment" email. The owner completes checkout for the plan through the normal `POST /api/payments/subscription` flow, which first marks the awaiting row `expired` (`expireAwaitingCheckoutSubscriptions`) and creates a fresh one with a checkout session; activation then follows the usual verified-payment path.

**Why:** Downgrades are scheduled for the next billing cycle. This worker switches them at the right time, and a paid plan is never `active` without a verified payment.

**One scheduled row per tenant:** `POST /api/payments/subscription` reuses the tenant's `scheduled` row on a repeated downgrade, and the Subscription model's partial unique index `{ tenantId, parent_id }` (`status: "scheduled"`) makes a concurrent second insert fail (the route then updates the winner). The index cannot build while legacy duplicates exist: list them with `npm run subscriptions:find-duplicate-scheduled -w web_template` (report only, never deletes) and resolve them by hand.

#### 3. Cancel PayPal Subscriptions (48-Hour Grace Period)

**Runs:** Every 15 minutes
**Finds:** Subscriptions where:

-   `cancelAt - 48 hours <= now()` (within 48-hour window)
-   `status="active"` AND `cancelAt` is set
-   `paypalCancelledAt=null` (not already cancelled)

**Action:** Calls PayPal cancel API, sets `paypalCancelledAt` timestamp

**Why:** Allows users to cancel scheduled downgrades up to 48 hours before activation (anti-rage-quit), while ensuring PayPal subscription is cancelled before period end.

**Example Timeline:**

```
Day 1:  User subscribes to Pro plan
Day 15: User downgrades to Basic plan
        → cancelAt = Day 30 (end of current period)
        → PayPal subscription stays active
Day 28: Worker runs (48hrs before cancelAt)
        → Calls PayPal cancel API
        → Sets paypalCancelledAt = Day 28
        → User can no longer undo downgrade
Day 30: cancelExpiredSubscriptions worker runs
        → Sets status="cancelled" on Pro subscription
        → activateScheduledSubscriptions worker runs
        → Basic is free: activates it
        → Basic is paid: Basic awaits checkout (payment_session_pending),
          tenant paused + "complete payment" email until it is paid
```

#### 4. Cancel Superseded Provider Subscriptions (`cancel-superseded`)

**Runs:** Every 15 minutes (same queue, both drivers)
**Finds:** `cancelled`/`expired` subscriptions with `meta.pendingProviderCancel` set
**Action:** `cancelProviderSubscription` (the provider subscription id stored on the row → SYSTEM merchant account → provider). The job first ends suspended paid rows whose tenant has another active plan, so the provider stops retrying them. Success or "already cancelled" removes the flag (`meta.providerCancel = { at, code }`, `paypalCancelledAt`); a row that never had a provider subscription loses it with a `billing.subscription.provider_cancel_skipped` audit record. A paid row whose provider id is lost counts as a failure: `ALERT` at once, one `billing.subscription.provider_id_missing` audit record, and a red marker on the Billing operations page until an operator confirms the cancellation (`confirm-provider-cancelled`). A flag younger than 2 minutes is left alone (the activation that set it may still miss its compare-and-set and restore the old row). A failure keeps it (`attempts`, `lastAttemptAt`, `lastError`) and the row is retried after a growing backoff (15 min, doubling, max 24 h; skipped runs count as `skipped`), logged as an `ALERT` from the 5th failed attempt.

**Why:** When a new subscription activates (upgrade / plan switch webhook, `activate-paid` fallback, `cleanup-duplicate-active`), the old one is ended in the DB at once (one `active` per tenant) but its PayPal / MercadoPago subscription would keep charging. Any charge that still lands on an ended subscription is recorded (invoice + transaction) but never advances its period or reactivates it, and is written to the audit log as `billing.payment.refund_review` for an operator to refund by hand (never refunded automatically).

#### 5. Unpaid-Active Backstop Sweep (`sweep-unpaid-active`)

**Runs:** Every 15 minutes
**Finds:** SYSTEM subscriptions `active`, `price > 0`, not a comp (`meta.compedBy.until`), not a trial, not `interval: "unlimited"`, no due `cancelAt`, with `currentPeriodEnd` older than `SUBSCRIPTION_UNPAID_GRACE_DAYS` (default 3) and no verified paid platform invoice for a period ending after that point.
**Action:** `SUBSCRIPTION_UNPAID_SWEEP=report` (default) only logs each candidate (`[unpaidSweep] REPORT`), writes nothing. `enforce`: compare-and-set to `suspended` (`meta.unpaidLapse`), tenant `paused`, "payment not received" email, audit `billing.subscription.unpaid_lapse`. A later covering full-price payment for it (provider webhook, or the operator `mark-invoice-paid` action) advances the period, reactivates the subscription and unfreezes the tenant; a later lapse suspends it again (the marker is removed with `$unset`, never left `null`).

**Never hits:** renewals late within the grace period, manual renewals (`mark-invoice-paid` advances the period), comps, trials, free plans.

**Tenant access:** any platform subscription that stops granting access makes the workspace read-only (tenant `paused`) unless the tenant has another active paid plan: this sweep, the scheduled paid-plan lapse (`activate-scheduled`), cancel at period end / comp expiry (`cancel-expired`), a provider expiry, an operator cancellation, a refund that uncovers the period (at once), and a failed payment / provider suspension (once `SUBSCRIPTION_UNPAID_GRACE_DAYS` after the end of the latest verified paid period have passed, at once with no verified payment; `cancel-expired` applies a pause deferred by the grace). Every activation path unpauses it. A paused workspace cannot create, update, delete, upload, or create/rename/delete files (`assertTenantActive`), but a paused owner can still reach checkout (`/api/payments/*` are not behind the read-only gate). See `packages/payments/README.md` "Subscription state transitions".

**Before enabling `enforce`:** run `npm run subscriptions:find-unpaid-active -w web_template` (read only) against production and review the list (or watch the `REPORT` logs for a few days).

#### 6. Unfinished Payments (`check-unfinished-payments`)

**Runs:** Every 15 minutes, on by default. `ENABLE_UNFINISHED_PAYMENTS_CHECK=false` switches it off, `SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON` changes the schedule. Registered in `apps/base-app/src/config/scheduledJobs.ts`, on the subscription queue.
**Finds:** in every workspace, PayPal captures that were started and never answered (`invoices.captureClaim`, older than 3 minutes) and payments recorded as `pending`, all of them, not only the newest of an invoice.
**Action:** asks PayPal, with the workspace's own account, what became of the order and records the answer the way a capture or a PayPal message does, so the same money is recorded once. A capture that never happened frees its invoice. It only looks up and records: it never captures, charges, refunds or cancels.

**Why:** PayPal's message can get lost, and a workspace with its own PayPal app gets none. Before, such money was recorded only when someone tried to pay the invoice again.

**Light:** two indexed reads when nothing is unfinished, and no call to PayPal. At most 20 captures and 20 payments per run, and no new look-up after 20 seconds. A payment that stays open is looked at again after 15 minutes, then 30, 60 and so on, at most once a day. After an error the account rests until the next run; after three errors the run stops.

**Several app instances:** each payment is reserved in the database before PayPal is asked, so two runs at once ask about it once.

**When it does not run:** it needs the queue workers (`ENABLE_QUEUE_WORKERS=true` and Redis) or, with `QUEUE_DRIVER=inline`, calls of `/api/cron/tick`; with the daily Vercel backstop alone it runs once a day. Without it nothing is charged twice: an unfinished payment is then recorded by PayPal's message or by the next attempt to pay the invoice. When Redis comes back the job goes on from what the database holds.

### Global Scheduled Jobs

**Config-driven recurring tasks** that run system-wide on cron schedules, independent of item lifecycle events.

#### Overview

Global scheduled jobs allow you to run recurring tasks (daily email digests, cleanup jobs, reports) by simply adding them to a configuration file. Unlike item lifecycle hooks (`beforeNew`, `afterUpdate`), these jobs run on **time-based schedules** rather than being triggered by user actions.

**Key Benefits:**

-   ✅ **Config-driven** - Add jobs without writing worker code
-   ✅ **Agnostic** - Queue infrastructure, business logic in domain packages
-   ✅ **Flexible scheduling** - Any cron pattern (hourly, daily, weekly, custom)
-   ✅ **Environment overrides** - Change schedules/toggle jobs via env vars (optional)
-   ✅ **Auto-registration** - Jobs register automatically on app startup

#### Quick Example

**1. Add job to config** (`apps/base-app/src/config/scheduledJobs.ts`):

```typescript
export const scheduledJobs: ScheduledJob[] = [
    {
        name: "daily-cleanup",
        description: "Clean up expired sessions",
        jobType: "cleanup-expired",
        schedule: "0 2 * * *", // Daily at 2 AM
        enabled: true,
    },
];
```

**2. That's it!** Job registers automatically on app startup and runs at 2 AM daily.

#### How to Add New Scheduled Jobs

**Step 1: Define job in config** (`apps/base-app/src/config/scheduledJobs.ts`)

```typescript
export const scheduledJobs: ScheduledJob[] = [
    // Existing: Daily summary email (see "Built-in Jobs")
    {
        name: "daily-notification-digest",
        description: "Send a daily summary email to people with unread notifications",
        jobType: "notification-digest",
        schedule: "*/15 9-11 * * *",
        enabled: true,
    },

    // NEW: Hourly cleanup
    {
        name: "hourly-cleanup",
        description: "Clean up expired sessions and temporary data",
        jobType: "cleanup-expired",
        schedule: "0 * * * *", // Every hour
        enabled: true,
    },

    // NEW: Weekly report (custom schedule)
    {
        name: "weekly-report",
        description: "Generate and email weekly metrics report",
        jobType: "generate-metrics",
        schedule: "0 8 * * 1", // Every Monday at 8 AM
        enabled: true,
        data: {
            recipients: ["admin@example.com"],
        },
    },

    // NEW: Every 5 minutes (high frequency)
    {
        name: "frequent-sync",
        description: "Sync external API data",
        jobType: "external-sync",
        schedule: "*/5 * * * *", // Every 5 minutes
        enabled: false, // Disabled by default (enable via env var)
        enabledEnvVar: "ENABLE_FREQUENT_SYNC",
    },
];
```

**Step 2: Implement job processor** (if jobType doesn't exist yet)

Add your job type to the processor in `packages/mailer/src/workers/scheduledJobWorker.ts`:

```typescript
switch (jobData.jobType) {
    case "notification-digest":
        result = await sendDailyNotificationDigest(config.notificationDigest, jobData.data);
        break;

    case "cleanup-expired":
        result = await cleanupExpiredSessions(deps, jobData.data);
        break;

    case "generate-metrics":
        result = await generateWeeklyReport(deps, jobData.data);
        break;

    // ... add your new job type here
}
```

**Step 3: Create business logic function**

Add helper in appropriate package (e.g., `packages/mailer/src/helpers/scheduledJobs.ts`):

```typescript
export async function cleanupExpiredSessions(
    deps: ScheduledJobDependencies,
    jobData?: Record<string, any>
): Promise<{ success: boolean; deletedCount: number }> {
    const { getDataFromDb, models } = deps;

    // Find expired sessions
    const expiredSessions = await getDataFromDb({
        category: "sessions",
        models,
        data: {
            expiresAt: { $lt: new Date() },
        },
    });

    // Delete them
    for (const session of expiredSessions) {
        await deleteItemFromDb({
            category: "sessions",
            id: session._id.toString(),
            models,
        });
    }

    return {
        success: true,
        deletedCount: expiredSessions.length,
    };
}
```

#### Common Cron Patterns

```typescript
import { CRON_PATTERNS } from "@moix197/queue/server";

// Pre-defined patterns:
CRON_PATTERNS.EVERY_15_MINUTES; // */15 * * * *
CRON_PATTERNS.HOURLY; // 0 * * * *
CRON_PATTERNS.DAILY; // 0 0 * * *
CRON_PATTERNS.WEEKLY; // 0 0 * * 0

// Custom patterns:
("*/5 * * * *"); // Every 5 minutes
("0 9 * * *"); // Daily at 9 AM
("0 8 * * 1"); // Every Monday at 8 AM
("0 0 1 * *"); // First day of month at midnight
("0 */6 * * *"); // Every 6 hours
```

**Cron syntax:** `minute hour day-of-month month day-of-week`, evaluated in **UTC** by both queue drivers (whatever the server time zone).

> **Upgrade note (UTC schedules):** cron expressions are now evaluated in UTC by both queue drivers (BullMQ job schedulers with `tz: "UTC"`, and the inline driver behind `/api/cron/tick`). The process `TZ` is ignored. Earlier releases used the server's local time zone, so on a Docker host with a non-UTC `TZ` every time-of-day schedule moves. To keep a local-time schedule, shift the cron to UTC through its schedule env var. The schedule env vars that exist today are:
> - `DISCARD_CLEANUP_CRON` (`ai-email-cleanup`, default `0 3 * * *`; e.g. 03:00 at UTC-3 → `0 6 * * *`)
> - `QUEUE_SUBSCRIPTION_CRON` (every subscription recurring job, default `*/15 * * * *`)
> - `SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON` (`daily-notification-digest`, default `*/15 9-11 * * *`)
> - `SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON` (`check-unfinished-payments`, default `*/15 * * * *`)
>
> Other jobs (`gmail-watch-renewal`, `ai-stalled-recovery`) have no schedule env var. They run hourly or more often, so the time zone doesn't matter. A config job that sets `scheduleEnvVar` gets its own variable (see below).

#### Environment Variable Overrides (Optional)

You can **optionally** allow runtime overrides for schedules and enabled status:

```typescript
{
    name: "daily-report",
    schedule: "0 9 * * *",  // Default: 9 AM UTC
    enabled: true,           // Default: enabled

    // Optional: Allow overrides via env vars
    scheduleEnvVar: "SCHEDULED_JOBS_REPORT_CRON",
    enabledEnvVar: "ENABLE_DAILY_REPORT",
}
```

**In .env:**

```env
# Override schedule (run at 8 AM UTC instead of 9 AM UTC)
SCHEDULED_JOBS_REPORT_CRON=0 8 * * *

# Disable job in this environment
ENABLE_DAILY_REPORT=false
```

**When NOT to use env vars:**

-   ✅ **Config-only is fine** for most jobs (simpler, clearer)
-   ⚠️ Only add env vars if you need **per-environment flexibility**
-   ⚠️ Don't create env vars for every job (config file is the source of truth)

#### Multiple Jobs, Different Schedules

**You can run unlimited jobs with different schedules** - just add them to the config array:

```typescript
export const scheduledJobs: ScheduledJob[] = [
    {
        name: "morning-report",
        schedule: "0 9 * * *", // 9 AM daily
        jobType: "send-report",
        enabled: true,
    },
    {
        name: "hourly-sync",
        schedule: "0 * * * *", // Every hour
        jobType: "data-sync",
        enabled: true,
    },
    {
        name: "nightly-backup",
        schedule: "0 2 * * *", // 2 AM daily
        jobType: "backup-database",
        enabled: true,
    },
    {
        name: "weekly-report",
        schedule: "0 8 * * 1", // Monday 8 AM
        jobType: "generate-report",
        enabled: true,
    },
];
```

Each job runs independently on its own schedule. No environment variables needed unless you want runtime overrides.

#### Built-in Jobs

**Daily summary email** (`daily-notification-digest`)

One email a day to each person who has unread notifications.

-   **Switch:** on by default. `ENABLE_NOTIFICATION_DIGEST=false` turns it off for the deployment (only unset or exactly `true` is on; blank counts as off). Restart to apply; a job that was already queued then sends nothing. The deploy workflows write this setting on every deploy: there, set the GitHub repository variable `ENABLE_NOTIFICATION_DIGEST` to `false`.
-   **Schedule:** `*/15 9-11 * * *` UTC, changed with `SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON`. The first run of the day sends; the later ones retry failed sends or finish a run that was cut short, and otherwise do nothing. With a single daily run (`0 9 * * *`) a refused summary waits for the next day, and so does a mail server outage on the serverless driver.
-   **At most one per person and UTC day**, also when the job is triggered twice, retried or run by several instances: each summary is claimed in the database before it is sent (`notificationdigestrecipients`, `notificationdigestruns`). A summary the mail server refused is tried again up to five times that day, at least ten minutes apart. Nobody is claimed while the mail server can't be reached, trusted or logged in to (SMTP; SES has no such check), and a run stops when a whole group of sends breaks off. A send that broke off halfway may have arrived, so it is not repeated; its notifications come in the next summary. A run stops at midnight UTC, and the next day's run leaves alone what is still being sent.
-   **Who:** system role `owner` or `user` (not banned), with an active membership, in a workspace that exists and whose industry the deployment serves, and a role with at least one right (each of those may read its own notifications). This is checked again right before each group of ten is sent, and at every retry. Nobody gets an empty one.
-   **What:** only that person's unread notifications, from those workspaces, since their last summary. The very first run of the deployment looks back 24 hours, and no summary ever looks back more than 7 days. Someone who gets their first summary later starts at that same point, so theirs can cover up to 7 days. Title and message are always shown: a `fieldPermissions` read limit does not cover this email. Notifications of the last minute wait for the next summary. The ten newest are listed, the rest counted.
-   **Look:** the brand name and `emailColor` of the product folder, in the language the person chose in their preferences, else the workspace's, else English. Texts: `uiStrings.dailySummary`, so a product language can translate them. Links use the public address (`NEXT_PUBLIC_APP_URL`, `BASE_URL` or `NEXTAUTH_URL`); without one, or without email set up, nothing is sent and the log says why.
-   **Turning it off per person** (`users.dailySummaryEmail`, unset = on; one choice for all their workspaces, read again right before each send):
    -   the switch in their own settings, `/dashboard/<workspace>/settings/preferences` (user menu). `/dashboard/settings` leads there from anywhere, after signing in;
    -   the unsubscribe link in the email, without signing in. It opens a page with one confirm button: opening it changes nothing, since mail scanners open links. Mail programs can offer their own button (`List-Unsubscribe` and `List-Unsubscribe-Post` headers, RFC 8058), which sends a POST to `/api/unsubscribe/daily-summary`. They need an `https` address and a DKIM signature that covers both headers, so check that your mail service signs them.
    -   The link works for 90 days, any number of times, and can only turn this email off for that one person. Its token is encrypted with a key derived from `APP_SECRET` (or the session secret), so changing that secret ends the links already sent. The app does not log it, but it is part of the address, so access logs of a proxy or host contain it.
-   **Threshold:** `data.minNotifications` in `scheduledJobs.ts` (1).
-   **Load:** people are read 100 at a time and at most 10 emails go out per second and run.

#### Configuration Reference

```typescript
export interface ScheduledJob {
    // Required fields
    name: string; // Unique identifier (e.g., "daily-digest")
    description: string; // Human-readable description
    jobType: string; // Processor type (e.g., "notification-digest")
    schedule: string; // Cron pattern (e.g., "0 9 * * *")
    enabled: boolean; // Enable/disable this job

    // Optional fields
    data?: Record<string, any>; // Pass data to job processor
    scheduleEnvVar?: string; // Env var to override schedule
    enabledEnvVar?: string; // Env var to override enabled state
}
```

#### Testing Scheduled Jobs

**1. Trigger job manually** (for testing):

```typescript
// In your test file or API endpoint
import { QueueManager } from "@moix197/queue/server";
import { SCHEDULED_QUEUE } from "@moix197/mailer/server";

await QueueManager.addJob(SCHEDULED_QUEUE, "daily-notification-digest", {
    jobType: "notification-digest",
    jobName: "daily-notification-digest",
    tenantId: systemTenantId,
    data: { minNotifications: 1 },
});
```

The summary goes out once per person and UTC day, so a second trigger on the same day sends nothing new.

**2. Set short schedule** for testing: `SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON=* * * * *`

**3. Check logs:**

```
[ScheduledJobWorker] Processing job: 1 { jobType: "notification-digest", jobName: "daily-notification-digest" }
[NotificationDigest] Run ended { period: "2026-12-24", sent: 1, failed: 0, finished: true }
```

#### Architecture

**Config file** (`scheduledJobs.ts`):

-   Declares what jobs to run and when
-   Source of truth for schedules
-   Optional env var overrides

**Worker** (`scheduledJobWorker.ts`):

-   Registered automatically on app startup
-   Routes job to correct processor function
-   Generic infrastructure

**Helpers** (`scheduledJobs.ts` in domain packages):

-   Contains business logic (what to do)
-   Uses database helpers, models
-   Returns results

**Setup** (`setupWorkers.ts`):

-   Reads config file
-   Registers workers
-   Schedules recurring jobs

#### Differences from Item Lifecycle Hooks

| Feature             | **Lifecycle Hooks**              | **Scheduled Jobs**                  |
| ------------------- | -------------------------------- | ----------------------------------- |
| **Trigger**         | User action (create/update item) | Time-based (cron schedule)          |
| **Scope**           | Per-item                         | System-wide                         |
| **Config Location** | Category config (tasks.ts, etc.) | scheduledJobs.ts                    |
| **Examples**        | Send email when task assigned    | Daily digest, hourly cleanup        |
| **Data Context**    | Item data (task, project, etc.)  | System-wide queries                 |
| **Hook Types**      | beforeNew, afterUpdate, afterNew | N/A (time-based)                    |
| **When to Use**     | Respond to user actions          | Recurring maintenance/notifications |

#### Common Use Cases

**Email digests:**

```typescript
{
    name: "weekly-digest",
    schedule: "0 9 * * 1",  // Monday 9 AM
    jobType: "weekly-digest",
    enabled: true,
}
```

**Cleanup tasks:**

```typescript
{
    name: "cleanup-expired",
    schedule: "0 2 * * *",  // Daily 2 AM
    jobType: "cleanup-expired",
    enabled: true,
}
```

**Report generation:**

```typescript
{
    name: "monthly-report",
    schedule: "0 8 1 * *",  // 1st of month, 8 AM
    jobType: "generate-report",
    enabled: true,
}
```

**Data synchronization:**

```typescript
{
    name: "sync-external",
    schedule: "*/30 * * * *",  // Every 30 minutes
    jobType: "external-sync",
    enabled: true,
}
```

### Email Queue Integration

All emails are sent asynchronously with automatic sync fallback if Redis is unavailable.

#### How It Works

```typescript
// Your config (unchanged)
afterUpdate: [
    {
        type: "sendEmail",
        recipients: { type: "specificUsers", fields: ["createdBy"] },
        email: {
            subject: "Task completed: {title}",
            body: "<h1>Your task is done!</h1>",
        },
    },
];

// Execution flow:
// 1. Hook triggered → handleEmailHook()
// 2. Resolves recipients
// 3. Calls queueEmail() for each recipient
// 4. Redis available? → Add to queue (async, non-blocking)
// 5. Redis unavailable? → Send sync (fallback, still works!)
```

#### Benefits

✅ **Non-blocking** - No request timeouts from slow email delivery
✅ **Automatic retries** - 3 attempts with exponential backoff
✅ **Reliable** - Sync fallback if Redis down
✅ **Zero config changes** - Works with existing email hooks

#### Supported Templates

-   **Custom HTML**: Full HTML emails with string interpolation
-   **Workspace Invite**: Pre-built template for team invitations
-   **Verification**: Magic link / verification emails

### Configurable Email Sending Strategies

Reusable email utility with smart strategy selection for optimal performance.

#### Overview

The `sendEmails()` utility provides a flexible, reusable way to send emails with configurable strategies. It automatically chooses the best sending method based on recipient count, or allows explicit control for specific use cases.

**Key Benefits:**

-   ✅ **Smart Auto-Selection** - Automatically picks optimal strategy based on recipient count
-   ✅ **Reusable Anywhere** - Use in lifecycle hooks, API routes, background jobs, or any backend code
-   ✅ **Three Strategies** - Sequential (1-by-1), Batch (parallel), Queue (async)
-   ✅ **Type-Safe** - Full TypeScript support with interfaces
-   ✅ **Flexible Input** - Accepts email addresses OR userTenant IDs (auto-resolves)

#### Auto-Strategy (Default)

The utility automatically selects the best strategy based on recipient count:

```typescript
// Auto-selection logic:
if (recipients.length <= 3) {
    → sequential (wait for completion, fast enough for small batches)
} else {
    → queue (fire-and-forget async, don't block API for large batches)
}
```

**Why these defaults:**

-   **≤3 recipients**: Sequential sending is fast enough (~1 second) and provides immediate feedback
-   **>3 recipients**: Queue async to avoid blocking API responses, workers handle sending in background

#### Explicit Strategies

Override auto-selection when you need specific behavior:

**Sequential** - Wait for each email one-by-one:

```typescript
strategy: "sequential";
```

-   **Use when**: 1-3 recipients or need confirmation emails were sent
-   **Performance**: ~300-500ms per email
-   **API blocking**: Yes (waits for all to complete)

**Batch** - Send 50 emails concurrently, wait for completion:

```typescript
strategy: "batch";
```

-   **Use when**: Many recipients AND need confirmation before responding
-   **Performance**: 50 concurrent emails per batch
-   **API blocking**: Yes (waits for all batches to complete)
-   **Example**: ~10 minutes → ~1 minute for 1000 emails (10x faster)

**Queue** - Fire-and-forget async via BullMQ:

```typescript
strategy: "queue";
```

-   **Use when**: Large batches where immediate feedback not needed
-   **Performance**: Immediate return (~10ms to queue)
-   **API blocking**: No (background workers send)
-   **Example**: Queue 1000 emails instantly, workers process in background

#### Usage in Lifecycle Hooks

**Auto-strategy** (recommended for most cases):

```typescript
// In config (e.g., repair_tasks.ts)
afterNew: [
    {
        type: "sendEmail",
        // strategy: "auto" is default (≤3 sequential, >3 queue)
        recipients: {
            type: "roles",
            roles: ["technician"],
        },
        email: {
            subject: "New task: {title}",
            body: `
                <div style="font-family: sans-serif;">
                    <h2>New Task Available</h2>
                    <p>Check out this task: <strong>{title}</strong></p>
                </div>
            `,
        },
    },
];

// Result: 10 technicians → auto-selects "queue" strategy
// Console: [sendEmails] Auto-selected strategy: queue (10 recipients)
```

**Explicit batch** (wait for confirmation):

```typescript
afterUpdate: [
    {
        type: "sendEmail",
        sendingStrategy: "batch", // Force parallel batch
        recipients: {
            type: "roles",
            roles: ["admin"],
        },
        email: {
            subject: "Urgent: {title}",
            body: "...",
        },
    },
];

// Result: Sends to all admins in parallel, waits for completion
```

#### Usage in API Routes

Import and use directly in any backend code:

```typescript
import { sendEmails } from "@moix197/mailer";

// Auto-strategy (simple usage)
const result = await sendEmails({
    recipients: ["user1@example.com", "user2@example.com"],
    subject: "Welcome to our platform",
    body: "<h1>Welcome!</h1><p>We're glad you're here.</p>",
});

console.log(`Sent: ${result.sent}, Failed: ${result.failed}`);
```

**With userTenant IDs** (auto-resolves to emails):

```typescript
// Using userTenant IDs instead of emails
const result = await sendEmails({
    recipients: [userTenant1._id, userTenant2._id], // IDs, not emails
    subject: "Task assigned: {title}",
    body: "You've been assigned to a new task",
    models: basicModels, // Required for ID → email resolution
    itemData: { title: "Design Homepage" }, // For string interpolation
});
```

**Explicit queue strategy**:

```typescript
// Force async queue for large batch
const userEmails = users.map((u) => u.email); // 1000+ emails

const result = await sendEmails({
    recipients: userEmails,
    subject: "Monthly Newsletter",
    body: newsletterHtml,
    strategy: "queue", // Force async (immediate return)
});

// Returns immediately, workers process in background
console.log(`Queued: ${result.queued}, Failed: ${result.failed}`);
```

#### Configuration Options

```typescript
interface SendEmailsOptions {
    // Recipients (email addresses OR userTenant IDs)
    recipients: string[];

    // Email content
    subject: string; // Supports {field} interpolation
    body?: string; // HTML with {field} interpolation
    template?: "custom" | "workspaceInvite" | "verification";
    templateData?: Record<string, any>;

    // Strategy selection
    strategy?: "auto" | "sequential" | "batch" | "queue"; // Default: "auto"

    // Optional: For string interpolation
    itemData?: Record<string, any>;

    // Optional: For ID → email resolution
    models?: any;

    // Optional: Batch size (default: 50)
    batchSize?: number;
}

interface SendEmailsResult {
    sent: number; // Emails successfully sent/queued
    failed: number; // Emails that failed
    queued?: number; // Only for "queue" strategy
    errors: Array<{ recipient: string; error: string }>;
    strategyUsed: "auto" | "sequential" | "batch" | "queue";
}
```

#### Performance Comparison

| Scenario                   | Sequential                | Batch                            | Queue                         |
| -------------------------- | ------------------------- | -------------------------------- | ----------------------------- |
| **2 recipients**           | ~1 second (auto-selected) | ~1 second (overkill)             | ~10ms (unnecessary async)     |
| **10 recipients**          | ~5 seconds (blocks API)   | ~1 second (waits for completion) | ~10ms (auto-selected)         |
| **100 recipients**         | ~50 seconds (too slow)    | ~5 seconds (2 batches of 50)     | ~10ms (recommended)           |
| **1000 recipients**        | ~10 minutes (unusable)    | ~1 minute (wait for completion)  | ~10ms (background processing) |
| **API blocking**           | ✅ Yes                    | ✅ Yes                           | ❌ No (immediate return)      |
| **Immediate confirmation** | ✅ Yes                    | ✅ Yes                           | ❌ No (async)                 |

**Recommendations:**

-   **1-3 recipients**: Use auto (selects sequential)
-   **4-50 recipients + need confirmation**: Use batch
-   **4+ recipients + no confirmation needed**: Use auto (selects queue)
-   **100+ recipients**: Always use queue

#### Real-World Examples

**Example 1: Task Assignment** (auto-strategy)

```typescript
// When task assigned to 2 users
afterUpdate: [
    {
        type: "sendEmail",
        // Auto selects "sequential" (2 recipients)
        recipients: { type: "specificUsers", fields: ["assignedTo"] },
        email: {
            subject: "Task assigned: {title}",
            body: "You've been assigned to {title}",
        },
    },
];
```

**Example 2: Broadcast to Technicians** (auto-selects queue)

```typescript
// When new task created, notify all technicians
afterNew: [
    {
        type: "sendEmail",
        // Auto selects "queue" (10+ recipients)
        recipients: { type: "roles", roles: ["technician"] },
        email: {
            subject: "New task available: {title}",
            body: "Check out this new task",
        },
    },
];
```

**Example 3: Urgent Alert to Admins** (explicit batch)

```typescript
// Critical system alert - wait for confirmation
{
    type: "sendEmail",
    sendingStrategy: "batch",  // Force parallel + wait
    recipients: { type: "roles", roles: ["admin", "owner"] },
    email: {
        subject: "URGENT: System Alert",
        body: "Immediate action required",
    },
}
```

**Example 4: Newsletter** (explicit queue)

```typescript
// API route for newsletter
import { sendEmails } from "@moix197/mailer";

async function sendNewsletter(req: Request) {
    const subscribers = await getSubscribers(); // 5000+ users

    const result = await sendEmails({
        recipients: subscribers.map((s) => s.email),
        subject: "Monthly Newsletter - November 2024",
        body: newsletterHtml,
        strategy: "queue", // Force async
    });

    // Returns immediately
    return Response.json({
        message: `Newsletter queued for ${result.queued} recipients`,
    });
}
```

#### Architecture

**Location:** `packages/mailer/src/sendEmails.ts`

**Dependencies:**

-   `processInBatchesWithProgress` - From `@moix197/helpers` (batch processing)
-   `queueEmail` - From queue adapter (async queuing)
-   `getUserEmail` - From recipient helpers (ID resolution)

**How It Works:**

1. **Validates inputs** - Checks recipients array
2. **Selects strategy** - Auto-detection or explicit override
3. **Resolves emails** - Converts userTenant IDs to emails if needed
4. **Prepares email data** - Interpolates subject/body with item data
5. **Sends based on strategy**:
    - Sequential: Loop with await
    - Batch: `processInBatchesWithProgress` with 50 concurrent
    - Queue: `queueEmail` for each recipient
6. **Returns result** - Success/failure counts and errors

#### Migration from Old Pattern

**Before** (old hook implementation):

```typescript
// In hooks.ts (old way)
for (const recipientId of recipientIds) {
    const email = await getUserEmail(recipientId, models);
    await sendEmailFromHook(email, emailConfig, itemData);
}
// Result: Sequential, no strategy control
```

**After** (new reusable utility):

```typescript
// In hooks.ts (new way)
const result = await sendEmails({
    recipients: recipientIds,
    subject: email.subject,
    body: email.body,
    strategy: sendingStrategy || "auto",
    itemData,
    models,
});
// Result: Configurable strategies, reusable anywhere
```

### Parallel Batch Processing

Process thousands of operations efficiently with concurrent batching (10x performance boost).

#### Overview

Instead of processing items one-by-one (slow) or all at once (overwhelming), batch processing handles items in controlled parallel batches.

**Performance Comparison:**

```
Sequential:  1000 emails one-by-one     → ~10 minutes
All at once: 1000 concurrent emails     → May crash/rate limit
Batched (50): 20 batches of 50 emails   → ~1 minute ✅ 10x faster!
```

#### Usage

**Basic Usage:**

```typescript
import { processInBatches } from "@moix197/helpers";

const users = [...1000 users...];

const results = await processInBatches(
    users,
    async (user) => sendEmail(user.email, "Daily Digest"),
    50 // Process 50 emails concurrently
);
```

**With Progress Tracking:**

```typescript
import { processInBatchesWithProgress } from "@moix197/helpers";

const { results, summary } = await processInBatchesWithProgress(
    users,
    async (user) => sendEmail(user.email),
    {
        batchSize: 50,
        onProgress: (current, total) => {
            console.log(
                `Progress: ${current}/${total} (${Math.round(
                    (current / total) * 100
                )}%)`
            );
        },
        onBatchComplete: (batchNum, totalBatches) => {
            console.log(`Completed batch ${batchNum}/${totalBatches}`);
        },
    }
);

console.log(summary);
// { total: 1000, successful: 987, failed: 13, duration: 45000 }
```

#### Built-in Use Cases

**Custom Scheduled Jobs:**

```typescript
// In packages/mailer/src/helpers/scheduledJobs.ts
export async function myCustomDigest(deps, jobData) {
    const users = await getDataFromDb({ category: "users", ... });

    const { summary } = await processInBatchesWithProgress(
        users,
        async (user) => {
            // Your processing logic
            await sendEmail(user.email, generateDigest(user));
        },
        { batchSize: 50 }
    );

    return {
        success: true,
        emailsSent: summary.successful,
        duration: summary.duration,
    };
}
```

#### Helper Functions

**processInBatches(items, processor, batchSize)**

-   Simple parallel batch processing
-   Returns array of results

**processInBatchesWithProgress(items, processor, options)**

-   Includes progress tracking
-   Returns `{ results, summary }` with stats

**chunkArray(array, chunkSize)**

-   Utility to split arrays into chunks
-   Useful for manual batch control

### Graceful Shutdown

Prevents job loss during deployments, restarts, and shutdowns.

#### How It Works

Automatically listens for termination signals (SIGTERM, SIGINT) and:

1. Stops accepting new jobs
2. Waits for active jobs to complete (max 30 seconds)
3. Closes workers and Redis connections cleanly
4. Exits gracefully

**Auto-enabled:** Runs automatically on app startup via `setupAllModules()`.

#### Console Output

```bash
# When you press Ctrl+C or during deployment:
[Shutdown] SIGTERM received, initiating graceful shutdown...
[Shutdown] Shutting down queue system...
[Queue] All workers closed
[Queue] All queues closed
[Shutdown] Queue system shut down successfully
[Shutdown] Graceful shutdown completed
```

#### Implementation

Located in `apps/base-app/src/config/setupWorkers.ts`:

```typescript
export function setupGracefulShutdown(): void {
    const handleShutdown = async (signal: string) => {
        console.log(
            `[Shutdown] ${signal} received, initiating graceful shutdown...`
        );

        // Shutdown queue system (closes workers and Redis)
        if (QueueManager.isInitialized()) {
            await QueueManager.shutdown();
        }

        process.exit(0);
    };

    process.on("SIGTERM", () => handleShutdown("SIGTERM"));
    process.on("SIGINT", () => handleShutdown("SIGINT"));
}
```

#### Why This Matters

**Without graceful shutdown:**

-   Jobs interrupted mid-execution
-   Database in inconsistent state
-   Emails partially sent
-   Subscriptions not updated

**With graceful shutdown:**

-   ✅ Active jobs complete before exit
-   ✅ No data loss
-   ✅ Clean Redis disconnect
-   ✅ Safe deployments

### Health Check Endpoint

Monitor queue and worker health for production alerting.

#### Endpoint

```bash
GET /api/health/queue
Authorization: Bearer ${HEALTH_SECRET}
```

`/api/health/queue` and `/api/health/detailed` require `HEALTH_SECRET` (constant-time compare; `401` when missing, wrong, or `HEALTH_SECRET` is unset and not derivable from `APP_SECRET`). Error responses don't include raw error text. `/api/health` stays public (liveness only, no dependency details).

#### Response (Healthy)

```json
{
    "healthy": true,
    "workers": [
        {
            "name": "subscriptions",
            "running": true,
            "processing": 2,
            "concurrency": 5
        },
        {
            "name": "emails",
            "running": true,
            "processing": 5,
            "concurrency": 10
        },
        {
            "name": "scheduled",
            "running": true,
            "processing": 1,
            "concurrency": 5
        }
    ],
    "metrics": {
        "subscriptions": {
            "waiting": 0,
            "active": 2,
            "completed": 145,
            "failed": 0
        },
        "emails": { "waiting": 3, "active": 5, "completed": 1024, "failed": 2 },
        "scheduled": { "waiting": 0, "active": 1, "completed": 5, "failed": 0 }
    },
    "timestamp": "2025-11-18T10:30:00.000Z"
}
```

HTTP Status: **200 OK**

#### Response (Unhealthy)

```json
{
  "healthy": false,
  "error": "Workers not running: emails",
  "workers": [
    { "name": "subscriptions", "running": true, "processing": 0, "concurrency": 5 },
    { "name": "emails", "running": false, "processing": 0, "concurrency": 10 }
  ],
  "metrics": { ... }
}
```

HTTP Status: **503 Service Unavailable**

#### Health Checks Performed

1. **All workers running** - Checks if workers crashed
2. **Failure rate < 10%** - Detects excessive failures
3. **Queue metrics available** - Verifies Redis connection

#### Usage in Monitoring

**Uptime monitoring** (UptimeRobot, Pingdom, etc.):

```
Monitor: https://your-app.com/api/health/queue
Header: Authorization: Bearer <HEALTH_SECRET>
Check: HTTP 200 response
Alert: If 503 or timeout
```

**Docker health check:**

```dockerfile
HEALTHCHECK --interval=30s --timeout=3s \
  CMD curl -f -H "Authorization: Bearer $HEALTH_SECRET" http://localhost:3000/api/health/queue || exit 1
```

**Kubernetes liveness probe:**

```yaml
livenessProbe:
    httpGet:
        path: /api/health/queue
        port: 3000
        httpHeaders:
            - name: Authorization
              value: Bearer <HEALTH_SECRET>
    initialDelaySeconds: 30
    periodSeconds: 30
```

### Performance Benchmarks

Real-world performance improvements from batch processing.

#### Tasks Digest (5000 users)

**Before (Sequential):**

```
Duration: ~50 minutes
```

**After (Parallel Batches of 50):**

```
Duration: ~5 minutes
Performance: 10x faster ⚡
```

#### Key Takeaways

-   ✅ **10x faster** for bulk email operations
-   ✅ **Graceful failure handling** - some failures don't stop entire batch
-   ✅ **Progress visibility** - know exactly where you are
-   ✅ **Resource efficient** - controlled concurrency prevents overload
-   ✅ **Production ready** - handles thousands of operations reliably

### Architecture & Patterns

#### Clean Separation

**Queue Package** (`@moix197/queue`):

-   Generic infrastructure (Redis, BullMQ, workers)
-   No business logic
-   Exports: `initializeQueues()`, `addJob()`, `QueueManager`

**Domain Packages** (`@moix197/payments`, `@moix197/mailer`):

-   Business logic (what to do with subscriptions, how to send emails)
-   Import queue functions
-   Register workers with callbacks

**App** (`apps/base-app`):

-   Calls `setupWorkers()` on startup
-   Workers initialize automatically
-   No manual intervention required

#### Auto-Initialization

Workers initialize via `setupAllModules()` pattern:

```typescript
// apps/base-app/src/config/setupWorkers.ts
export function setupWorkers() {
    // Skip if disabled (local dev)
    if (process.env.ENABLE_QUEUE_WORKERS !== "true") {
        console.log("[Setup] Queue workers disabled");
        return;
    }

    // Initialize queue + workers
    initializeQueues();
    initializeSubscriptionWorkers({ models, systemTenantId });
    initializeEmailWorkers();
}

// apps/base-app/src/config/setupAllModules.ts
export function setupAllModules() {
    setupFileExplorer();
    setupAuth();
    setupMailer();
    setupWorkers(); // ← Auto-initializes on app startup
}
```

### Local Development vs Production

#### Local Development (No Redis Required)

```env
# .env.local
ENABLE_QUEUE_WORKERS=false  # Disable workers
```

**Behavior:**

-   No Redis connection attempts
-   No worker initialization
-   Emails send synchronously (fallback mode)
-   Subscription lifecycle doesn't run (fine for local dev)

**Console Output:**

```
[Setup] Queue workers disabled (set ENABLE_QUEUE_WORKERS=true to enable)
```

#### Production/Staging (With Redis)

```env
# .env.production
ENABLE_QUEUE_WORKERS=true
REDIS_HOST=your-redis-server
REDIS_URL=redis://:your-password@your-redis-server:6379
SYSTEM_TENANT_ID=your-system-tenant-id   # optional: else resolved from the DB by the system bootstrap
```

**Behavior:**

-   Workers initialize automatically on app startup
-   Emails queued asynchronously
-   Subscription lifecycle runs every 15 minutes
-   Automatic retries on failures

### Testing

#### Verify Workers Running

Check console logs on app startup:

```
[Setup] Initializing BullMQ workers...
[Queue] Queue system initialized
[SubscriptionWorkers] Worker registered
[EmailWorkers] Worker registered successfully
```

#### Test Subscription Workers

1. **Create test subscription** with `cancelAt = 1 minute from now()`
2. **Wait for worker** to run (every 15 minutes, or trigger manually)
3. **Verify status** changed to `"cancelled"`
4. **Check logs** for:
    ```
    [SubscriptionWorker] Processing job: 1, type: cancel-expired
    [cancelExpiredSubscriptions] Found 1 expired subscriptions
    [cancelExpiredSubscriptions] Cancelled subscription: 123...
    ```

#### Test Email Queue

1. **Trigger email hook** (create/update item with `sendEmail` hook)
2. **Check logs**:
    ```
    [EmailWorker] Processing job: 1, type: custom, to: user@example.com
    [EmailWorker] Job 1 completed: { messageId: '...' }
    ```
    OR (if Redis unavailable):
    ```
    [QueueAdapter] Sending email synchronously: custom to user@example.com
    ```

#### Monitor Queue Metrics

Add monitoring endpoint (optional):

```typescript
// GET /api/queue/metrics
import { getQueueMetrics } from "@moix197/queue/server";

const metrics = await getQueueMetrics();
console.log(metrics);
// {
//   subscriptions: { waiting: 0, active: 0, completed: 15, failed: 0 },
//   emails: { waiting: 2, active: 1, completed: 342, failed: 3 }
// }
```

### Troubleshooting

#### Workers Not Running

**Symptom:** No worker initialization logs on startup

**Solutions:**

1. **Check `ENABLE_QUEUE_WORKERS` environment variable:**
    ```bash
    echo $ENABLE_QUEUE_WORKERS  # Should be "true"
    ```
2. **Check the system tenant id resolves:** either `SYSTEM_TENANT_ID` is set, or the startup log shows no `[Bootstrap]` error (bootstrap resolves the id from the database before workers start). A `System tenant id unresolved ... skipping worker initialization` warning means neither happened: fix the bootstrap error; the workers then start on the first request whose bootstrap succeeds (no restart needed).
    ```bash
    echo $SYSTEM_TENANT_ID  # Your tenant ID, or empty when the DB-resolved id is used
    ```
3. **Review console logs** for errors during initialization

#### Redis Connection Errors

**Symptom:** Continuous connection errors in console

```
[Queue] Redis connection error: ECONNREFUSED
[Queue] Redis reconnecting in 950ms (attempt 19)
```

**Solutions:**

1. **Verify Redis is running:**
    ```bash
    redis-cli ping  # Should return "PONG"
    ```
2. **Check Redis host/port in `.env`:**
    ```env
    REDIS_HOST=localhost  # Correct host
    REDIS_PORT=6379       # Correct port
    ```
3. **For local dev, disable workers:**
    ```env
    ENABLE_QUEUE_WORKERS=false
    ```

#### Jobs Not Processing

**Symptom:** Jobs added but never processed

**Solutions:**

1. **Check worker status:**
    ```typescript
    import { getWorkerStatus } from "@moix197/queue/server";
    console.log(getWorkerStatus());
    ```
2. **Verify job name matches worker processor:**
    ```typescript
    // Job names must match processor switch case
    await addJob("emails", "send-custom", data); // ✅ Correct
    await addJob("emails", "sendCustom", data); // ❌ Wrong name
    ```
3. **Check job logs** for errors:
    ```
    [EmailWorker] Job 123 failed: Error message here
    ```

#### Emails Not Sending

**Symptom:** Email hooks don't trigger emails

**Solutions:**

1. **Verify AWS SES credentials** in `.env`:
    ```env
    AWS_SES_ACCESS_KEY_ID=your-key
    AWS_SES_SECRET_ACCESS_KEY=your-secret
    AWS_SES_REGION=us-east-2
    EMAIL_FROM=noreply@yourdomain.com
    ```
2. **Check logs** for queue/sync fallback:
    ```
    [QueueAdapter] Email queued: custom to user@example.com (mode: queue)
    ```
    OR
    ```
    [QueueAdapter] Sending email synchronously: custom to user@example.com
    ```
3. **Test email directly:**
    ```typescript
    import { sendCustomEmail } from "@moix197/mailer";
    await sendCustomEmail({
        to: "test@example.com",
        subject: "Test",
        html: "<p>Test</p>",
    });
    ```

### Performance & Scalability

#### Current Capacity

-   **Subscription workers:** 5 concurrent jobs (configurable via `QUEUE_CONCURRENCY_SUBSCRIPTION`)
-   **Email workers:** 10 concurrent jobs (configurable via `QUEUE_CONCURRENCY_EMAIL`)
-   **Typical load:** 100-1000 subscriptions, 1000+ emails/day
-   **Redis capacity:** 100k+ jobs/second

#### Scaling Strategies

**Vertical Scaling:**

```env
QUEUE_CONCURRENCY_EMAIL=20  # Increase email concurrency
QUEUE_CONCURRENCY_SUBSCRIPTION=10
```

**Horizontal Scaling:**

-   Run multiple app instances (workers auto-distribute via Redis)
-   Add dedicated worker servers (separate from web servers)
-   Use Redis Cluster for high availability

**Monitoring:**

-   Add metrics endpoint for queue health
-   Set up alerts for failed jobs
-   Track job durations and throughput

### Optional Future Enhancements

Queue system is production-ready. Optional features for future consideration (see `bullmq_integration_plan_readme.md`):

-   **Admin UI Dashboard:** Visual queue management (currently have health API endpoint)
-   **Dead Letter Queue:** Separate queue for permanently failed jobs
-   **Job Priorities:** High/normal/low priority queues (currently FIFO)
-   **Job Chains:** Link jobs in sequence (lifecycle hooks better for most cases)
-   **Advanced Rate Limiting:** Per-user/per-tenant throttling (currently have global limits)

## 🌍 Environment Setup

```env
# Database
DB_CONN_STRING=mongodb://localhost:27017/mydb
DB_NAME=myapp

# Google OAuth
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

# Email (Amazon SES)
AWS_SES_ACCESS_KEY_ID=your-aws-access-key-id
AWS_SES_SECRET_ACCESS_KEY=your-aws-secret-access-key
AWS_SES_REGION=us-east-2
EMAIL_FROM=noreply@yourdomain.com

# Security
APP_SECRET=                              # openssl rand -hex 32; the session secret and payment keys are derived from it
SYSTEM_TENANT_ID=your-system-tenant-id   # optional: else resolved from the DB by the system bootstrap

# File Uploads
UPLOADS_ROOT_PATH=/path/to/uploads
UPLOAD_MAX_BYTES=26214400   # Optional: per-file upload cap (default 25 MiB)
```

**File upload / folder security.** `/api/upload` and `/api/fileSystem/createFolder` only write under an
item folder after checking that the category is a config key of the tenant's industry, the item id is an
ObjectId, the item belongs to the caller's tenant (`findTenantItem`) and the caller passes
`checkUpdatePermission`. A client `parentId` must be a folder of the caller's tenant inside that item
folder; `subFolder` / category segments must match `[A-Za-z0-9_-]{1,64}`. `/api/upload` requires a
numeric `Content-Length` (411 otherwise), answers 413 when it exceeds `UPLOAD_MAX_BYTES` + 64 KiB multipart
overhead, verifies the session before reading the body, and enforces the same cap on the stream while
parsing (a lying `Content-Length` cannot bypass it; `apps/base-app/src/lib/boundedRequestBody.ts`). The
payment and Gmail push webhooks read their raw body capped at 1 MiB (413). `/api/fileSystem/renameItem`
applies delete's owner rule (uploader, or a role with global `fileSystem` visibility) plus the same item
update check on the `<tenantId>/<category>/<itemId>` folder the entry lives in; category roots and item
folders cannot be renamed, the new name must pass `isSafeItemName`, may not be ObjectId-shaped and may
not collide with a sibling. `createFolder` likewise refuses ObjectId-shaped names at the `<tenantId>/<category>/<name>` level
(where item folders live). Content types outside an
allowlist (images, PDF, plain text/CSV, Office, zip, mp3/mp4) are stored as `application/octet-stream`.
File-object fields (`validateFileObject`) only accept URLs under `NEXT_PUBLIC_SUPABASE_URL/storage/v1/`
or `NEXT_PUBLIC_IMAGE_BASE_URL` (https-only when neither is set). `/api/pdf/extract-and-update` never
fetches the stored `url`: it loads the tenant's fileSystem record by `fileId` and reads it from storage
by path (`readStoredFile`), capped at `UPLOAD_MAX_BYTES`.

## 📦 Available Packages

| Package               | Purpose        | Key Features                                       |
| --------------------- | -------------- | -------------------------------------------------- |
| `@moix197/auth`       | Authentication | Google OAuth, role management                      |
| `@moix197/dashboard`  | Dashboard UI   | Auto-generated interfaces                          |
| `@moix197/db`         | Database       | CRUD operations, multi-tenant                      |
| `@moix197/validation` | Validation     | Form validation engine                             |
| `@moix197/payments`   | Payments       | Multi-provider support, subscription workers       |
| `@moix197/queue`      | Job Queue      | BullMQ + Redis, background workers                 |
| `@moix197/mailer`     | Email          | Amazon SES integration, async queue, sync fallback |
| `@moix197/base-ui`    | UI Components  | Reusable components                                |
| `@moix197/helpers`    | Utilities      | Shared functions, lifecycle hooks                  |
| `@moix197/observability` | Observability | Structured logger, PII sanitizers, circuit breaker, `trackDuration` |

## 🎨 UI Customization

Built with modern UI libraries:

-   **Styling**: Tailwind CSS 4.0.17
-   **Components**: Flowbite React 0.11.5
-   **Icons**: React Icons 5.5.0
-   **Dark Mode**: Built-in support

## 🔐 Access Control System

### Visibility System

Controls data access at the MongoDB query level for optimal performance. Users can only see items where they are creator, owner, or assignee.

```typescript
// Simple visibility query structure
{
    $or: [
        { createdBy: userTenant._id },
        { mirroredCreatedBy: userTenant._id },
        { owner: userTenant._id },
        { mirroredOwner: userTenant._id },
        { "assignees.subjectId": userTenant._id },
        { "mirroredAssignees.subjectId": userTenant._id },
    ];
}
```

#### Configure Visibility Rules

```typescript
visibility: {
    rules: {
        private: {
            allowCreator: true,
            allowOwner: true,
            allowAssignees: true,
            allowTenantOwner: true,
        },
        production_team: {
            allowedRoles: ["owner", "admin", "technician"],
            allowCreator: true,
            allowOwner: true,
            allowAssignees: true,
        }
    },
    availableOptions: ["private", "production_team"],
    defaultVisibility: "private",
}
```

### Access Mirroring

Automatically grants access to related items when users are assigned to parent items.

#### Direct Strategy

Access is mirrored directly through a parent-child relationship:

```typescript
{
    category: "projects",
    relationField: "projectId",     // task.projectId → projects._id
    strategy: "direct",
    mirrorFields: ["assignees"],
}
```

#### Indirect Strategy

Access is mirrored to sibling items that share a common field value:

```typescript
{
    category: "events",
    relationField: "projectId",     // Use task.projectId as match value
    strategy: "indirect",
    matchField: "projectId",        // Find events where event.projectId = task.projectId
    mirrorFields: ["assignees"],
}
```

#### Complete Configuration Example

```typescript
accessMirroring: {
    enabled: true,
    triggers: ["assignees"], // Fields that trigger mirroring
    targets: [
        {
            category: "projects",
            relationField: "projectId",     // Direct: task.projectId → projects._id
            strategy: "direct",
            mirrorFields: ["assignees"],
        },
        {
            category: "events",
            relationField: "projectId",     // Indirect: task.projectId = event.projectId
            strategy: "indirect",
            matchField: "projectId",        // Field to match on in target collection
            mirrorFields: ["assignees"],
        }
    ],
}
```

#### How Match Values Work

-   **With `relationField`**: Uses `sourceDoc[relationField]` (e.g., `task.projectId`)
-   **Without `relationField`**: Uses `sourceDoc._id` (e.g., `project._id`)

**Real-World Example**: When a technician is assigned to a task:

1. **Direct mirroring**: Gets access to parent project (`task.projectId → projects._id`)
2. **Indirect mirroring**: Gets access to sibling event (`task.projectId = event.projectId`)
3. `mirroredAssignees` field updated on all target items

### ✨ Latest Enhancement: Automatic Cleanup

When assignees are removed from projects or tasks, the system now automatically:

-   **Detects Removal**: Compares old vs new assignees during updates
-   **Cleans Up Access**: Removes mirrored permissions from ALL related items
-   **Manages Counts**: Properly decrements `taskCount` and removes memberships when count reaches zero
-   **Maintains Consistency**: Ensures access control data stays accurate across the system

This enhancement fixes the issue where removed assignees would retain access to related items through mirrored permissions.

### Related Items with Custom Actions

Display and manage related items with configurable actions using `RelatedListInput`:

```typescript
// In your config's update.related array:
{
    name: "memberships",
    showListInput: true,     // Use RelatedListInput component
    allowAddNew: true,       // Show "Add New" button
    label: "Users Access",
    customActions: [
        {
            icon: "FaUserMinus",
            color: "red",
            actionType: "delete",
            confirmModal: {
                active: true,
                titleText: "Remove this user?",
                bodyText: "This will remove user access to this project.",
                confirmText: "Remove",
                closeText: "Cancel",
            },
        },
    ],
}
```

**Features:**

-   ✅ **Configurable Actions**: Update fields or delete items with custom buttons
-   ✅ **Conditional Rendering**: Show/hide actions based on item data using `showWhen`
-   ✅ **Confirmation Modals**: Built-in confirmation dialogs for destructive actions
-   ✅ **Custom Colors**: Style buttons with predefined color schemes
-   ✅ **Add New Items**: Optional "Add New" button with form drawer

**Action Types:**

```typescript
// Update a field
{
    actionType: "updateField",
    field: "status",
    value: "accepted",
}

// Delete an item
{
    actionType: "delete",
}
```

**Conditional Display:**

```typescript
// Show only when status is pending
showWhen: {
    field: "status",
    equals: "pending",
}

// Show for all except pending
showWhen: {
    field: "status",
    notEquals: "pending",
}
```

**Disable Condition (Frontend):**

Disable custom action buttons based on data existence in related categories. Supports both single object and array (OR logic):

```typescript
// Single condition (backward compatible)
disableCondition: {
    type: "existsInCategory",
    category: "interests",
    matchFields: {
        scope: "tasks",
        scopeId: "_id", // Matches currentItem._id
    },
}

// Multiple conditions (OR logic - disables if ANY condition matches)
disableCondition: [
    {
        type: "existsInCategory",
        category: "interests",
        matchFields: { scope: "tasks", scopeId: "_id" },
    },
    {
        type: "existsInCategory",
        category: "memberships",
        matchFields: { scope: "tasks", scopeId: "_id" },
    },
],
disabledState: {
    popoverText: "You've already applied or have access",
    label: "Already Applied",
},
```

**Prevent Duplicate Create (Backend Hook):**

Use the `preventDuplicateCreate` hook type in `beforeNew` to prevent creating duplicate records:

```typescript
beforeNew: [
    // FIRST: Inject user context (must run first)
    {
        type: "addValue",
        userValues: {
            userTenantId: "userTenant._id",
            tenantId: "userTenant.tenantId._id",
        },
    },
    // Prevent duplicate interest for same user+scope+scopeId
    {
        type: "preventDuplicateCreate",
        category: "interests",
        matchFields: {
            userTenantId: "userTenantId", // DB field: value path in resultValues
            scopeId: "scopeId",
            scope: "scope",
        },
        errorMessage: "You already have an interest for this item",
    },
    // Prevent interest if user already has membership
    {
        type: "preventDuplicateCreate",
        category: "memberships",
        matchFields: {
            userId: "userTenantId", // memberships uses "userId" for userTenant ID
            scopeId: "scopeId",
            scope: "scope",
        },
        errorMessage: "You already have access to this item",
    },
],
```

**How `preventDuplicateCreate` works:**

1. Builds a database query from `matchFields` (DB field → value path mapping)
2. Looks up existing records in the specified category
3. Throws error with `errorMessage` if a matching record exists
4. Supports values from `resultValues` (set by prior hooks) or user context (`userTenant.*`)

See `CLAUDE.md` for complete documentation and examples.

## 📡 API Reference

### Core Endpoints

#### GET `/api/getData`

Retrieve data with automatic access control and visibility filtering.

```typescript
// Query Parameters
{
    category: string,           // Data category (e.g., "tasks", "projects")
    activeTenantId: string,    // Tenant context
    data?: string,             // JSON stringified query filters
    filters?: string           // JSON stringified search filters
}

// Response
{
    result: {
        message: "tasks data retrieved successfully",
        value: Array<any>      // Filtered data items
    }
}
```

**Internal module: `apps/base-app/src/app/api/getData/fetchers.ts`**

The route's auth, context, and per-category fetcher logic lives in a shared module so that other endpoints (e.g., the upcoming `/api/getBulkData`) can reuse the exact same code path without drift. Public exports:

- `resolveAuth(req, params)` — runs `requireUserWithRole` with `action: "read"` and `category:read` permission (skipped for `SKIPPED_CATEGORIES`). Returns `{ userToken, userTenant }`.
- `resolveContext(params, userTenant, userToken)` — resolves `cfgForCat`, per-role `readAllowed`, visibility context, filter query + sort, and applies `buildDataScopeFilter`.
- `DATA_FETCHERS` — strategy map of per-category overrides (`roles`, `tenants`, `subscriptions`, `checkoutSessions`, `fileSystem`). Falls through to `fetchDefault`.
- `applyArrayFiltering(data, category, parentItemId, parentCategory, configs)` — opt-in post-fetch nested-array filtering based on the parent config's `forms.update.related[].arrayFilter`.
- `fetchCategoryData({ category, data?, activeTenantId, filters, parentItemId?, parentCategory?, userToken, userTenant })` — orchestrator. Caller must pre-resolve `userToken`/`userTenant` (bulk endpoint resolves once and fans out). Returns `{ value, allowed, message }` with `allowed: false` when `readAllowed` is empty for the category.

#### POST `/api/create`

Create new items with lifecycle hooks and access mirroring.

A write (create, update, delete, their bulk routes and the PDF one) to a category the workspace does not have answers **404** `errors.categoryNotFound`, in the same words whether the name is made up or belongs to another industry (`requireCategoryConfig`, `apps/base-app/src/lib/requireCategoryConfig.ts`). Somebody without the right gets the usual 403 first.

```typescript
// Request Body
{
    category: string,              // Target category
    data: object,                  // Item data
    customActionType?: string,     // Optional: custom action hook
    relatedItemData?: object       // For custom actions
}

// Response
{
    result: {
        message: "tasks created successfully",
        value: object              // Created item
    }
}
```

#### PUT `/api/update`

Update existing items with access control validation.

```typescript
// Request Body
{
    category: string,          // Target category
    data: {
        _id: string,          // Item ID
        ...updates            // Fields to update
    }
}
```

#### POST `/api/bulkUpdate`

Update multiple items at once with a single request.

**Request Body:**

```typescript
{
    category: string,          // Target category
    ids: string[],            // Array of item IDs to update
    data: object              // Fields to update (applied to all items)
}
```

**Response:**

```typescript
{
    message: "Successfully updated N items",
    modifiedCount: number,    // Number of items actually modified
    matchedCount: number      // Number of items matched by IDs
}
```

**Features:**

-   Same authentication and permission checks as `/api/update`
-   All items must belong to the current tenant
-   Validates update fields against category config
-   Broadcasts real-time updates for each modified item
-   Atomic operation: all updates succeed or all fail

**Example Usage:**

```typescript
// Mark all notifications as read
await fetch("/api/bulkUpdate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
        category: "notifications",
        ids: ["id1", "id2", "id3"],
        data: {
            read: true,
            readAt: new Date().toISOString(),
        },
        activeTenant: { _id: tenantId },
    }),
});
```

**Security:**

-   Requires `{category}:update` permission; at most 100 ids per request (`errors.bulkUpdateTooManyIds`)
-   Each id runs the `/api/update` path (`updateItemForCaller()`): tenant-active check, tenant + data-scope item filter, field permissions, `requireMembershipToUpdate`, `beforeUpdate`/`afterUpdate` hooks, access mirroring and broadcasts
-   Sequential and fail-fast: each item commits in its own transaction, so items before a failing id stay updated
-   Categories with `disableBulkUpdate: true` (e.g. `userTenants`) are rejected (`assertBulkUpdateAllowed()`, `@moix197/server-helpers`)

### Authentication Context

All API calls receive authenticated context:

```typescript
// Visibility Context (used in queries)
{
    userId: userTenant._id,        // UserTenant ID (NOT user ID)
    userRole: string,              // Tenant role
    tenantId: string,              // Active tenant
    isTenantOwner: boolean         // Bypass visibility if owner
}

// User Context (from auth)
{
    userToken: {
        id: string,                // Actual user ID
        role: string,              // System role
        email: string
    },
    userTenant: {
        _id: string,               // UserTenant ID (used in queries)
        role: string,              // Tenant-specific role
        tenantId: {
            _id: string,
            industry: string
        }
    }
}
```

### Query Behavior

#### Automatic Filtering

All queries automatically include:

-   Tenant isolation: `{ tenantId: activeTenantId }`
-   Visibility filtering: OR conditions for user access
-   Permission validation: User must have `{category}:read` permission

#### Access Mirroring Triggers

When assignees are updated, the system:

1. Identifies mirroring targets from config
2. Updates `mirroredAssignees` on related items
3. Maintains access relationships automatically

### Error Responses

```typescript
// Authentication errors
{
    error: "User does not have required permission: tasks:read";
}

// Validation errors
{
    error: "Invalid field 'invalidField' for category 'tasks'";
}

// Custom action errors
{
    error: "Custom action type 'invalidHook' not found in 'orders' hooks";
}
```

## 🔔 Notification System

The notification system provides toast-style notifications with optimized performance through a split context pattern.

### Usage

**For most components** (triggering notifications):

```typescript
import { useNotificationActions } from "@moix197/notifications";

function MyComponent() {
    const { showNotification } = useNotificationActions();

    const handleSave = async () => {
        const result = await saveData();
        showNotification(result); // Auto-detects success/error
    };

    return <button onClick={handleSave}>Save</button>;
}
```

**For display components** (rendering notifications):

```typescript
import { useNotificationState } from "@moix197/notifications";

function NotificationDisplay() {
    const notifications = useNotificationState();

    return (
        <div>
            {notifications.map((n) => (
                <NotificationBox key={n.id} notification={n} />
            ))}
        </div>
    );
}
```

### Available Hooks

| Hook                       | Purpose                    | Re-renders              |
| -------------------------- | -------------------------- | ----------------------- |
| `useNotificationActions()` | Trigger notifications      | Never (performance)     |
| `useNotificationState()`   | Display notifications      | Only when list changes  |
| `useNotifications()`       | Legacy - both state/action | On every change (avoid) |

### Performance Benefits

The split context pattern provides **95% reduction in notification-related re-renders**:

-   Components using `useNotificationActions()` never re-render when notifications appear/disappear
-   Only components displaying notification UI re-render
-   Estimated 15-30% overall performance improvement in active dashboards

### Notification Options

```typescript
showNotification({
    err: false, // true for error, false for success
    title: "Operation Complete",
    message: "Your data was saved successfully",
    autoHideDuration: 5000, // ms before auto-hide (default: 5000)
    type: "success", // "success", "error", "warning", "info"
    countdown: 10, // Optional: countdown in seconds
    onCountdownComplete: () => {
        // Optional: callback when countdown reaches 0
    },
});
```

### Countdown Notifications

For actions requiring user attention (e.g., redirect warnings):

```typescript
showNotification({
    title: "Redirecting...",
    message: "You will be redirected in 10 seconds",
    countdown: 10,
    autoHideDuration: 11000,
    onCountdownComplete: () => {
        router.push("/destination");
    },
});
```

## 📅 Date-Based Notification Helper

Generic helper for sending notifications at intervals before a target date. Perfect for trial expiry warnings, project deadline reminders, task due dates, invoice payment reminders, and event notifications.

### Location

`@moix197/helpers` - `dateHelpers.ts`

### Core Function

```typescript
import { checkDateNotification } from "@moix197/helpers";

const { shouldNotify, interval, daysRemaining, isExactMatch } = checkDateNotification(
    targetDate,        // Date to check against
    [7, 3, 1],         // Notification intervals (days before target)
    sentNotifications, // Array of already-sent intervals
    1                  // Buffer days (optional, default 1)
);
```

### Return Type

```typescript
interface DateNotificationResult {
    shouldNotify: boolean;    // Whether notification should be sent
    interval: number | null;  // Matched interval (e.g., 7, 3, 1)
    daysRemaining: number;    // Days until target date
    isExactMatch: boolean;    // True if exact match (not in buffer)
}
```

### How It Works

1. **Calculates days remaining** until target date
2. **Checks each interval** to see if current time matches (within ±buffer)
3. **Validates not sent** - ensures notification hasn't been sent for that interval yet
4. **Returns result** - whether to send, which interval, and days remaining

### Use Case 1: Trial Expiry Warnings

**Current Implementation:** `packages/payments/src/helpers/subscriptionLifecycle.ts`

```typescript
// Trial expiry worker
for (const subscription of trialSubscriptions) {
    const trialEndDate = new Date(subscription.meta?.trial?.endDate);
    const sentWarningDays = subscription.meta?.trial?.warningsSent || [];

    const { shouldNotify, interval, daysRemaining } = checkDateNotification(
        trialEndDate,
        [7, 3, 1],
        sentWarningDays
    );

    if (shouldNotify) {
        await sendWarningEmail(interval, daysRemaining);

        // Track sent warning
        await updateSubscription({
            "meta.trial.warningsSent": [...sentWarningDays, interval]
        });
    }
}
```

**Result:** Users receive emails at 7 days, 3 days, and 1 day before trial expires.

### Use Case 2: Project Deadline Reminders

```typescript
import { checkDateNotification } from "@moix197/helpers";

async function sendProjectDeadlineReminders() {
    const projects = await getDataFromDb({
        category: "projects",
        data: {
            status: { $in: ["active", "in_progress"] },
            dueDate: { $exists: true }
        }
    });

    for (const project of projects) {
        const { shouldNotify, interval } = checkDateNotification(
            new Date(project.dueDate),
            [7, 3, 1],
            project.remindersSent || []
        );

        if (shouldNotify) {
            // Send to assignees
            await sendEmails({
                recipients: project.assignees.map(a => a.email),
                subject: `Project "${project.title}" due in ${interval} days`,
                body: generateReminderEmail(project, interval)
            });

            // Track reminder
            await updateProject({
                remindersSent: [...project.remindersSent, interval]
            });
        }
    }
}
```

### Use Case 3: Invoice Payment Reminders

```typescript
const invoices = await getDataFromDb({
    category: "invoices",
    data: { status: "pending", dueDate: { $exists: true } }
});

for (const invoice of invoices) {
    const { shouldNotify, interval, daysRemaining } = checkDateNotification(
        new Date(invoice.dueDate),
        [14, 7, 3, 1],  // More intervals for invoices
        invoice.paymentReminders || [],
        2  // 2-day buffer for daily jobs
    );

    if (shouldNotify) {
        await sendPaymentReminder(invoice, daysRemaining);
        await trackReminder(invoice, interval);
    }
}
```

### Use Case 4: Task Due Date Notifications

**In config lifecycle hook:**

```typescript
// tasks.ts config
afterUpdate: [
    {
        type: "customAction",
        action: async (data: any, context: any) => {
            const { checkDateNotification } = await import("@moix197/helpers");

            if (!data.dueDate) return;

            const { shouldNotify, interval } = checkDateNotification(
                new Date(data.dueDate),
                [3, 1],  // 3 days and 1 day before
                data.remindersSent || []
            );

            if (shouldNotify && data.assignedTo?.email) {
                await sendTaskReminder(data, interval);
                await trackReminder(data, interval);
            }
        }
    }
]
```

### Configuration

**Environment Variables:**

```env
# Trial expiry warning intervals in days (default: 7,3,1). The only interval variable the code reads.
TRIAL_WARNING_INTERVALS=7,3,1
```

**Database Schema:**

Add tracking fields to relevant models:

```typescript
// Subscription model (already implemented)
meta: {
    trial: {
        warningsSent: [Number]  // e.g., [7, 3]
    }
}

// Project model
remindersSent: {
    type: [Number],
    default: []
}

// Invoice model
paymentReminders: {
    type: [Number],
    default: []
}

// Task model
remindersSent: {
    type: [Number],
    default: []
}
```

### Buffer Days Explained

The buffer accounts for job execution timing:

- **Buffer = 1** (default): For 15-minute jobs
  - 7-day interval triggers when 6-8 days remain
  - 3-day interval triggers when 2-4 days remain
  - 1-day interval triggers when 0-2 days remain

- **Buffer = 2**: For daily jobs
  - 7-day interval triggers when 5-9 days remain
  - More forgiving for less frequent jobs

```typescript
// 15-minute worker (precise timing)
checkDateNotification(date, [7, 3, 1], sent, 1);

// Hourly worker
checkDateNotification(date, [7, 3, 1], sent, 0.5);

// Daily worker (more forgiving)
checkDateNotification(date, [14, 7, 3, 1], sent, 2);
```

### Benefits

1. **DRY Principle** - Write once, use everywhere
2. **Automatic Deduplication** - Tracks sent notifications to prevent spam
3. **Flexible Configuration** - Customizable intervals and buffer
4. **Type-Safe** - Full TypeScript support with clear interfaces
5. **Provider-Agnostic** - Works with any email/notification service
6. **Battle-Tested** - Single implementation for all date-based reminders

### Helper Functions

**calculateDaysBetween:**

```typescript
import { calculateDaysBetween } from "@moix197/helpers";

const days = calculateDaysBetween(
    new Date(),
    new Date('2025-12-31')
);
// Returns integer number of days (rounded up)
```

**Complete Example:**

See `EXAMPLE_DATE_NOTIFICATIONS.md` for complete worker implementations for projects, tasks, and invoices.

## 🔧 Custom Actions API

Execute backend operations from field list UI elements (e.g., create tasks from an event's segments).

### Hook-Based Actions

```typescript
// Config-driven approach with backend execution
customActions: [
    {
        label: "Create Tasks",
        title: "Create tasks for this segment",
        icon: FaTasks,
        hookType: "segmentTaskSync", // References backend hook
    },
];
```

### Security Features

-   ✅ **Authentication**: All requests go through `requireUserWithRole`
-   ✅ **Authorization**: Users need `{targetCategory}:create` permission
-   ✅ **Validation**: Backend validates hook exists and user has access
-   ✅ **Tenant Isolation**: Actions respect tenant boundaries

## ⚙️ Environment Variables

Complete list of environment variables. Which ones are required, conditional or optional is defined by the startup check in [Startup env validation](#startup-env-validation); the block below is a reference, not a minimum. Most entries are optional, and many secrets are derived from `APP_SECRET` when unset.

```env
# Database
DB_CONN_STRING=your_mongodb_connection_string
DB_NAME=your_database_name

# Authentication
APP_SECRET=                                         # One root secret (openssl rand -hex 32; >=32 chars, >=8 distinct); unset internal secrets are derived from it. NEVER change it on a live deployment
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
# NEXTAUTH_SECRET=                                  # Optional with APP_SECRET (derived when unset); if set, a random value (openssl rand -hex 32)
NEXTAUTH_URL=http://localhost:3000

# Email (Amazon SES)
AWS_SES_ACCESS_KEY_ID=your-aws-access-key-id
AWS_SES_SECRET_ACCESS_KEY=your-aws-secret-access-key
AWS_SES_REGION=us-east-2                            # AWS region (e.g., us-east-1, us-east-2, eu-west-1)
EMAIL_FROM=noreply@yourdomain.com                  # Verified sender email in AWS SES

# Queue & Redis (BullMQ)
ENABLE_QUEUE_WORKERS=false                          # Enable workers (false for local, true for staging/production)
REDIS_HOST=localhost                               # Redis server host (default "redis")
REDIS_PORT=6379                                    # Redis server port (default 6379)
# REDIS_URL=rediss://user:password@host:6379/0     # Optional: takes precedence over host/port; rediss:// enables TLS (password, user and db only come from the URL)
QUEUE_CONCURRENCY_SUBSCRIPTION=5                   # Subscription worker concurrency
QUEUE_CONCURRENCY_EMAIL=10                         # Email worker concurrency
QUEUE_CONCURRENCY_SCHEDULED=1                      # Scheduled-job worker concurrency (default 1)
QUEUE_MAX_RETRIES=3                                # Max retry attempts for failed jobs
QUEUE_BACKOFF_DELAY=5000                           # Retry delay in milliseconds
QUEUE_SUBSCRIPTION_CRON=*/15 * * * *              # Subscription worker schedule (every 15 min)

# Security
# PAYMENT_ENCRYPTION_KEY=                           # For merchant account credentials (pair with _SALT, both random; both derived from APP_SECRET when both unset)
# PAYMENT_ENCRYPTION_SALT=

# System
SYSTEM_TENANT_ID=your-system-tenant-id              # Optional: admin tenant ID; else resolved from the DB by the system bootstrap
UPLOADS_ROOT_PATH=path_to_uploads_directory         # File upload directory
UPLOAD_MAX_BYTES=26214400                           # Optional: per-file upload cap (default 25 MiB)
API_JSON_MAX_BYTES=1048576                          # Optional: body cap for middleware routes, any non-multipart content-type (default 1 MiB; create/update/bulkCreate/bulkUpdate allow 8 MiB; Vercel itself caps bodies at 4.5 MB)
MAGIC_LINK_RATE_LIMIT_PER_EMAIL_IP=3                # Optional: magic-link requests per email + client IP per window
MAGIC_LINK_RATE_LIMIT_PER_EMAIL=5                   # Optional: magic-link requests per email (all IPs) per window (default 5)
RATE_LIMIT_TRUSTED_PROXY=1                          # Docker only: reverse proxies APPENDING X-Forwarded-For (unset = no client IP, see below)
RATE_LIMIT_REQUIRE_CLIENT_IP=false                  # Optional: true = refuse to start in production when no client IP can be determined
RATE_LIMIT_NO_IP_SEND_MAGIC_LINK=30                 # Optional: site-wide send-magic-link requests/min when the client IP is unknown
RATE_LIMIT_NO_IP_VERIFY_OTP=30                      # Optional: site-wide verify-otp requests/min when the client IP is unknown
RATE_LIMIT_NO_IP_PWA_BRIDGE_CREATE=60               # Optional: site-wide pwa-bridge/create requests/min when the client IP is unknown
RATE_LIMIT_NO_IP_PWA_BRIDGE_COMPLETE=120            # Optional: site-wide pwa-bridge/complete requests/min when the client IP is unknown
RATE_LIMIT_NO_IP_PWA_BRIDGE_POLL=600                # Optional: site-wide pwa-bridge/poll requests/min when the client IP is unknown
RATE_LIMIT_NO_IP_PWA_BRIDGE_CONTEXT=300             # Optional: site-wide pwa-bridge/context requests/min when the client IP is unknown
RATE_LIMIT_NO_IP_GMAIL_BRIDGE_CLAIM=600             # Optional: site-wide email/connect/gmail/claim requests/min when the client IP is unknown
APP_BIND_ADDRESS=0.0.0.0                            # Docker: host address the app port binds to; 127.0.0.1 when behind a local reverse proxy
MAGIC_LINK_RATE_LIMIT_WINDOW_MS=900000              # Optional: rate limit window (15 min)
MAGIC_LINK_TTL_MINUTES=30                           # Optional: magic-link / OTP lifetime in minutes (default 30)
AUTH_SESSION_MAX_AGE_SECONDS=604800                 # Optional: session lifetime (default 7 days)
AUTH_ROLE_REFRESH_SECONDS=300                       # Optional: refresh interval of the role shown in the client session (UI only; authorization re-reads users per request)

# File storage
STORAGE_ENVIROMENT=supabase                         # "supabase" or unset for local disk (local needs no Supabase keys)
NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key     # Required when STORAGE_ENVIROMENT=supabase: server storage never falls back to the anon key

# AI email assistant (optional; see packages/ai and packages/ai-email READMEs)
AI_LLM_MAX_OUTPUT_TOKENS=1500                       # Optional: max completion tokens per LLM request
AI_LLM_TIMEOUT_MS=30000                             # Optional: LLM HTTP request timeout
AI_LLM_TENANT_DAILY_REQUESTS=300                    # Optional: LLM requests per tenant per 24h (pipeline skips when exhausted)
AI_LLM_MAX_INPUT_CHARS=40000                        # Optional: max prompt size (system + user chars) per LLM request (8000..400000); prompts are trimmed to fit
AI_EMAIL_MAX_BODY_CHARS=8000                        # Optional: max email-body characters in the draft prompt (500..50000; deprecated old name AI_MAX_BODY_CHARS is read when unset, warned)
AI_EMAIL_CLASSIFY_MAX_BODY_CHARS=2000               # Optional: max email-body characters in the classification prompt (500..50000)

# Optional
NEXT_PUBLIC_APP_URL=https://your-app-url.com        # For payment redirects

# Database limits and guards
DB_MAX_POOL_SIZE=5                                  # Optional: mongoose maxPoolSize (driver default 100 when unset)
DB_SERVER_SELECTION_TIMEOUT_MS=30000                # Optional: Mongo server selection timeout (default 30000)
DB_MAX_QUERY_LIMIT=5000                             # Optional: hard cap of rows per getDataFromDb read (positive integer, default 5000)
DB_STRICT_TENANT_WRITES=false                       # Optional: "true" = a write by id on a tenant-scoped model without tenantId in the filter throws (default: warn outside production)
AUDIT_LOG_RETENTION_DAYS=2555                       # Optional: audit log TTL in days (default 2555; see Operations notes)

# Auth
AUTH_SECRET=                                        # Optional: session-token secret (verify-otp, token decode); NEXTAUTH_SECRET is used when unset
AUTH_LEGACY_ACCOUNT_CHECK=off                       # "on" only for a database with mixed-case accounts from before the normalisation (see users:normalize-accounts)
BASE_URL=https://your-app-url.com                   # Base of workspace-invite links and the email template "Home" link
TRIAL_DURATION_DAYS=30                              # Trial length given to new tenants (default 30)
TRIAL_WARNING_INTERVALS=7,3,1                       # Trial-expiry warning days (default 7,3,1)
SUBSCRIPTION_UNPAID_SWEEP=report                    # Unpaid-active sweep: "report" (default, logs only) or "enforce" (suspends + pauses)
SUBSCRIPTION_UNPAID_GRACE_DAYS=3                    # Days after currentPeriodEnd before an unpaid active subscription is a sweep candidate, and after the latest verified paid period end before a failed-payment suspension pauses the tenant (default 3)

# Payments
PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS=6                # Optional: how long a "record not found yet" webhook miss is retried (default 6)
WEBHOOK_BASE_URL=http://localhost:3000              # Base for generated webhook URLs (default http://localhost:3000)
PAYMENTS_PUBLIC_BASE_URL=                           # Optional: absolute base (e.g. HTTPS tunnel) with highest precedence for payment redirect/back_url; then NEXT_PUBLIC_APP_URL, then the request origin

# Realtime server (separate process)
WS_PORT=4001                                        # Realtime server port (default 4001)
DEBUG_WS=                                           # "1" enables realtime debug logging
REALTIME_ALLOWED_ORIGINS=                           # Comma list of allowed browser origins; falls back to NEXTAUTH_URL
REALTIME_SESSION_RECHECK_MS=60000                   # Connected-session re-check interval (15000..3600000, default 60000)

# Observability and middleware
LOG_LEVEL=info                                      # Logger level (default info)
OBSERVABILITY_WRITES_ENABLED=true                   # Anything but "true" disables observability DB writes
OBSERVABILITY_WRITE_TIMEOUT_MS=3000                 # Observability write timeout (default 3000)
CIRCUIT_BREAKER_FAILURE_THRESHOLD=5                 # Observability circuit breaker failures before opening (default 5)
CIRCUIT_BREAKER_COOLDOWN_MS=30000                   # Observability circuit breaker cooldown (default 30000)
MIDDLEWARE_ENABLED=true                             # "false" turns the composed middleware chain off
RATE_LIMIT_ENABLED=true                             # "false" disables rate limiting

# Email integrations (Gmail)
GMAIL_CLIENT_ID=                                    # Falls back to GOOGLE_CLIENT_ID
GMAIL_CLIENT_SECRET=                                # Falls back to GOOGLE_CLIENT_SECRET
GMAIL_PUBSUB_TOPIC=                                 # Pub/Sub topic for Gmail push watches
EMAIL_ENCRYPTION_KEY=                               # Encrypts stored email-integration tokens
EMAIL_ENCRYPTION_SALT=
EMAIL_INTEGRATION_STATE_SECRET=                     # Signs the OAuth state of the connect flow (derived from APP_SECRET when unset)

# Internal secrets (derived from APP_SECRET when unset)
CRON_SECRET=                                        # Bearer for /api/cron/tick; never derived on Vercel (set it explicitly there)
HEALTH_SECRET=                                      # Bearer for /api/health/detailed and /api/health/queue

# AI email assistant, remaining knobs
AI_LLM_API_KEY=                                     # Unset = AI drafting disabled
AI_LLM_BASE_URL=                                    # OpenAI-compatible endpoint
AI_LLM_CLASSIFICATION_MODEL=
AI_LLM_DRAFT_MODEL=
AI_CONFIDENCE_THRESHOLD=0.6
AI_MAX_ITEMS_PER_CATEGORY=5
AI_MAX_CHARS_PER_ITEM=500
AI_MAX_DRAFT_RETRIES=3
AI_RATE_LIMIT_MAX=10                                # Per AI_RATE_LIMIT_DURATION
AI_RATE_LIMIT_DURATION=60000                        # ms
DISCARD_EMAIL_RETENTION_DAYS=1                      # Discarded emails kept this long before cleanup
DISCARD_CLEANUP_BATCH_SIZE=100
DISCARD_CLEANUP_CRON=0 3 * * *                      # Schedule override of the ai-email-cleanup job
ENABLE_DISCARD_EMAIL_CLEANUP=                       # "true"/"false" overrides the job's enabled flag
ENABLE_AI_STALLED_RECOVERY=                         # "true"/"false" overrides the job's enabled flag

# Daily summary email of unread notifications
# ENABLE_NOTIFICATION_DIGEST=false                  # Switches it off (unset = on; blank also counts as off)
# SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON=0 9 * * * # UTC, default "*/15 9-11 * * *"; still one summary per person and day

# Unfinished payments: asks the payment provider what became of them and records it (never charges or refunds)
# ENABLE_UNFINISHED_PAYMENTS_CHECK=false            # Switches it off (unset = on; blank also counts as off)
# SCHEDULED_JOBS_UNFINISHED_PAYMENTS_CRON=0 * * * * # UTC, default "*/15 * * * *"

# System bootstrap (first request / scripts/seed-system.ts) and branding
SYSTEM_TENANT_NAME=                                 # Default "System" (only used when the system tenant is created)
SYSTEM_TENANT_SLUG=                                 # Default "system"
SYSTEM_OWNER_NAME=                                  # Default: the owner email's local part
SYSTEM_OWNER_EMAIL=                                 # Required on a fresh database: the one system owner
SYSTEM_USER_IMAGE=
NEXT_PUBLIC_SYSTEM_TENANT_SLUG=                     # Dashboard layout treats this tenant slug as the system tenant

# MCP server (apps/mcp-server)
MCP_TRANSPORT=stdio                                 # "stdio" (default) or "http"
MCP_HOST=127.0.0.1                                  # http transport bind host
MCP_PORT=5050                                       # http transport port
```

### Startup env validation

`apps/base-app/src/config/env/` holds a hand-written typed schema (no dependency) that `register()` runs first at startup. It reports every problem at once, with variable names and reasons only, never values. `next build` and the secret-less Vercel build never run it. Existing `process.env` reads are untouched: an explicitly set variable always wins.

**Modes.** `ENV_CHECK=strict|warn|off`. Default: `strict` when `NODE_ENV=production`, else `warn`. In `strict`, startup throws once with the full report if any rule is an error; in `warn` the report is only logged; `off` skips it. An unrecognised value warns and falls back to the default. Run the same report by hand with `npm run env:check -w apps/base-app` (exit 1 when it has errors).

**Rollout rule.** A rule is an error only if the variable's absence already breaks startup or sign-in today; everything else warns. The one exception is a published placeholder secret: it would start, but anyone could sign in as anyone. Errors count only in production. The error rules:

| Rule | Error when (production) |
|---|---|
| Database | `DB_CONN_STRING` missing or not `mongodb://` / `mongodb+srv://`; `DB_NAME` missing |
| Session secret | none of `AUTH_SECRET`, `NEXTAUTH_SECRET` or a usable `APP_SECRET` |
| Placeholder secrets | any internal secret (`APP_SECRET`, `AUTH_SECRET`, `NEXTAUTH_SECRET`, `PAYMENT_ENCRYPTION_*`, `EMAIL_ENCRYPTION_*`, `EMAIL_INTEGRATION_STATE_SECRET`, `WS_SECRET`, `CRON_SECRET`, `HEALTH_SECRET`) still holds an example value such as `your-...`, `change-me`, `<...>` or the `0123456789abcdef...` sequence the tests use. An explicit value beats the derived one, so a kept example is a public key to forge sessions |
| System ids | `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID` set but not 24 hex characters |
| Industries | `ENABLED_INDUSTRIES` contains a key not in the industry registry |
| Mail | no `SMTP_URL`, no SES triple (`AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY`, `AWS_SES_REGION`) and no Google sign-in (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`) |

**Warnings.**

| Group | Warns when |
|---|---|
| Always | `EMAIL_FROM`, an app URL (`NEXTAUTH_URL`, `AUTH_URL` or `NEXT_PUBLIC_APP_URL`) or the payment key/salt pair is missing or half set; mail transport missing while Google sign-in is configured; app-URL origins differ |
| Vercel | `QUEUE_DRIVER` is not `inline`, `NEXT_PUBLIC_REALTIME_DRIVER` is not `none`, `STORAGE_ENVIROMENT` is not `supabase`, or `CRON_SECRET` is unset (never derived on Vercel) |
| Self-hosted | queue not `inline` without `REDIS_URL`/`REDIS_HOST` or `ENABLE_QUEUE_WORKERS=true`; realtime on without `WS_SECRET` (min 32 chars, unless derivable), `REALTIME_URL` or `NEXT_PUBLIC_REALTIME_WS_URL` |
| Storage | `STORAGE_ENVIROMENT=supabase` without `NEXT_PUBLIC_SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`; any storage mode without `UPLOADS_ROOT_PATH` (also the supabase object-key prefix) |
| Capabilities | half-configured Google sign-in, Gmail (`GMAIL_*`), AI email (`AI_LLM_API_KEY` + `AI_LLM_BASE_URL`); production without any of `NEXT_PUBLIC_APP_URL`, `WEBHOOK_BASE_URL`, `PAYMENTS_PUBLIC_BASE_URL` |
| System ids | unset ids warn only while the first-boot bootstrap is absent (`SYSTEM_IDS_REQUIRED` in `config/env/flags.ts`, now `false`: silent) |
| Industries | `ENABLED_INDUSTRIES` names an unknown registry key (error in production, since it already crashes at boot; the message lists known keys, never the value) |
| Features | an enabled industry has `aiEmail` but neither `AI_LLM_API_KEY` nor `AI_LLM_BASE_URL` is set (`feature-ai-email`; a partial pair stays with `ai-email`); has `gmail` but no `GMAIL_*`, `EMAIL_ENCRYPTION_*` or `EMAIL_INTEGRATION_STATE_SECRET` is set (`feature-gmail`, names the missing variables; a partial config stays with `gmail`); no enabled industry has `realtime`, self-hosted, and `NEXT_PUBLIC_REALTIME_DRIVER` is not `none` (`feature-realtime`, one hint to set it to `none`; skipped on Vercel). Always warnings; `ENV_CHECK=strict` never throws for them |
| Tuning knobs | a set variable has the wrong shape: `QUEUE_MAX_RETRIES=abc`, `RATE_LIMIT_ENABLED=maybe`, `QUEUE_DRIVER=bogus`. Unset is always silent; the code default applies |

**Derived secrets.** A secret requirement (session secret, `WS_SECRET`, `EMAIL_INTEGRATION_STATE_SECRET`, `EMAIL_ENCRYPTION_*`, `PAYMENT_ENCRYPTION_*`) is satisfied by its own variable or by a usable `APP_SECRET` (`DERIVED_SECRETS_AVAILABLE` in `flags.ts`). An `APP_SECRET` that the app rejects does not count.

**URLs.** Only validated: one app URL must exist and differing origins warn. Unifying `NEXT_PUBLIC_APP_URL`, `BASE_URL`, `NEXTAUTH_URL`, `AUTH_URL`, `WEBHOOK_BASE_URL`, `PAYMENTS_PUBLIC_BASE_URL` and `REALTIME_URL` into one variable is deferred: they are read at about 30 sites with different fallbacks and the `NEXT_PUBLIC_*` ones are inlined at build time.

**Public site URL.** `sitemap.xml`, `robots.txt` and the landing page's canonical link use the first valid one of `NEXT_PUBLIC_APP_URL`, `BASE_URL`, `NEXTAUTH_URL` (`getSiteUrl`, `apps/base-app/src/lib/siteUrl.ts`). With none set they name no site. In Docker the canonical link appears once the prebuilt landing page is regenerated (up to 4 hours after start), because the image is built without the URL.

**Extending.** Add a rule file under `config/env/rules/` built with `defineEnvRule` and add one entry to `envRules` in `schema.ts`. Declare an error only through `errorIfBreaksToday` and only when the rollout rule holds. Knobs live in the table in `rules/knobs.ts` (`{ name, kind, default, min, max, values }`; `default` is documentation, the read site owns the real default; each kind is checked by a small Zod schema); a test fails if a listed name is no longer read anywhere (`env.NAME` or a quoted name, comments excluded). Leaf format checks (URI shape, ObjectId, integer/enum/cron shape, minimum length) go through `matchesSchema(env, name, schema)` in `ruleKit.ts`, which returns only a boolean so values never reach an issue. `RATE_LIMIT_NO_IP_*` is intentionally excluded from the table: it is read through `noIpSiteWideLimit`. **Feature-gated rules.** `FEATURE_ENV_RULES` (`config/env/rules/features.ts`) holds rules that fire only when the deployment enables a feature. `EnvContext.features` comes from `deploymentFeaturesFromEnv(env)` (`lib/industryFeatures.ts`): the features some enabled workspace industry has, computed from the given env map only (no `process.env`, no DB), or `null` when `ENABLED_INDUSTRIES` is invalid (the `enabled-industries` rule reports that and feature rules stay silent). `deploymentFeatures()` shares its helper. Feature rules are additive only: they warn, never throw, and never suppress or reword an existing rule's issue. `files` has no rule on purpose: `storage` and `vercel-mode` already report every storage variable when files is on, and when it is off the only action would be suppressing `storage-local`, which additive rules may not do.

### System seed: automatic first-boot bootstrap

A fresh database sets itself up on the first request; only `SYSTEM_OWNER_EMAIL` is needed. Every `customApiHandler` route, the NextAuth route (`/api/auth/*`) and `/api/cron/tick` first await `ensureSystemBootstrap()` (`apps/base-app/src/lib/systemBootstrap.ts`); in Docker `instrumentation.ts` also runs it at startup, before the rate-limit store and the workers. If that startup run fails, the workers start (once per instance, either queue driver) on the first later request whose bootstrap succeeds (`onSystemBootstrapSuccess`). It creates, exactly once even when several instances cold-start together:

-   the system tenant (`isSystem: true`, slug `SYSTEM_TENANT_SLUG` or `system`; a partial unique index allows only one),
-   the owner user for `SYSTEM_OWNER_EMAIL` (`users.role: "owner"`) and its active `owner` membership,
-   the system plans (`apps/base-app/src/lib/systemPlans.ts`): `FREE`, and the product folder's `plans` or, when it lists none, `PREMIUMT`.

This runs on every start, so a deleted plan that is still listed comes back. Every write is a find-or-create on a unique index (index builds are awaited first), so concurrent runs converge on one set. The ids are then resolved from the database and cached in memory (`getSystemTenantId()` / `getSystemDefaultPlanId()` from `@moix197/db/server`).

**Explicit ids win.** With `SYSTEM_TENANT_ID` set (non-blank), bootstrap only verifies it: it must be an existing `isSystem` tenant and, when set, `SYSTEM_DEFAULT_PLAN_ID` must be a plan of that tenant. It never writes or creates anything. Blank values (`SYSTEM_TENANT_ID=`) count as unset.

**Owner rules.**

-   The owner is `SYSTEM_OWNER_EMAIL` only, matched trimmed and lowercased. An existing row for that address (e.g. the owner signed in with Google first) is promoted in place; a single legacy mixed-case row is adopted.
-   Once the system tenant has any `owner` membership, bootstrap never elevates anyone again. Changing `SYSTEM_OWNER_EMAIL` afterwards only logs a warning: transfer ownership manually (set `users.role` and the system-tenant `userTenants` row of the new owner, demote the old one).
-   A banned row is never promoted, and several case-variant rows for the address are refused (`npm run users:normalize-accounts`).
-   If the owner already has a non-owner (or inactive) membership in the system tenant, it is never upgraded automatically: each boot logs the warning `[Bootstrap] SYSTEM_OWNER_EMAIL's system-tenant membership is not an active owner membership`. Set that `userTenants` row to `role: "owner"`, `status: "active"` by hand.

**Failures.** Until bootstrap succeeds, API and auth requests return `503 { err: true, message: "Server is not initialized" }` (no detail); the cause is logged with the `[Bootstrap]` prefix:

| Log message | Fix |
|---|---|
| `SYSTEM_OWNER_EMAIL is required to create the system tenant on a fresh database` | set `SYSTEM_OWNER_EMAIL` |
| `SYSTEM_TENANT_ID=<id> is not a system tenant in database <DB_NAME>` | fix the id or unset it |
| `SYSTEM_DEFAULT_PLAN_ID=<id> is not a system plan ...` | fix the id or unset it |
| `SYSTEM_OWNER_EMAIL belongs to a banned user` | unban it or change `SYSTEM_OWNER_EMAIL` |
| `SYSTEM_OWNER_EMAIL matches several accounts` | `npm run users:normalize-accounts` |
| `a regular tenant already uses the system tenant slug` | set `SYSTEM_TENANT_SLUG` |
| `bootstrap timed out` | retried automatically (index builds keep running) |
| index build error on `isSystem_1` | the database holds two `isSystem: true` tenants; remove the extra one |

A failed attempt is retried by later requests after a backoff (1 s, doubling, capped at 60 s); requests inside the window get the 503 without touching the database. Everything after the DB connection is capped at 8 s. Expected cost: on an already bootstrapped database about one index-init round per model plus 2–4 lookups once per instance; on a fresh database about 10 more writes. After the first success the check is one in-memory boolean.

**`npm run seed:system -w web_template` is optional.** It runs the same bootstrap (requires `DB_NAME` and `SYSTEM_OWNER_EMAIL`) and prints `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID`; it is idempotent.

### Database migrations

Small one-time data and index migrations live in `apps/base-app/src/migrations/index.ts` (core's list, then the app's own `migrations` from `packages/product/server.ts`, whose ids need the prefix `product-`; core's: `2026-12-14-unset-comment-emails` removes stored user emails from comments; `2026-12-23-notification-dedup-index` limits the notification dedup index to rows that have a `deduplicationKey`; `2026-12-23-store-provider-subscription-ids` stores the provider's subscription id on existing subscriptions, from remaining checkout sessions and recorded PayPal charges, and never replaces one; `2026-12-24-move-reserved-workspace-addresses` gives a workspace whose address is one of the app's own pages, such as `/dashboard/settings`, a free one, `settings-1`. New workspaces cannot take those names: `RESERVED_WORKSPACE_SLUGS` in `apps/base-app/src/lib/dashboardRoutes.ts`; `2026-12-24-save-sold-plan-contents` gives plans sold before 1.1.0 a copy of what their plan includes today, marked `originalUnknown`; `2026-12-25-plan-invoice-per-customer` replaces the index that allowed one invoice per item: a plan now has one per customer, any other item still has one). After the system ids are cached (both bootstrap modes), the bootstrap runs them in order with `runPendingMigrations` (`@moix197/db/server`). Each one runs **exactly once per database**, on whichever instance bootstraps first, under Docker and Vercel and with either queue driver (the runner uses no queue):

-   Each migration is claimed in the `migrationruns` collection (`MigrationRun` model: `tenantId` = system tenant, `migrationId`, `status` `running | completed | failed`, `leaseUntil`, `completedAt?`, `error?`; unique `{ tenantId, migrationId }`; no TTL, rows are permanent history). The claim is an upsert that only matches a `failed` row or a `running` row whose 5-minute lease expired; a concurrent claim hits the unique index.
-   A migration held by another instance under a live lease stops the run: later migrations never run before an earlier one completes. This instance keeps serving and does not retry them until its next bootstrap (new instance, restart or redeploy).
-   A throwing `up` marks its row `failed` (error truncated to 500 chars), logs `[Migrations] <id> failed: <message>` and fails the bootstrap: requests get the generic `503` and the gate's backoff retries it. A failed row is reclaimed automatically on the next attempt; an expired `running` row only by the next bootstrap that reaches it.

**Rules** (also in the registry file header):

-   every `up` is idempotent and safe to re-run after a partial run: use `$set` or conditional filters, never a blind `$inc` or an insert without a unique key;
-   backward-compatible with the previous release (expand/contract): other instances may still run the old code;
-   finishes well inside one serverless invocation (60 s): split large backfills over several migrations, or move them to a queue job;
-   an index whose options change needs a migration: `autoIndex` only adds missing indexes and never replaces one that exists under the same name;
-   append-only; ids are `YYYY-MM-DD-slug`; never edit or reorder a shipped migration.

One bad migration returns `503` on every deployment that runs it (fail closed). **Status:** `GET /api/health/detailed` (behind `HEALTH_SECRET`) reports `migrations: { status: "ok" | "pending" | "failed", id? }` and is `degraded` (`503`) while one is pending or failed; the public `/api/health` shows nothing about migrations.

**Manual recovery:**

1. Read `GET /api/health/detailed` with `HEALTH_SECRET` and the `[Migrations]` log line to get the id and the error.
2. Fix the code and redeploy. The `failed` row is reclaimed automatically.
3. Emergency skip: `db.migrationruns.updateOne({ migrationId: "<id>" }, { $set: { status: "completed", completedAt: new Date() } })`.
4. Stuck `running` row after a crash: nothing reclaims it at expiry on its own, because an instance that found it held under a live lease counts its bootstrap as done (e.g. after a fast Docker restart). After the lease expires (5 min), or after you delete that row, restart or redeploy.

### `APP_SECRET`: one root secret

Set `APP_SECRET` (`openssl rand -hex 32`) and leave the internal secrets below unset: each one is derived from it with HKDF-SHA256 (one label per purpose, 64 lowercase hex chars). Server-side accessor: `@moix197/helpers/src/server/appSecrets`.

-   **An explicit value always wins.** A variable that is non-empty after trim is used verbatim; empty or whitespace-only counts as unset. Existing deployments keep working unchanged.
-   **Usable `APP_SECRET`:** at least 32 characters and 8 distinct characters after trim. A set but rejected `APP_SECRET` is logged once (never its value) and nothing is derived (fail closed).
-   **Never change `APP_SECRET` on a live deployment.** It rotates every derived secret: sessions are lost and anything encrypted under a derived key becomes undecryptable. Migrating means keeping the same `APP_SECRET` and the same database.

| Secret | Explicit variable(s), checked first | Derived when unset |
|---|---|---|
| Session (Auth.js, OTP, PWA bridge) | `AUTH_SECRET`, then `NEXTAUTH_SECRET` | yes |
| Cron tick bearer | `CRON_SECRET` | yes, **except on Vercel** (`VERCEL` set): Vercel Cron only sends an explicitly configured `CRON_SECRET`, so the tick rejects every request until it is set |
| Health bearer | `HEALTH_SECRET` | yes |
| Gmail OAuth state | `EMAIL_INTEGRATION_STATE_SECRET` | yes |
| Credential encryption | `PAYMENT_ENCRYPTION_KEY` + `PAYMENT_ENCRYPTION_SALT`, as a pair | yes, only when **both** are unset; one half set → no keys (encryption throws, as before). Startup warning when derived (see "Credential encryption keys") |
| Realtime (`WS_SECRET`) | `WS_SECRET` | yes: the app and the realtime server derive the same value (twin copy in `packages/realtime-server/src/appSecret.ts`, pinned by identical KAT tests); both containers need the same `APP_SECRET` |

**Printing the derived values** (to configure an external caller such as a cron service or a health probe):

```bash
npm run secrets:print -- --i-understand-this-prints-secrets           # in a terminal
npm run secrets:print -- --i-understand-this-prints-secrets --force   # into a pipe or file
```

It prints `NAME=value` for derived secrets and `NAME=(explicit, not printed)` for explicitly set ones. It refuses (exit 2) without the consent flag or when stdout is not a terminal and `--force` is absent, and exits 1 when `APP_SECRET` is set but rejected. It is a local CLI only, never an HTTP route. **The output is live secrets: do not paste it into tickets, chats or logs.**

## 🔧 Quick Commands

### Development

```bash
npm install              # Install dependencies
npm run dev              # Start development server (port 3000)
npm run build            # Build all packages and apps
npm run lint             # ESLint, every workspace (turbo); no explicit `any` or undescribed ts-comments, no `!` or `as unknown as` outside tests
npm run typecheck        # tsc --noEmit, every workspace (turbo); strict + noUncheckedIndexedAccess, tests included
npm test                 # Vitest, all projects listed in vitest.config.ts
npm run test:coverage    # Same, with v8 coverage report
npm run test:e2e         # Builds the app and runs the browser tests (see "Browser tests"; runs in CI)
npm run check:bundle     # After a build: fails if a main page's first-load JS (gzip) is over its budget (scripts/check-bundle-budget.mjs; runs in CI)
npm run check:template   # Core belongs to the template, the product folder to the app (docs/template-updates.md; runs in CI)
npm run template:update  # In an app: merge the next template version into the current branch
npm run new:startup      # A private repo for a new startup, with the shared history
```

### Operator scripts

Defined in `apps/base-app/package.json`; run from the repo root with `-w web_template` (or from `apps/base-app`). They read `DB_CONN_STRING` / `DB_NAME` from the root `.env` (`apps/base-app/scripts/*.ts`).

```bash
npm run users:normalize-accounts -w web_template               # report mixed-case users.account and collisions (dry run)
npm run users:normalize-accounts -w web_template -- --apply    # rewrite the non-colliding rows
npm run subscriptions:find-duplicate-scheduled -w web_template # report duplicate scheduled subscriptions (read only)
npm run subscriptions:find-missing-provider-id -w web_template # report subscriptions the provider may still bill: lost provider id, or unconfirmed cancellation (read only)
npm run subscriptions:find-unpaid-active -w web_template       # report paid subscriptions active past their period without payment (read only)
npm run seed:system -w web_template                            # seed system tenant/owner (SYSTEM_* vars)
npm run new:industry -- <key> --label "Client Name"          # scaffold a POC industry (industries/<key>/), register it, refresh the RBAC snapshot
npm run seed:demo -- <key> --tenant <slug> [--dry-run] [--yes]  # load industries/<key>/seed/demo.ts into one workspace (idempotent; remote DB needs --yes)
```

### Docker (local)

On a server add `-f docker-compose.yml -f docker-compose.prod.yml` to each command (see "Docker Deployment").

```bash
docker compose up                   # Start all services
docker compose up -d                # Start in background
docker compose down                 # Stop all services
docker compose logs -f app          # View app logs
docker compose ps                   # Check service status
docker compose restart app          # Restart app only
docker compose build                # Rebuild after code changes
```

### Database

```bash
docker compose exec mongo mongosh  # Connect to the bundled local MongoDB shell
rs.status()                         # Then, inside mongosh: replica set status
```

## Browser tests

`apps/e2e` opens the built app in a real browser (Playwright, Chromium) and uses it as people do. One command does everything, on Windows and on Linux:

```bash
npm run test:e2e                                   # build, then all tests
npm run test:e2e -- --no-build                     # with the build of the last run
npm run test:e2e -- --no-build payments            # only files with this word in the name
npm run test:e2e -- --no-build -g "phone"          # only tests with this word in the title
npx playwright show-report apps/e2e/.output/report # the last report: a screenshot and a trace of every failure
```

The first run downloads the browser and the database program. The app's own log is `apps/e2e/.output/app.log`.

**What it starts, and stops again.** The standalone build (as in the Docker image, without live updates and with the inline queue) on free ports; an empty MongoDB in memory; a mailbox that takes the app's mails; and a stand-in for PayPal that follows its public API documentation.

**Nothing real is touched.**

- The app gets made-up settings only. No `.env` file is applied and nothing else from your computer is passed on; the app stops if a setting appears that the tests did not make up.
- The tests put a mark in the database they create. They refuse any database without that mark, or on another computer.
- `setup/networkGuard.cjs` is loaded into the app's process by the tests (`node -r`), never by the app. It leads PayPal's addresses to the stand-in and refuses every other connection. So the app has no setting that could send payments elsewhere, and no hidden way to sign in: the tests read the code or link from the mail.

**Where a test goes**

| Folder in `apps/e2e/tests/` | What | Owner |
| --- | --- | --- |
| `core/` | What every app has: signing in, workspaces, roles, isolation, payments, languages, phone, accessibility | template |
| `example/` | The example product; skipped in an app without the `services` industry | template |
| `product/` | The app's own pages | app; the template never creates it |

Core tests must pass in an app that replaced the example product. What an app can replace or switch off is skipped, and the report says why: the standard roles (`roles: "custom"`), and payments when `billing` or `payments` is off. The tests read that from `packages/product/settings.ts`, never from the page, so a page that lost something fails. They also follow renamed or hidden contacts and replaced texts.

An app that requires more than core says so in `apps/e2e/tests/product/settings.ts`:

```ts
import type { AppTestSettings } from "../../support/appSettings";

export default {
    environment: { MAPS_KEY: "made-up" }, // variables the app requires; never a real value
    contact: { source: "web" }, // fields the app made required in contacts
    accessibilityGaps: { "color-contrast": "Our green is too pale" }, // rules its pages break today
} satisfies AppTestSettings;
```

**Writing one**

```ts
// apps/e2e/tests/product/weddings.spec.ts
import { choose } from "../../support/screens";
import { expect, test } from "../../support/test";

test("a planner adds a project for a client", async ({ newPerson }) => {
    const planner = await newPerson(); // new, signed in, in a browser of their own
    const workspace = await planner.createWorkspace();
    await planner.create("contacts", workspace, { displayName: "Ada", email: "ada@example.com", kind: "person", defaultCurrency: "USD", roles: ["customer"] });
    const { page } = planner;
    await planner.open(workspace, "/projects/new");
    await page.getByRole("textbox", { name: "Title", exact: true }).fill("Ada and Grace");
    await choose(page, "Customer", "ada@example.com");
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page).toHaveURL(/\/projects\/(?!new)/);
});
```

- Import `test` from `support/test`, not from Playwright: it also fails a test when a page logs an error. `expectPageError` allows the ones a test provokes on purpose.
- Every test makes its own people and workspace and depends on no other test. `Person` prepares data through the app's API (`create`, `addMember`, `list`); do on the screen only what the test is about.
- Find things by role and label. Wait for what should appear (`await expect(...)`), never for a time.
- Test few things, those that hurt most when they break; details belong in unit tests.
- Failed tests are not tried again: one that only passes the second time is broken. For a bug you cannot fix now, keep the test and mark it with `test.fail(true, "KNOWN FAILURE: ...")`; it turns red once the bug is gone.
- What is accepted today is in one place: `KNOWN_GAPS` in `support/accessibility.ts` for core (empty now), `accessibilityGaps` in `tests/product/settings.ts` for an app.

Email and PayPal have stand-ins. MercadoPago, Google sign-in, Gmail, AI drafts, file storage in Supabase and live updates have none, so no browser test covers them.

## Dependency updates

The template only: apps get library updates through template versions ([docs/template-updates.md](docs/template-updates.md)). Dependabot (`.github/dependabot.yml`) runs weekly (Monday) for npm and GitHub Actions. Family groups come first because a dependency joins the first group it matches: radix, tiptap, vitest, google (`googleapis` + `google-auth-library`), tailwind, react (`react`, `react-dom`, `@types/react*`). The rest fall into `prod-minor-patch` and `dev-minor-patch`. Family groups take minor/patch only, so majors (including family majors) arrive as individual PRs. GitHub Actions minor/patch updates are one group.

**Skip list** (ignored in `dependabot.yml`; revisit when the reason changes):

| Package | Ignored | Reason |
|---|---|---|
| typescript | major, minor | 7.x is the Go-native compiler; its stable JS API arrives only in 7.1, and typescript-eslint peers `<6.1.0` (Next build uses the TS JS API) |
| eslint | major | 10 blocked: `eslint-plugin-react`, `jsx-a11y` and `import` (pulled by eslint-config-next) do not accept it yet |
| ioredis | major | 6 defaults to RESP3, not verified against bullmq Lua scripts; little benefit |
| @paypal/react-paypal-js | major | 9+ is built around PayPal JS SDK v6 (checkout rewrite, a feature plan, not a bump) |
| @types/node | major | Stay on the Node 22 typings |
| next-auth | major, minor | npm `latest` is v4; v5 lives on the `beta` tag and is moved by hand. Patches still flow |
| mongodb | major, minor | Tracks mongoose's `~7.x` range and the root override |

`mongoose` and `zod` are deliberately not ignored.

**Security updates:** per the GitHub dependabot.yml options reference, `ignore` is a version-updates option; security updates are a separate mechanism, so ignored packages still get security PRs. Not verified end to end against this repo.

## 🔐 Webhook & integration deploy notes

Applies to Docker and Vercel deployments:

-   **Gmail push:** `GMAIL_PUBSUB_AUDIENCE` and `GMAIL_PUBSUB_SERVICE_ACCOUNT` must both be set (the latter = the push subscription's auth service account). If either is unset every push is **silently dropped**: the webhook still answers `200` (to avoid Pub/Sub retry storms) and only logs `[GmailWebhook] ... not configured`.
-   **Gmail OAuth connect:** the callback requires the `gmail_oauth_nonce` cookie (Secure outside `NODE_ENV=development`) and a logged-in member of the state's workspace, so production must be served over **https**. `GMAIL_REDIRECT_URI` must use the **same host** the user started the connect flow on (e.g. not `www.` vs apex), otherwise the cookie isn't sent and the connect fails with `emailConnect=error`. PWA bridge connects (`?pwa=1`, finished in the system browser) never activate from the browser: the callback parks the tokens encrypted on the pending bridge (5-minute TTL, same `PAYMENT_ENCRYPTION_KEY`/`_SALT` as integration credentials), the consenting browser must type the pairing code the app shows, and the integration becomes `connected` only when the user who started the connect claims it from the app (`POST /api/email/connect/gmail/claim`). The parked ciphertext is bound to the tenant and the bridge (`${tenantId}:${loginSessionId}`). When a bridge with parked tokens is revoked (5 wrong pairing codes) the grant is also revoked at Google, best effort. Bridges that simply expire are deleted by the MongoDB TTL index without running app code, so their tokens are discarded but **not** revoked at Google.
-   **PWA Google sign-in bridge** (installed app → system browser): `create` returns a one-time `pollSecret` (stored hashed) and an 8-character `pairingCode`; the browser page `/auth/pwa-bridge-start` never acts on load, requires a Google sign-in made inside the flow (JWT `authTime` after the bridge was created; an existing browser session is never exported) and the typed pairing code, then `POST /api/auth/pwa-bridge/complete` (same-origin only). `POST /api/auth/pwa-bridge/poll` (needs `pollSecret`) mints a new session for the app once.
-   **MercadoPago:** the system tenant's connected account needs its **webhook secret** (MercadoPago > Your integrations > Webhooks) saved in the payment provider form (`credentials.mp_webhook_secret`). Without it every notification is rejected (`401`). Signatures older than 72h are rejected as replays. The URL registered at MercadoPago decides which account verifies: `/api/webhooks/mercadopago` (no parameter) = the system account (platform billing; already-registered URLs keep working unchanged). A **tenant-owned** MercadoPago account must register `/api/webhooks/mercadopago?account=<its merchantAccount _id>` in its own MercadoPago application, with that account's own webhook secret; its events can then only change that tenant's records. The request body never selects the account.
-   **PayPal:** verification uses the global `PAYPAL_WEBHOOK_ID` (the platform REST app's webhook) with the system tenant's connected PayPal account. A customer-tenant event (invoice payment/refund) is applied only if that tenant's connected PayPal account uses the same app (`pp_client_id`) and mode; tenants on their own PayPal app get no webhooks here (their captures are recorded by `/api/payments/capture`).
-   **Payment webhooks** (`/api/webhooks/[provider]`): invalid signature → `401`, unknown provider or unknown `?account` → `404`, processing failure → `5xx` and the dedupe record is released so the provider's retry is processed. An event naming a tenant the verifying account may not affect is logged at error (account id, owner, claimed tenant) and answered `200` with `status: "error"`, with no writes. A "record not found yet" miss (`5xx`, retried) becomes permanent after `PAYMENT_WEBHOOK_RETRY_WINDOW_HOURS` (default `6`) from the provider's event time: logged at error, marked `failed`, answered `200`.
-   **Client IP for rate limits:** Vercel needs nothing (and `VERCEL` must never be set off Vercel: its `x-real-ip` is then trusted blindly). Docker behind a reverse proxy must set `RATE_LIMIT_TRUSTED_PROXY` to the number of proxies that **append** `X-Forwarded-For` (`1` for one nginx with `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;`; `2` for CDN → nginx). Setting only `X-Real-IP` is not enough: Next.js fills `X-Forwarded-For` from the socket, so every client would share the proxy's bucket (a warning is logged once when the first requests all resolve to one private/loopback address). Without the variable no client IP is known: production logs an ERROR on every boot, per-IP limits (global default 400/min, upload, webhooks) are skipped, authenticated routes using the default policy are keyed per user, and the unauthenticated email/write endpoints fall back to one site-wide no-IP bucket each. `RATE_LIMIT_REQUIRE_CLIENT_IP=true` makes startup fail instead.
-   **What the shipped Docker default means:** `docker-compose.yml` leaves `RATE_LIMIT_TRUSTED_PROXY` and `RATE_LIMIT_REQUIRE_CLIENT_IP` empty and binds the app on `0.0.0.0`. In that state the app knows **no client IP**: only the site-wide caps apply (send-magic-link 30/min, verify-otp 30/min, pwa-bridge/create 60/min for the whole site), so **a single client can exhaust the login caps and block sign-in for everyone** until the window resets. Before going to production either set `RATE_LIMIT_TRUSTED_PROXY` to your proxy hop count (with `APP_BIND_ADDRESS=127.0.0.1` or a firewall), or set `RATE_LIMIT_REQUIRE_CLIENT_IP=true` (strict mode: refuse to start without a client IP).
-   **Do not expose the app port when proxied:** `docker-compose.yml` publishes the app on `${APP_BIND_ADDRESS:-0.0.0.0}:${APP_PORT}`. With `RATE_LIMIT_TRUSTED_PROXY` set, a client that reaches the port directly writes the rightmost `X-Forwarded-For` entry itself and picks its own rate-limit IP. Set `APP_BIND_ADDRESS=127.0.0.1` (proxy on the same host) or firewall the port so only the proxy can reach it.
-   **Rate-limit counters collection:** durable rate limits use the Mongo collection `ratelimitcounters` (unique `{ tenantId, key }`, TTL on `expiresAt`). An older limiter stored counters in `ratelimitbuckets` with a unique `{ tenantId, key, windowStart }` index; the new model deliberately does not reuse it, so nothing needs migrating. On a deployment that ran the old limiter, `ratelimitbuckets` is unused and can be dropped once its last window has expired (`db.ratelimitbuckets.drop()`).
-   **Health:** set `HEALTH_SECRET` to use `/api/health/detailed` and `/api/health/queue` (`Authorization: Bearer ...`); `/api/health` stays public. `/api/health/detailed` also reports the database migration status (see "Database migrations").

## ☁️ Serverless deployment (Vercel Hobby)

Free-tier alternative to the Docker stack: **Vercel Hobby + MongoDB Atlas M0 + Supabase Storage**. Redis and the Socket.io server are not needed. Docker deployment is unchanged; everything below is opt-in through env vars.

| Concern | Docker (default) | Vercel (serverless) |
|---|---|---|
| Next.js output | `output: "standalone"` | Vercel output (`VERCEL` is set automatically) |
| Background jobs | BullMQ workers + Redis | `QUEUE_DRIVER=inline`: jobs run in-process after the response (`after()`) |
| Recurring jobs | BullMQ repeat jobs | External scheduler calls `/api/cron/tick` every 5 min, plus a daily Vercel Cron backstop |
| Realtime | Socket.io server | `NEXT_PUBLIC_REALTIME_DRIVER=none` (no live push) |
| File storage | Supabase or local disk | Supabase only (the app fails fast on Vercel otherwise) |

### 1. Create the services

1. **MongoDB Atlas M0** (free): create a cluster and a database user. Under Network Access allow `0.0.0.0/0` (Vercel has no fixed egress IPs). Copy the `mongodb+srv://` URI.
2. **Supabase** (free): create a project and a storage bucket named `files`. Copy the project URL, anon key and service role key. `next/image` accepts the hosts of `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_IMAGE_BASE_URL`, read at build time (`apps/base-app/imageRemotePatterns.mjs`).
3. **System tenant: nothing to seed.** Set `SYSTEM_OWNER_EMAIL` in the Vercel env; the first request (any API route, sign-in or the cron tick) creates the system tenant, owner and plans exactly once, even when several instances cold-start together (see [System seed: automatic first-boot bootstrap](#system-seed-automatic-first-boot-bootstrap)). The cold start that bootstraps pays up to 8 s extra. `npm run seed:system` is optional; an already set `SYSTEM_TENANT_ID` / `SYSTEM_DEFAULT_PLAN_ID` keeps working unchanged.
4. **Google OAuth**: add `https://<your-domain>/api/auth/callback/google` as an authorized redirect URI.
5. **Email**: set `SMTP_URL` (`smtp://user:pass@host:587` or `smtps://user:pass@host:465`, no bundled inbox on Vercel) or the `AWS_SES_*` triple; see [`packages/mailer/README.md`](packages/mailer/README.md#transport-configuration-smtp_url-or-aws-ses). Vercel functions need an outbound SMTP port 587 or 465.
6. **Upstash Redis is not needed** on Vercel. `REDIS_URL` (including `rediss://` TLS) only applies to `QUEUE_DRIVER=bullmq` on a long-running host; BullMQ workers poll Redis constantly and would exhaust a free Upstash command quota.

### 2. Create the Vercel project

-   Import the Git repository. **Root Directory:** `apps/base-app` (framework: Next.js). Keep "Include files outside the root directory in the Build Step" enabled.
-   **Build Command:** `cd ../.. && npx turbo run build --filter=web_template` (`web_template` is the base-app package name).
-   **Install Command / Output Directory:** defaults (npm workspaces are installed from the repo root).
-   **Environment variables:** copy every entry from [`apps/base-app/.env.vercel.example`](apps/base-app/.env.vercel.example). The serverless-specific ones:

| Variable | Value | Purpose |
|---|---|---|
| `QUEUE_DRIVER` | `inline` | Run jobs in-process, no Redis |
| `NEXT_PUBLIC_REALTIME_DRIVER` | `none` | Browser does not open a Socket.io connection |
| `CRON_SECRET` | any random value (`openssl rand -hex 32`) | **Required on Vercel**, even with `APP_SECRET`: it is never derived there, because Vercel Cron only sends an explicitly configured value. Bearer token for `/api/cron/tick` (Vercel Cron sends it automatically); it does not need to equal the derived value |
| `STORAGE_ENVIROMENT` | `supabase` | Required on Vercel |
| `SUPABASE_SERVICE_ROLE_KEY` | service role key | Required with `STORAGE_ENVIROMENT=supabase`; setup throws without it (no anon-key fallback) |
| `DB_MAX_POOL_SIZE` | `5` | Keeps each function instance's pool small (M0 allows 500 connections) |
| `DB_SERVER_SELECTION_TIMEOUT_MS` | `8000` | Fail fast instead of waiting 30s when Atlas is unreachable |
| `CRON_TICK_WINDOW_MINUTES` | optional, default `5` | Default lookback window of the tick |
| `ENABLED_INDUSTRIES` | optional, e.g. the client's industry key | Limits the deployment to those industries (README "Industry features"); a standard client deployment sets its own key. Unset means all; an unknown key is reported by the startup env check |

`apps/base-app/vercel.json` registers a **daily** Vercel Cron (`/api/cron/tick?window=1440`, 04:00 UTC). Hobby only allows daily crons, so this is a backstop: it runs the latest missed occurrence of each recurring job from the last 24h.

### 3. Schedule the 5-minute tick

Recurring jobs (subscription lifecycle every 15 min, AI stalled-draft recovery every 5 min, Gmail watch renewal hourly, AI email cleanup daily) only run when something calls the tick. Use a free external scheduler every 5 minutes:

-   **cron-job.org**: URL `https://<your-domain>/api/cron/tick`, method GET, header `Authorization: Bearer <CRON_SECRET>`, schedule every 5 minutes.
-   **Upstash QStash** schedule: destination the same URL, cron `*/5 * * * *`, forward header `Authorization: Bearer <CRON_SECRET>`.

The tick returns `401` without the bearer, `409` if `QUEUE_DRIVER` is not `inline`, and otherwise `200` with `{ windowMinutes, registered, ran, failed, results[] }`. For each job it takes the latest cron occurrence in `(now - window - 60s, now + 30s]`, so ticks that arrive a little early or late still match. Before running, it atomically claims that occurrence in Mongo (collection `recurringjobruns`, one `lastRunAt` per `queue:jobName`). Each occurrence therefore runs at most once, even when the 5-minute tick and the daily backstop overlap or run on different instances. Override the window per call with `?window=<minutes>` (max 1440). The tick returns `500` if worker setup failed (e.g. the system tenant id is unresolved: `SYSTEM_TENANT_ID` unset and bootstrap not completed) or no processors are registered.

**Time zone:** cron expressions (`scheduledJobs.ts`, `QUEUE_SUBSCRIPTION_CRON`, etc.) are evaluated in **UTC** by both queue drivers, whatever the server time zone. For example, `0 3 * * *` runs at 03:00 UTC. `GET /api/health/queue` lists the registered processors and recurring jobs.

### Durable rate limits

`@moix197/rate-limit` counts in Redis when healthy and otherwise in per-process memory, which on Vercel means a limit is not enforced across instances. Limits that guard money or unauthenticated email/writes are declared `durable: true` and, without Redis, are counted in Mongo instead (collection `ratelimitcounters`: `tenantId` = the system tenant id, one doc per `key` + fixed-window start, unique `{ tenantId, key }`, TTL on `expiresAt`). The store is registered by `apps/base-app/src/config/setupRateLimit.ts` with `SYSTEM_TENANT_ID` when set, else the id the system bootstrap resolved from the database; with neither it is not registered (warning). A set value that is not a 24-hex ObjectId throws at startup (instrumentation) instead of failing every rate-limited request.

| Durable limit | Where | Store |
|---|---|---|
| Tenant daily LLM budget (`AI_LLM_TENANT_DAILY_REQUESTS`) | `@moix197/ai-email` `consumeTenantLlmBudget` | pinned |
| AI draft regenerate (10/h per member) | `rateLimit` lifecycle hook (`@moix197/server-helpers`) | pinned |
| Magic link per email+IP and per email, workspace invites per tenant / user | `apps/base-app/src/lib/magicLinkRateLimit.ts`, `inviteRateLimit.ts` | pinned |
| Per-IP: `send-magic-link` (5/min), `verify-otp` (5/min), `pwa-bridge/create` (10/min), `pwa-bridge/complete` (20/min), `pwa-bridge/poll` and `email/connect/gmail/claim` (120/min each: the apps poll every 2 s, so 4 apps behind one NAT fit), `pwa-bridge/context` (30/min); with no client IP one site-wide bucket each (`RATE_LIMIT_NO_IP_SEND_MAGIC_LINK` 30/min, `RATE_LIMIT_NO_IP_VERIFY_OTP` 30/min, `RATE_LIMIT_NO_IP_PWA_BRIDGE_CREATE` 60/min, `RATE_LIMIT_NO_IP_PWA_BRIDGE_COMPLETE` 120/min, `RATE_LIMIT_NO_IP_PWA_BRIDGE_POLL` 600/min, `RATE_LIMIT_NO_IP_GMAIL_BRIDGE_CLAIM` 600/min, `RATE_LIMIT_NO_IP_PWA_BRIDGE_CONTEXT` 300/min) | `durableIpRateLimit(prefix, limit, { noIpLimit })` route policies: the required per-route `prefix` keeps each route's per-IP and no-IP buckets separate from each other and from the global 400/min default | Redis-first |

**Pinned** (`pinDurableStore: true`): money/email limits count only in Mongo whenever the store is registered, even with Redis up, so a Redis flap can't restart their count (switching stores would allow up to 2x per flap). **Redis-first**: Redis when healthy, Mongo otherwise; a flap can overshoot these high-volume per-IP limits briefly.

Durable limits **fail closed**: if the counter cannot be read or written, the call throws (the LLM is not called, no email is sent) instead of running unthrottled. All other route limits (the 400/min default, sliding-window and token-bucket policies, webhook limits) stay per-process on Vercel.

### Limits and behavior gaps

-   **Vercel Hobby is for non-commercial, personal use.** Move to Pro (or the Docker stack) before charging customers.
-   **No live updates from other users**: with realtime disabled, changes made by others appear after a refresh or refetch.
-   **Uploads are capped at about 4.5 MB** (Vercel request body limit).
-   **Inline jobs have no retries, backoff, delays or cross-instance dedupe.** A failed job is only logged. Jobs run after the response within the function's max duration; very long AI pipelines can be cut off.
-   **Recurring job precision equals the scheduler interval.** When ticks are missed, only the latest occurrence runs; missed earlier occurrences are not replayed.
-   **The daily summary email works in turns.** Each tick sends for about 25 s (some 250 emails) and the next scheduled run goes on from there, so the default schedule covers about 3,000 emails a day. For more, widen it, e.g. `SCHEDULED_JOBS_NOTIFICATION_DIGEST_CRON=*/5 8-13 * * *`. With the daily backstop alone there is one turn a day. People a day does not reach get no summary that day and come first the next day.
-   Cold starts add latency to the first request on a new instance.

## 🐳 Docker Deployment

### Prerequisites

-   **Docker Desktop** (Windows/Mac) or **Docker Engine** (Linux). On Windows run the commands from Git Bash with Docker Desktop running (the `.env` command below needs `printf` and `openssl`; in PowerShell create `.env` by hand with a random `APP_SECRET`, other `docker compose` commands work there too).
-   Nothing else: MongoDB (single-node replica set), Redis and a local inbox (Mailpit) are containerized.

### Quick Start (Local)

```bash
# 1. Create a minimal .env (compose reads it via `env_file: .env`). Git Bash or Linux/macOS;
#    elsewhere write the two lines below by hand.
#    Do NOT copy .env.docker.example for a local run: its placeholder values
#    (DB_CONN_STRING, AWS_SES_*, SYSTEM_TENANT_ID, ...) would override the local defaults.
printf 'APP_SECRET=%s\nSYSTEM_OWNER_EMAIL=you@example.com\n' "$(openssl rand -hex 32)" > .env

# 2. Edit SYSTEM_OWNER_EMAIL to your address

# 3. Build and start everything
docker compose up
```

Every other variable is optional for a local run. The bare `docker compose up` also loads `docker-compose.override.yml`, which adds the bundled Mongo, Mailpit and local defaults (`DB_CONN_STRING`, `SMTP_URL`, `EMAIL_FROM`, `NEXTAUTH_URL`, `BASE_URL`); a value you set in `.env` always wins. The first boot creates the system tenant and the owner for `SYSTEM_OWNER_EMAIL` (see [System seed: automatic first-boot bootstrap](#system-seed-automatic-first-boot-bootstrap)).

**First sign-in:**

1. Run `docker compose up` and wait until the services are healthy.
2. Open `http://localhost:3000` and enter `SYSTEM_OWNER_EMAIL`.
3. Open the local inbox at `http://localhost:8025` (Mailpit UI, no auth, bound to loopback only).
4. Click the link in the email.
5. You land on the dashboard.

Over plain http (the local default) the 6-digit code does not sign you in: the code route sets the `__Secure-` session cookie whenever `NODE_ENV=production`, and Auth.js over http only reads `authjs.session-token`. Use the link. The smoke script uses the code and checks the session with `/api/getUserTenantForSocket`, which reads both cookie names.

`bash scripts/local-run-smoke.sh` runs this same flow headless (it refuses to run when `.env` exists and tears the stack down with `docker compose down -v`).

### Docker Services

Local `docker compose up` runs 5 containerized services:

1. **app** - Next.js application + BullMQ workers (port 3000)
2. **realtime** - Socket.io WebSocket server (port 4001)
3. **redis** - Cache and job queue (internal only)
4. **mongo** - MongoDB 7 with a single-node replica set `rs0`, auto-initiated by its healthcheck (internal only, **no authentication**: it publishes no host port)
5. **mailpit** - local inbox, UI at `http://localhost:8025` (override the host port with `MAILPIT_UI_PORT`); SMTP on port 1025 is internal only

`mongo` and `mailpit` come from `docker-compose.override.yml`, which is **local-only**. Servers run `docker compose -f docker-compose.yml -f docker-compose.prod.yml ...` (see "Deployment to Staging/Production") and use an external MongoDB.

### Environment Configuration

The file compose reads is `.env`. `.env.docker.example` is a full template for servers: `cp .env.docker.example .env` and fill in real values. For a local run do not copy it as is, because its placeholder `DB_CONN_STRING`, `AWS_SES_*` (SES wins over Mailpit), `SYSTEM_TENANT_ID`, `SYSTEM_DEFAULT_PLAN_ID` and `NEXTAUTH_SECRET` would replace the local defaults; if you do, delete or blank those lines. Minimal local `.env`:

```bash
APP_SECRET=<openssl rand -hex 32>   # derives the session, health, realtime and other internal secrets
SYSTEM_OWNER_EMAIL=you@example.com  # first sign-in; owner of the system tenant
```

**Email.** Mailer transport rules (SES vs SMTP, TLS, `SMTP_URL` format) are in [`packages/mailer/README.md`](packages/mailer/README.md#transport-configuration-smtp_url-or-aws-ses). Summary:

-   Default locally: `SMTP_URL=smtp://mailpit:1025`, so every email lands in `http://localhost:8025`.
-   Real SMTP: set `SMTP_URL=smtp://user:pass@host:587` (or `smtps://...:465`) in `.env`.
-   AWS SES: when `AWS_SES_ACCESS_KEY_ID`, `AWS_SES_SECRET_ACCESS_KEY` and `AWS_SES_REGION` are all set they win over `SMTP_URL`.

**Database.** Locally the app uses the bundled Mongo (`mongodb://mongo:27017/?replicaSet=rs0`). To use an external MongoDB (Atlas, another host) set `DB_CONN_STRING` in `.env`; it wins over the bundled default and the bundled `mongo` container then goes unused.

**Data and volumes.** Local data lives in the named volumes `mongo-data` (database) and `uploads` (uploaded files, `/data/uploads`). `docker compose down` keeps them; **`docker compose down -v` deletes all local data**. Run `docker compose down -v` once when upgrading from an older checkout whose Mongo volume was initiated differently.

**Compass.** The bundled Mongo publishes no port. To inspect it, add `ports: ["127.0.0.1:27017:27017"]` to the `mongo` service in your local `docker-compose.override.yml` (loopback only: Mongo has no auth, never expose it on `0.0.0.0`). Connect with `mongodb://127.0.0.1:27017/?directConnection=true`: the replica-set member is advertised as `mongo:27017`, so a host client without `directConnection` times out.

**Servers.** Never run a bare `docker compose up` on a server checkout (it would load the local-only override and start an unauthenticated Mongo). Use `docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d`.

**Key Docker-specific variables:**

```bash
# MongoDB: only needed for an external database (bundled Mongo is the local default)
# DB_CONN_STRING=mongodb+srv://user:pass@cluster.example.mongodb.net
DB_NAME=local_db

# Redis (use service name - Docker internal DNS)
REDIS_HOST=redis
REDIS_PORT=6379

# Internal service communication
REALTIME_URL=http://realtime:4001

# External browser access
NEXT_PUBLIC_REALTIME_WS_URL=http://localhost:4001
NEXT_PUBLIC_API_URL=http://localhost:3000

# Realtime server security (one of the two is required)
APP_SECRET=<openssl rand -hex 32>  # already in the minimal .env; app and realtime derive the same WS_SECRET from it
WS_SECRET=                         # optional with APP_SECRET; when set: min 32 chars, shared by app and realtime, always wins
REALTIME_ALLOWED_ORIGINS=https://app.example.com   # optional comma list; defaults to NEXTAUTH_URL
REALTIME_SESSION_RECHECK_MS=60000   # optional; connected-session re-check interval (15000..3600000)
```

**Realtime server security:**

- `WS_SECRET` is optional when `APP_SECRET` is set: the app and the realtime server then derive the same value, so **both containers need the same `APP_SECRET`** (`docker-compose.yml` passes it to both). An explicit `WS_SECRET` always wins and is never overridden.
- The realtime server **refuses to start** when an explicit `WS_SECRET` is shorter than 32 characters (no fallback to `APP_SECRET`), when `WS_SECRET` is unset and `APP_SECRET` is set but rejected (the error names the reason, never the value), or when neither is set (also in local dev: set them in `apps/base-app/.env.local`). The check runs at server boot; `docker compose` no longer fails early on a missing `WS_SECRET`.
- Browser origins allowed to connect (HTTP CORS and the WebSocket `Origin` check) come from `REALTIME_ALLOWED_ORIGINS`, else `NEXTAUTH_URL`/`AUTH_URL`. Outside `NODE_ENV=development|local|test` the server refuses to start when none is set; in dev any origin is accepted with a warning.
- `POST /broadcast` is authenticated with `x-ws-secret` (constant-time compare), only accepts the events emitted by `broadcastRealtimeEvent` (`category:itemCreated|itemUpdated|itemDeleted|itemChanged`, `scope:refetch`) and 24-hex ObjectId tenant/user ids. It must only be reachable from the internal network: the published port (`WS_HOST_PORT`) is for browser sockets, so block `/broadcast` at your reverse proxy/firewall.
- The socket handshake validates `tenantId` as an ObjectId and calls the app's `/api/getUserTenantForSocket` with a 5s timeout. That route runs the full guard (session verified against `users`, so banned/deleted users are rejected; membership must be `status: "active"`). Each socket joins `tenant:<tenantId>`, `user:<userTenantId>` and `uid:<userId>`.
- `POST /disconnect` (same `x-ws-secret` auth, same internal-only rule as `/broadcast`) drops live sockets: body is exactly one of `{ userId }` (all sockets of the user: ban / deletion), `{ userTenantId }` (one membership: removed, deactivated, role changed) or `{ tenantId }` (every socket in `tenant:<id>`: tenant deleted), each a 24-hex ObjectId; anything else is 400, a missing/wrong secret 401. The app calls it through `disconnectRealtimeUser` (`@moix197/helpers`) from the post-commit `disconnectRealtimeUser` lifecycle hook on `users` (role change, delete), `userTenants` (role/status change, delete) and `tenants` (delete). Clients only come back through the authenticated handshake, which also refuses a membership whose tenant no longer exists. With `NEXT_PUBLIC_REALTIME_DRIVER=none` (Vercel), without `REALTIME_URL`, or with neither `WS_SECRET` nor a usable `APP_SECRET` the call is a no-op.
- Session re-check (backstop for a lost `/disconnect`, e.g. realtime restarting or the 3s call timing out, and for a handshake whose auth passed just before a ban committed): every connected membership is re-validated against the app every `REALTIME_SESSION_RECHECK_MS` (default `60000`, allowed `15000`..`3600000`, the server refuses to start otherwise; ±20% jitter) and once ~2s after connect (new connections are coalesced into batches). The realtime server POSTs `{ sessions: [{ userId, userTenantId, tenantId }] }` to the app's `POST /api/realtime/sessions` (`x-ws-secret`, constant-time compare, 401 when `WS_SECRET` is unset and not derivable from `APP_SECRET`; max 100 ObjectId-validated sessions per request, 2 requests in flight, one entry per membership however many tabs) and disconnects the memberships the app reports invalid: user banned/deleted, membership not `active` in that tenant (queried with `tenantId` + `status`), tenant deleted, or a system/tenant role the handshake would refuse (both apply `isRealtimeSessionAdmissible`, so a demotion is caught even when its `/disconnect` was lost). Passes and connect-time checks share one runner (never more than 2 requests in flight), and an invalid verdict requested before one of the membership's sockets reconnected is skipped and re-checked. Any non-200 answer, timeout (5s) or unreachable app is "no verdict": sockets are kept, one warning per pass is logged (then once per 10 failing passes, plus a recovery line) and the next tick retries, so an app outage never mass-disconnects. Load: about `ceil(memberships / 100)` requests per interval, each 3 indexed `$in` queries (`users._id`, `userTenants` by `tenantId`/`_id`/`status`, `tenants._id`); e.g. 10,000 connected memberships at 60s is ~100 requests/min. Not used in Vercel mode (no realtime server).
- Invalidated sessions: any API call by a banned/deleted/expired session gets HTTP 401 `{ err: true, message, code: "session_invalid" }`. In the dashboard, the shared fetch helpers (`getCall`/`postCall`, so `useDashboardData` too) then sign the user out to `/login` once (`SessionInvalidationListener`, `@moix197/auth`). Permission denials never carry the code and never sign out.

### Common Docker Commands

```bash
# Development
docker compose up              # Start and view logs
docker compose up -d           # Start in background
docker compose down            # Stop all services
docker compose logs -f app     # Follow app logs
docker compose logs -f realtime # Follow realtime logs

# Maintenance
docker compose build           # Rebuild after code changes
docker compose build --no-cache # Force complete rebuild
docker compose restart app     # Restart specific service
docker compose ps              # Check service status

# Troubleshooting
docker compose logs --tail=100 app  # View last 100 log lines
docker exec -it web-template-app sh # Access app container shell
docker compose down -v         # Stop and remove volumes
```

### Production Hardening (Phase 2)

#### Resource Limits

Each service has configured resource limits to prevent runaway processes and ensure system stability:

| Service                  | Memory Limit | Memory Reserved | CPU Limit | CPU Reserved |
| ------------------------ | ------------ | --------------- | --------- | ------------ |
| **App (Next.js)**        | 2GB          | 1GB             | 1.5 cores | 0.5 cores    |
| **Realtime (Socket.io)** | 1GB          | 512MB           | 1.0 core  | 0.5 cores    |
| **Redis**                | 512MB        | 256MB           | 0.5 cores | 0.25 cores   |

**Monitor resource usage:**

```bash
# View real-time resource consumption
docker stats

# Check memory limits are enforced
docker inspect web-template-app --format='{{.HostConfig.Memory}}'

# View all resource constraints
docker inspect web-template-app --format='{{json .HostConfig.Resources}}' | jq
```

#### Log Rotation

Logs are automatically rotated to prevent disk space exhaustion:

-   **Max size per file:** 10MB
-   **Files retained:** 5 (50MB total per service)
-   **Total across all services:** ~150MB maximum
-   **Compression:** Enabled for rotated logs (~70% space savings)

**View log configuration:**

```bash
docker inspect web-template-app --format='{{json .HostConfig.LogConfig}}' | jq
```

#### Health Monitoring

**Basic Health Checks (Fast Liveness):**

```bash
# App health (basic)
curl http://localhost:3000/api/health

# Realtime server health with metrics
curl http://localhost:4001/health
```

**Detailed Health Checks (Dependency Verification):**

```bash
# App health with MongoDB/Redis checks (requires HEALTH_SECRET)
curl -H "Authorization: Bearer $HEALTH_SECRET" http://localhost:3000/api/health/detailed

# Returns:
# {
#   "status": "healthy",
#   "timestamp": "2024-01-15T10:30:00.000Z",
#   "service": "base-app",
#   "mongodb": { "status": "healthy", "readyState": 1 },
#   "redis": { "status": "healthy", "ping": "PONG" }
# }
```

**Container Health Status:**

```bash
# Check all services health
docker compose ps

# Inspect specific service health
docker inspect web-template-app --format='{{.State.Health.Status}}'

# View health check logs
docker inspect web-template-app --format='{{range .State.Health.Log}}{{.Output}}{{end}}'
```

**Realtime Server Metrics:**

The enhanced health endpoint provides real-time metrics:

```bash
curl http://localhost:4001/health

# Returns:
# {
#   "ok": true,
#   "status": "healthy",
#   "timestamp": "2024-01-15T10:30:00.000Z",
#   "service": "realtime-server",
#   "metrics": {
#     "connectedClients": 15,
#     "uptime": 3600,
#     "memory": {
#       "heapUsed": "45MB",
#       "heapTotal": "67MB",
#       "rss": "123MB"
#     }
#   }
# }
```

#### Performance Monitoring

**Monitor container performance:**

```bash
# Real-time stats for all containers
docker stats

# Specific container stats
docker stats web-template-app

# Export stats to file
docker stats --no-stream > docker-stats.txt
```

**Check for resource throttling:**

```bash
# View container metrics
docker inspect web-template-app --format='{{json .State}}' | jq

# Check if container hit memory limit
docker inspect web-template-app --format='{{.State.OOMKilled}}'
```

#### Testing and Verification

After applying Phase 2 changes, verify everything is working correctly:

**Step 1: Restart Containers**

```bash
# Apply new configuration
docker compose restart

# Or full restart with logs
docker compose down
docker compose up -d
```

**Step 2: Verify All Services Are Healthy**

```bash
# Check service health status (wait 60-90 seconds for health checks)
docker compose ps

# All services should show "healthy" status

# Check individual health status
docker inspect web-template-app --format='Health: {{.State.Health.Status}}'
docker inspect web-template-realtime --format='Health: {{.State.Health.Status}}'
docker inspect web-template-redis --format='Health: {{.State.Health.Status}}'
```

**Step 3: Verify Resource Limits Are Enforced**

```bash
# View real-time resource consumption with limits
docker stats

# Expected output:
# NAME                   MEM USAGE / LIMIT     CPU %
# web-template-app       XXX MiB / 2GiB       X.XX%
# web-template-realtime  XXX MiB / 1GiB       X.XX%
# web-template-redis     XXX MiB / 512MiB     X.XX%
```

**Step 4: Verify Log Rotation Configuration**

```bash
# Check log driver and rotation settings
docker inspect web-template-app --format='LogDriver: {{.HostConfig.LogConfig.Type}}'
docker inspect web-template-app --format='MaxSize: {{index .HostConfig.LogConfig.Config "max-size"}}'
docker inspect web-template-app --format='MaxFile: {{index .HostConfig.LogConfig.Config "max-file"}}'

# Expected output:
# LogDriver: json-file
# MaxSize: 10m
# MaxFile: 5
```

**Step 5: Test Enhanced Health Endpoints**

```bash
# Basic health check
curl http://localhost:3000/api/health
# Expected: {"status":"healthy","timestamp":"...","service":"base-app"}

# Detailed health with dependency checks (requires HEALTH_SECRET)
curl -H "Authorization: Bearer $HEALTH_SECRET" http://localhost:3000/api/health/detailed
# Expected: MongoDB and Redis health status

# Realtime server with metrics
curl http://localhost:4001/health
# Expected: connectedClients, uptime, memory metrics
```

**Step 6: Test Application Functionality**

```bash
# Access application in browser
# Windows: start http://localhost:3000
# Mac: open http://localhost:3000
# Linux: xdg-open http://localhost:3000

# Verify:
# ✓ Login works
# ✓ WebSocket connections work (realtime updates)
# ✓ Database operations work (CRUD)
# ✓ Queue workers process jobs
```

**Troubleshooting Common Issues**

_Health check shows "unhealthy":_

```bash
# Check health check logs
docker inspect web-template-app --format='{{json .State.Health}}'

# View recent health check attempts
docker inspect web-template-app --format='{{range .State.Health.Log}}{{.Output}}{{end}}'

# Verify endpoints respond directly
curl http://localhost:3000/api/health

# Check container logs
docker compose logs app --tail=50
```

_IPv6 connection refused error:_

-   Health checks must use `127.0.0.1` instead of `localhost` in docker-compose.yml
-   Check: `grep "127.0.0.1" docker-compose.yml`

_Resource limits not showing in docker stats:_

-   Ensure Docker Compose version supports resource limits (v1.27+)
-   Check: `docker compose version`

_Container crashes or restarts:_

```bash
# Check if container hit memory limit (OOMKilled)
docker inspect web-template-app --format='OOMKilled: {{.State.OOMKilled}}'

# If true, increase memory limit in docker-compose.yml
```

**Phase 2 Success Checklist**

Phase 2 is successfully implemented when:

-   ✅ `docker compose ps` shows all services as "healthy"
-   ✅ `docker stats` displays memory limits (2GB, 1GB, 512MB)
-   ✅ `docker stats` displays CPU limits (1.5, 1.0, 0.5 cores)
-   ✅ `/api/health` returns 200 OK
-   ✅ `/api/health/detailed` returns MongoDB and Redis health
-   ✅ `/health` (realtime) returns metrics with connectedClients
-   ✅ Log rotation configured (max-size=10m, max-file=5)
-   ✅ Application functions identically to Phase 1
-   ✅ No "unhealthy" containers in docker compose ps

### Deployment to Staging/Production

**Step 1: Install Docker on Server (Ubuntu)**

```bash
# Update and install prerequisites
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg

# Add Docker's GPG key
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | \
  sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg

# Add Docker repository
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] \
  https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" | \
  sudo tee /etc/apt/sources.list.d/docker.list > /dev/null

# Install Docker
sudo apt-get update
sudo apt-get install -y docker-ce docker-ce-cli containerd.io \
  docker-buildx-plugin docker-compose-plugin

# Add user to docker group
sudo usermod -aG docker $USER
newgrp docker
```

**Step 2: Point the app at your MongoDB**

Servers use an external MongoDB (replica set required; the bundled Mongo is local-only). Set `DB_CONN_STRING` to its connection string in `.env` (step 3). Without it the compose default is `mongodb://host.docker.internal:27017`, a MongoDB on the server host itself; if you use that, the host MongoDB must be a replica set reachable at that address.

**Step 3: Deploy Application**

Staging runs the base file alone (`docker compose -f docker-compose.yml ...`); production runs both files (`-f docker-compose.yml -f docker-compose.prod.yml`). The commands below are the production form; for staging drop the second `-f`.

```bash
# Clone/pull latest code
git pull origin main  # or develop for staging

# Create .env with production credentials (compose reads .env)
cp .env.docker.example .env
nano .env  # Edit with actual values

# Build and start (prod override; never a bare `docker compose up` on a server)
docker compose -f docker-compose.yml -f docker-compose.prod.yml build
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d

# Check status
docker compose -f docker-compose.yml -f docker-compose.prod.yml ps
docker compose -f docker-compose.yml -f docker-compose.prod.yml logs -f
```

### GitHub Actions CI/CD

**CI Workflow** (`ci.yml`)

-   Runs on all pushes/PRs to `main` and `develop`
-   Validates: lint, build, test, security audit
-   Does NOT deploy - validation only
-   Runs typecheck, lint (`npm run lint`: turbo, every workspace), unit and integration tests, build, Vercel-mode build and `npm audit` (blocks on high/critical advisories in production dependencies), and the template boundary (`npm run check:template`)
-   Reusable (`workflow_call`): `deploy-staging.yml` and `deploy-production.yml` run it first (`needs: ci`) and only deploy if it passes
-   Node 22 (`.nvmrc`, `engines`, Dockerfiles, CI)
-   `deploy-production.yml` only runs from `main` and needs the typed confirmation `DEPLOY`. The check lives in the workflow file, so also restrict the `production` environment to `main` in the GitHub settings
-   Actions are pinned to commit SHAs with the version in a comment; Dependabot updates both

**GitHub repository/environment variables for deploys:** set `STAGING_URL` (staging environment) and `PRODUCTION_URL` (production environment), e.g. `https://app.example.com`. They populate the environment URL shown on deployments.

Every deploy rewrites the server's `.env`. Set these per environment (staging and production); when one is missing in GitHub the deploy keeps the value already in the server's `.env`, or leaves the line out and logs a warning, and never writes an empty value:

| Name | Kind | Value |
|---|---|---|
| `APP_SECRET` | secret | `openssl rand -hex 32`; never change it once live |
| `CRON_SECRET`, `HEALTH_SECRET` | secret | optional with `APP_SECRET` (derived from it) |
| `RATE_LIMIT_TRUSTED_PROXY` | variable | number of reverse proxies that append `X-Forwarded-For`, e.g. `1` |
| `APP_BIND_ADDRESS` | variable | `127.0.0.1` when the reverse proxy runs on the same host |
| `RATE_LIMIT_REQUIRE_CLIENT_IP` | variable | `true` to refuse to start without a known client IP; set it only after `RATE_LIMIT_TRUSTED_PROXY` |

**Future Enhancement:** Update deployment workflows to build and push Docker images to GitHub Container Registry (ghcr.io)

### Monitoring & Health Checks

**Built-in health endpoints:**

-   `http://localhost:3000/api/health` - Main app health
-   `http://localhost:4001/health` - Realtime server health

**Docker health checks:**

```bash
docker compose ps  # Shows health status (on a server add the -f files)
```

Containers automatically restart if health checks fail.

### Security Benefits

-   ✅ **Process isolation** - Compromised container can't access host
-   ✅ **Immutable infrastructure** - Clean deployments every time
-   ✅ **Easy rollback** - Redeploy previous image version
-   ✅ **Non-root containers** - All services run as non-root users
-   ✅ **Attack containment** - Limited blast radius for vulnerabilities

## 🐛 Troubleshooting

### Build Failures

-   **Issue**: `npm run build` fails
-   **Fix**: Run `npm run lint` (turbo: `eslint .` in every workspace) to identify errors
-   **Common causes**: TypeScript errors, missing imports, unused variables

### Missing Permissions

-   **Issue**: User can't access data or features
-   **Fix**: Update `roles/registry.ts` with required permissions
-   **Example**: `"tasks:read"`, `"projects:*"`, `"contacts:create"`

### Config Not Showing

-   **Issue**: New config doesn't appear in dashboard
-   **Fix**: Verify category name matches config name exactly
-   **Check**: Imported in `./src/data/config/configs.ts`

### Multi-Config Issues

-   **Issue**: Multiple configs for same model causing conflicts
-   **Fix**: Ensure `model` field points to correct collection
-   **Example**: `model: "projects"` for both event-projects and repair-projects

### Database Connection

-   **Issue**: Can't connect to MongoDB
-   **Fix**: Verify replica set is configured and running
-   **Check**: Connection string includes `?replicaSet=rs0`

### Payment Integration

-   **Issue**: PayPal/MercadoPago errors
-   **Fix**: Verify merchant account credentials are correct
-   **Check**: Environment has both `PAYMENT_ENCRYPTION_KEY` and `PAYMENT_ENCRYPTION_SALT` set, or neither with a usable `APP_SECRET` (one half alone fails)

## 📚 Example Industries

The shipped example is `services` (orders and visits, `packages/product/services/`). Others that fit:

-   **Workshops**: Repairs and appointments
-   **Consulting**: Project tracking
-   **Agencies**: Client management

Each industry gets tailored forms and workflows while sharing core functionality.

---

IMPORTANT NOTE:
the db for this needs to be set as a replica set, otherwise tis won't work because we're using transactions to avoid missing data.
in order to run the replica set the first tmie you need to :

1. goto C:\Program Files\MongoDB\Server\8.0\bin\config .
2. add replication: replSetName: "rs0" .
3. run mongosh (notice that for mongodb 8.0 it does not come included so install it).
4. run mongosh for the default connection string.
5. run this command: rs.initiate({ \_id: "rs0", members: [{ _id: 0, host: "localhost:27017" }] })

### Connect to mongo replica set in server,

1. Create a tunnel by running this command in a terminal: `ssh -L 27018:localhost:27017 <ssh-user>@<server-host> -N`
2. Then connect trough mongoDB compass witht the correct conneciton string.

---

## 🔍 Command Palette & Contextual Navigation

### Overview

The **Command Palette** (Cmd+K) provides instant access to related items based on your current page. It uses explicit relationship configuration to show parent items and siblings using cached data with no duplicate API calls.

### Quick Start

1. **Navigate to any detail page** (e.g., viewing a Task)
2. **Press `Cmd+K`** (Mac) or `Ctrl+K` (Windows)
3. **See related items**:
    - **Parent** - The parent item (e.g., Project)
    - **Siblings** - Other items with the same parent (e.g., other Tasks in the Project)
4. **Click any item** → Navigate instantly (data is already cached)
5. **Press `Esc`** → Close palette

### Configuration

The Command Palette uses a unified `commandPaletteConfig` that includes both navigation behavior and optional parent relationships.

**For items WITH a parent (e.g., Tasks):**

```typescript
// tasks.ts config
const tasksConfig = {
    data: {
        name: "tasks",
        singularName: "Task",
        pluralName: "Tasks",
    },

    // Unified Command Palette configuration
    commandPaletteConfig: {
        enabled: true, // Enable/disable (default: true)
        showParent: true, // Show parent item (default: true)
        showSiblings: true, // Show sibling items (default: true)
        maxSiblings: 5, // Limit siblings (default: 5)
        parentRelationship: {
            category: "projects", // Parent category name
            foreignKey: "projectId", // Field in task linking to parent
            parentKey: "_id", // Field in parent (default: "_id")
        },
    },

    forms: {
        update: {
            values: [
                {
                    name: "projectId",
                    type: "select",
                    options: "projects",
                },
            ],
        },
    },
};
```

**For items WITHOUT a parent (e.g., Projects):**

```typescript
// projects.ts config
const projectsConfig = {
    data: {
        name: "projects",
        singularName: "Project",
        pluralName: "Projects",
    },

    // Show siblings only (no parent)
    commandPaletteConfig: {
        enabled: true,
        showSiblings: true,
        maxSiblings: 5,
        // No parentRelationship = shows all other Projects as siblings
    },
};
```

### How It Works

**For items WITH a parent (e.g., Tasks):**

1. **Parent Relationship Defined** - Config includes `parentRelationship`
2. **Foreign Key Lookup** - System reads foreign key from item (e.g., `task.projectId`)
3. **Fetch Parent** - Uses `getAllItems(parentCategory, { [parentKey]: foreignKeyValue })`
4. **Fetch Siblings** - Uses `getAllItems(currentCategory, { [foreignKey]: foreignKeyValue })`
5. **Cache Usage** - All queries leverage DashboardDataContext cache (no duplicate API calls)

**Result**: Task palette shows **Parent Project** + **Sibling Tasks** (same projectId)

**For items WITHOUT a parent (e.g., Projects):**

1. **No Parent Relationship** - Config omits `parentRelationship`
2. **Fetch All Siblings** - Uses `getAllItems(currentCategory)` to get all items
3. **Filter Current** - Removes current item from list
4. **Apply Limit** - Shows up to `maxSiblings` items (default: 5)

**Result**: Project palette shows **Sibling Projects** (all other projects, limited by maxSiblings)

### Configuration Options

All Command Palette behavior is configured through a single `commandPaletteConfig` object:

```typescript
commandPaletteConfig: {
    // Navigation Behavior
    enabled?: boolean;           // Enable/disable (default: true)
    showParent?: boolean;        // Show parent item (default: true)
    showSiblings?: boolean;      // Show sibling items (default: true)
    maxSiblings?: number;        // Limit siblings (default: 5)

    // Optional: Parent Relationship
    parentRelationship?: {
        category: string;        // Parent category name (e.g., "projects")
        foreignKey: string;      // Field in current item linking to parent
        parentKey?: string;      // Field in parent to match (default: "_id")
    }
}
```

**Defaults (if not specified):**

-   `enabled: true` - Command Palette enabled for category
-   `showParent: true` - Shows parent if `parentRelationship` exists
-   `showSiblings: true` - Shows siblings (contextual or all items)
-   `maxSiblings: 5` - Limits sibling count
-   `parentRelationship: undefined` - No parent (shows all siblings)

### Examples

**Example 1: Task → Project (Parent + Siblings)**

```typescript
// User viewing: Task "Design Header"
// Command Palette shows:
// ┌─────────────────────────────────┐
// │ 🔗 Related to "Task: Design Header" │
// ├─────────────────────────────────┤
// │ 📁 PARENT                       │
// │ Project ABC                     │
// │                                 │
// │ ↔️ SIBLINGS (4)                 │
// │ Task - Build Footer             │
// │ Task - Add Navigation           │
// │ Task - Design Hero Section      │
// │ Task - Setup Database           │
// └─────────────────────────────────┘
```

**Example 2: Project → Siblings Only (No Parent)**

```typescript
// User viewing: Project "Website Redesign"
// Command Palette shows:
// ┌─────────────────────────────────┐
// │ 🔗 Related to "Project: Website Redesign" │
// ├─────────────────────────────────┤
// │ ↔️ SIBLINGS (5)                 │
// │ Project - Mobile App            │
// │ Project - Branding Update       │
// │ Project - E-commerce Platform   │
// │ Project - Marketing Campaign    │
// │ Project - SEO Optimization      │
// └─────────────────────────────────┘
```

**Example 3: Invoice → Contact (Parent Only)**

```typescript
// User viewing: Invoice #1234
// Command Palette shows:
// ┌─────────────────────────────────┐
// │ 🔗 Related to "Invoice #1234"   │
// ├─────────────────────────────────┤
// │ 📁 PARENT                       │
// │ Contact - John Smith            │
// └─────────────────────────────────┘
```

**Example 4: Custom Configuration**

```typescript
// tasks.ts - Limit siblings to 3
const tasksConfig = {
    data: { name: "tasks" },

    // Unified configuration
    commandPaletteConfig: {
        enabled: true,
        showParent: true,
        showSiblings: true,
        maxSiblings: 3, // Only show 3 siblings
        parentRelationship: {
            category: "projects",
            foreignKey: "projectId",
            parentKey: "_id",
        },
    },

    forms: {
        update: {
            values: [
                {
                    name: "projectId",
                    type: "select",
                    options: "projects",
                },
            ],
        },
    },
};
```

### Keyboard Shortcuts

| Shortcut           | Action               |
| ------------------ | -------------------- |
| `Cmd+K` / `Ctrl+K` | Open Command Palette |
| `Esc`              | Close palette        |
| `Click item`       | Navigate to item     |

### Performance

**Zero API Calls** - The Command Palette uses `getAllItems()` from DashboardDataContext, which:

-   Checks cache first (instant if data exists)
-   Only fetches if not cached
-   Shares cache with rest of dashboard
-   Updates via WebSocket automatically

**Result**: Instant navigation with always-fresh data.

### Troubleshooting

**Problem: No related items showing (for items WITH parent)**

**Solution**:

1. **Add `commandPaletteConfig` with `parentRelationship`**:

```typescript
commandPaletteConfig: {
    enabled: true,
    showParent: true,
    showSiblings: true,
    parentRelationship: {
        category: "projects",      // Parent category name
        foreignKey: "projectId",   // Field in current item
        parentKey: "_id"           // Field in parent (optional)
    }
}
```

2. Verify the current item has data in the foreign key field (e.g., `task.projectId` exists)
3. Ensure the parent category exists in config (e.g., "projects")
4. Check console logs for debugging info (search for `[useRelatedItems]`)

**Problem: No siblings showing (for items WITHOUT parent)**

**Solution**: Add `commandPaletteConfig` to enable siblings:

```typescript
commandPaletteConfig: {
    enabled: true,
    showSiblings: true,
    maxSiblings: 5
    // No parentRelationship = shows all items in category
}
```

**Problem: Wrong parent category**

**Solution**: Update the `parentRelationship.category` field:

```typescript
commandPaletteConfig: {
    parentRelationship: {
        category: "correct-parent-category",  // ← Fix category name
        foreignKey: "parentId"
    }
}
```

**Problem: Too many/few siblings showing**

**Solution**: Adjust `maxSiblings`:

```typescript
commandPaletteConfig: {
    maxSiblings: 10; // Show up to 10 siblings
}
```

**Problem: Parent not found**

**Solution**: Verify `parentKey` matches the field in parent collection:

```typescript
commandPaletteConfig: {
    parentRelationship: {
        category: "projects",
        foreignKey: "projectId",
        parentKey: "_id"  // Must match field in projects collection
    }
}
```

### Future Enhancements

**Phase 2: History Browser** (Coming Soon)

-   Recent pages visited (localStorage)
-   Time-based grouping (Today, Yesterday, This Week)
-   Quick navigation back to previous work

**Phase 3: Quick Actions** (Coming Soon)

-   Config-defined actions (e.g., "New Task in this Project")
-   Direct creation without leaving current page
-   Bulk operations

**Phase 4: Context Bar** (Coming Soon)

-   Alternative to traditional breadcrumbs
-   Visual parent/sibling browsing
-   Inline without modal

### Technical Details

**Location**:

-   Hook: `packages/base-ui/src/hooks/useRelatedItems.ts`
-   Component: `packages/base-ui/src/components/navigation/CommandPalette.tsx`
-   Integration: `apps/base-app/src/app/dashboard/[tenantSlug]/layout.tsx`

**Dependencies**:

-   `DashboardDataContext` - For `getAllItems()` and `config`
-   `GenericModal` - Reused modal component
-   `useKeyboardShortcut` - Generic keyboard listener hook

**How Relationships Work**:

**Scenario 1: Items WITH parent (e.g., Task → Project)**

1. Reads `commandPaletteConfig.parentRelationship` from category config
2. Gets foreign key value from current item (e.g., `task.projectId`)
3. Handles both object references and string IDs automatically
4. Uses `getAllItems(parentCategory, { [parentKey]: parentId })` to fetch parent
5. Uses `getAllItems(currentCategory, { [foreignKey]: parentId })` to fetch siblings (same parent)
6. All queries use existing cache, no duplicate fetches

**Scenario 2: Items WITHOUT parent (e.g., Project)**

1. No `parentRelationship` in config
2. Uses `getAllItems(currentCategory)` to fetch all items in category
3. Filters out current item
4. Limits to `maxSiblings` (default: 5)
5. All queries use existing cache

**Example Flow for Task → Project (WITH parent)**:

```typescript
// 1. Config defines relationship
commandPaletteConfig: {
    parentRelationship: {
        category: "projects",
        foreignKey: "projectId",
        parentKey: "_id"
    }
}

// 2. Hook reads foreign key from current task
const parentId = task.projectId; // e.g., "proj_123"

// 3. Fetch parent project
const parentItems = await getAllItems("projects", { _id: "proj_123" });

// 4. Fetch sibling tasks (same projectId)
const siblings = await getAllItems("tasks", { projectId: "proj_123" });
```

**Example Flow for Project (WITHOUT parent)**:

```typescript
// 1. Config has no parentRelationship
commandPaletteConfig: {
    enabled: true,
    showSiblings: true,
    maxSiblings: 5
}

// 2. Fetch all projects
const allProjects = await getAllItems("projects");

// 3. Filter and limit
const siblings = allProjects
    .filter(p => p._id !== currentProject._id)
    .slice(0, 5);
```

---

## Operations / On-call Notes

### Notification dedup: MongoDB error 11000 is expected

The `Notification` model declares a unique index on `{ recipientId: 1, deduplicationKey: 1 }` that covers only notifications with a `deduplicationKey`. When a notification insert fails with MongoDB error code **11000** on the `recipientId_1_deduplicationKey_1` index, treat it as **"already sent"** (idempotent worker retry). Do **not** surface it as an application error and do **not** page on-call — this is the expected behavior of the notification dedup guard.

### Operator billing actions (fixing platform billing by hand)

Platform subscriptions, invoices, checkout sessions and transactions are **not editable** through the generic CRUD routes, and a platform subscription activates only on a verified payment. Billing problems are corrected through audited operator routes instead. **Only the system owner** may call them: `users.role = "owner"` **and** an active `owner` membership of the SYSTEM tenant (`requireUserWithRole`, DB-verified per request). The dashboard page **Billing operations** (`/dashboard/<system-slug>/billing-admin`, nav: System admin > Billing operations) exposes every action below with client-side validation mirroring the server, a confirm step and the tenant audit trail; it is rendered only for the system owner (server layout runs the same `requireBillingOperator` check as the routes, others get a 404), and the routes stay the real enforcement. You can still call the routes directly from an authenticated owner session (same cookies as the dashboard).

Page flow: search a tenant (name, slug or id) → the page loads that tenant's status, its platform subscriptions (period end, `cancelAt`, comp/trial markers, provider, and a red marker when its subscription id is missing or its cancellation keeps failing) and its platform invoices (paged, newest first, with paid/refunded dates and the linked subscription) → select a row and an action. `expectedStatus` (and, for `refund-invoice` with `endSubscription`, the linked subscription's `expectedSubscriptionStatus`) is pre-filled from the loaded state; the server compare-and-set stays the enforcement, so a stale page gets `applied: false` and the page reloads.

Operator reads (same guard as the actions, GET only, not audited: the audit log records changes):

- `GET /api/admin/billing/tenants?q=<text>`: `q` 2–100 chars; matches name (case-insensitive substring), slug (prefix) or id (exact, or a hex prefix of ≥ 4 chars), regex input escaped; max 20 results sorted by name; returns `{ value: [{ _id, name, slug, status, industry, createdAt }] }`.
- `GET /api/admin/billing/tenant-overview?tenantId=<24-hex>&_limit=20&_offset=0`: `_limit` 1–50, `_offset` ≤ 5000 (invoice page). Returns `{ tenant, subscriptions, invoices: { value, hasMore, limit, offset } }`. Only that tenant's PLATFORM billing: subscriptions `{ tenantId: SYSTEM, parentModel: "Tenant", parent_id: tenantId }` (max 50) and invoices `{ tenantId: SYSTEM, payerCustomerId: tenantId }`, never the tenant's own customer invoices. Fields are whitelisted (no payment methods, provider payloads, credentials or `meta`); see `packages/payments/README.md` → "Operator reads".

Every action needs a non-empty `reason` and the target's current status as `expectedStatus`. It is a compare-and-set: if the target is no longer in that status the response is `200` with `result.applied: false` and nothing is written, so retrying or double-submitting is safe. The change and its `auditLogs` record(s) are written in one transaction. Response: `{ err: false, result: { applied, action, targetId, status, auditLogIds }, message }`; errors are `{ err: true, message }`.

`POST /api/admin/billing/actions/<action>`:

```jsonc
// Comp (activate/extend without payment) until a date
// action: comp-subscription
{ "subscriptionId": "<24-hex>", "expectedStatus": "pending_activation", "periodEnd": "2027-03-01T00:00:00Z", "reason": "Partner deal, ticket #812" }

// Offline payment (bank transfer): creates an audited "manual" transaction; activation then runs as for a provider payment
// action: mark-invoice-paid
{ "invoiceId": "<24-hex>", "expectedStatus": "pending", "amount": 49, "currency": "USD", "externalReference": "BANK-TRX-2026-1207-77", "reason": "Wire received 2026-12-06" }

// Void an unpaid/pending/failed invoice
// action: void-invoice
{ "invoiceId": "<24-hex>", "expectedStatus": "pending", "reason": "Duplicate invoice" }

// Cancel a subscription now: cancels at PayPal/MercadoPago first (provider failure or a lost provider id = nothing changed; never had one = skipped)
// action: cancel-subscription
{ "subscriptionId": "<24-hex>", "expectedStatus": "active", "reason": "Customer requested cancellation" }

// Record a refund made outside the app (no provider call); optionally end the subscription too
// action: refund-invoice
{ "invoiceId": "<24-hex>", "expectedStatus": "paid", "endSubscription": true, "expectedSubscriptionStatus": "active", "reason": "Refunded via PayPal dashboard, case PP-123" }

// Unfreeze a tenant paused/deactivated for billing (refused unless its active platform subscription is on a paid plan:
// comp the subscription or record its payment instead)
// action: reactivate-tenant
{ "tenantId": "<24-hex>", "expectedStatus": "paused", "reason": "Paid offline, see invoice 1042" }
```

Example: `curl -X POST "$APP_URL/api/admin/billing/actions/void-invoice" -H "Content-Type: application/json" -b "<owner session cookie>" -d '{"invoiceId":"…","expectedStatus":"pending","reason":"Duplicate invoice"}'`.

Audit retention: `AUDIT_LOG_RETENTION_DAYS` (default 2555 ≈ 7 years, TTL index; invalid values fall back to the default with a warning). Changing it on an existing deployment requires updating the TTL index: see `packages/db/README.md` → "Audit log retention".

Audit trail: `GET /api/admin/billing/audit-log?targetTenantId=<id>&targetId=<id>&action=billing.invoice.void&from=<iso>&to=<iso>&_limit=25&_offset=0` (system owner only, newest first, `_limit` ≤ 100, returns `{ value, hasMore, limit, offset }`). Action keys: `billing.subscription.comp`, `billing.subscription.cancel`, `billing.invoice.mark_paid_manual`, `billing.invoice.void`, `billing.invoice.refund`, `billing.tenant.reactivate`.

`confirm-provider-cancelled` (`subscriptionId`, `expectedStatus`, `reason`) records that you checked, and cancelled if needed, the subscription in the provider's own dashboard; it is the way forward for a subscription whose provider id is lost.

Notes: a comp ends by itself at `periodEnd` (cancel-expired job; a later real payment or a new comp replaces it); marking a renewal invoice of an active subscription paid advances its period by one interval; refunds never move money at the provider; `cancel-subscription` and `refund-invoice` with `endSubscription` make the workspace read-only (tenant `paused`) unless another active paid plan remains; `reactivate-tenant` doesn't change the subscription and is refused unless the tenant's active platform subscription is on a paid plan (an unpaid tenant is unpaused by `comp-subscription` or `mark-invoice-paid`, which also reactivates a suspended subscription); tenant owners can switch their workspace `active ↔ inactive` but never leave or enter `paused` (the billing freeze). Details: `packages/payments/README.md` → "Operator billing actions".

---

**Built with ❤️ using Next.js, TypeScript, and MongoDB**
