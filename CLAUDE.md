# CLAUDE.md - Project Context for Claude Code

## Project Overview

**Base Template Monorepo** - A data-driven Next.js monorepo template with auto-generated CRUD operations, forms, and UI components.

## Naming Conventions - CRITICAL ⚠️

### User vs UserTenant

**ALWAYS use consistent naming:**

**`user` / `userId`** = System-level user (from `users` collection)

-   Example: `userToken.id`, `session.user.id`
-   Used for: Authentication, system-wide operations

**`userTenant` / `userTenantId`** = Tenant-specific user record (from `userTenants` collection)

-   Example: `userTenant._id`, `currentUserTenant?.[0]?._id`
-   Used for: Tenant-scoped data, permissions, roles, filters

**Why this matters:**

-   Using `userId` when you mean `userTenantId` will cause data scoping issues and security problems
-   Each tenant membership creates a `userTenant` record with tenant-specific role/status

**Common pattern:**

```typescript
const { session } = useContext(UserSessionDataContext);
const { activeTenant } = useTenantData();
const [currentUserTenant, setCurrentUserTenant] = useState<any>(null);

useDashboardData(
    "userTenants",
    setCurrentUserTenant,
    false,
    session?.user?.id && activeTenant?._id
        ? { userId: session.user.id, tenantId: activeTenant._id }
        : null
);

const userTenantId = currentUserTenant?.[0]?._id; // ← Use for tenant-scoped data
```

## Quick Reference - Read This First

### Before Writing ANY Code

1. ✅ **Use `useDashboardData` hook** - NEVER use raw fetch for dashboard data
2. ✅ **Check `@moix197/helpers`** - Reuse existing utility functions BEFORE writing new ones
3. ✅ **Use existing hooks** - `addValue`, `newItem`, `updateItem` only
4. ✅ **Validate everything** - Always use `validateValuesFromDataModelAndReturnOnlyValidOnes`
5. ✅ **Keep routes clean** - Put logic in hooks and helpers
6. ✅ **Use config-driven patterns** - Make components generic via config, never hardcode
7. ❌ **Never hardcode** - Use config properties and `getByPath` for field access
8. ❌ **Never trust frontend** - Always validate on backend

### CRITICAL: requireUserWithRole Authentication Pattern

**ALWAYS use the complete pattern** - Missing parameters cause auth failures and security issues.

**Standard Pattern:**

```typescript
const { userToken, userTenant } = await requireUserWithRole({
    req, // REQUIRED: Request object
    allowedSystemRoles: ["owner", "user"], // REQUIRED: System-level roles
    requiredPermissions: [`${category}:create`], // REQUIRED: Granular permissions
    models: basicModels, // REQUIRED: Model registry
    action: "create", // REQUIRED: Action type
    category: "userTenants", // REQUIRED: Always "userTenants"
    data: { tenantId: activeTenantId }, // OPTIONAL: Additional filters
    secret: process.env.NEXTAUTH_SECRET!, // REQUIRED: JWT secret
    populate: { path: "tenantId" }, // REQUIRED: Populate tenant data
});
```

**Real Examples from Codebase:**

```typescript
// CREATE route - /api/create/route.ts
const { userToken, userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner", "user", "viewer"],
    requiredPermissions:
        body?.category == "tenants" ? [] : [`${body?.category}:create`],
    models: basicModels,
    action: "create",
    category: "userTenants",
    data: { tenantId: activeTenantId },
    secret: process.env.NEXTAUTH_SECRET!,
    populate: { path: "tenantId" },
});

// UPDATE route - /api/update/route.ts
const { userTenant, userToken } = await requireUserWithRole({
    req,
    action: "update",
    allowedSystemRoles: ["owner", "user"],
    requiredPermissions: [`${body.category}:update`],
    category: "userTenants",
    data: { tenantId: body?.activeTenant?._id },
    populate: { path: "tenantId" },
});

// PDF extraction route - /api/pdf/extract-and-update/route.ts
const { userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner", "user"],
    requiredPermissions: [`${category}:update`],
    models: basicModels,
    action: "update",
    category: "userTenants",
    secret: process.env.NEXTAUTH_SECRET!,
    populate: { path: "tenantId" },
});
```

**Common Mistakes to Avoid:**

```typescript
// ❌ BAD - Missing secret
const { userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner"],
    // Missing secret parameter!
});

// ❌ BAD - Missing populate
const { userTenant } = await requireUserWithRole({
    req,
    secret: process.env.NEXTAUTH_SECRET!,
    // Missing populate - userTenant.tenantId won't have industry!
});

// ❌ BAD - Missing granular permissions
const { userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner", "user"],
    // Missing requiredPermissions - no category-level check!
});

// ❌ BAD - Wrong category
const { userTenant } = await requireUserWithRole({
    req,
    category: "projects", // ❌ Should ALWAYS be "userTenants"
});

// ✅ GOOD - Complete pattern
const { userToken, userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner", "user"],
    requiredPermissions: [`${category}:update`],
    models: basicModels,
    action: "update",
    category: "userTenants",
    secret: process.env.NEXTAUTH_SECRET!,
    populate: { path: "tenantId" },
});
```

**Parameter Reference:**

| Parameter             | Type           | Required    | Purpose                                       |
| --------------------- | -------------- | ----------- | --------------------------------------------- |
| `req`                 | Request        | ✅ Yes      | The Next.js request object                    |
| `allowedSystemRoles`  | string[]       | ✅ Yes      | System-level roles (owner, user, viewer)      |
| `requiredPermissions` | string[]       | ✅ Yes      | Granular permissions like `projects:create`   |
| `models`              | ModelsRegistry | ✅ Yes      | basicModels for database access               |
| `action`              | string         | ✅ Yes      | Action type: create, update, delete, read     |
| `category`            | string         | ✅ Yes      | Always "userTenants" for user lookup          |
| `secret`              | string         | ✅ Yes      | process.env.NEXTAUTH_SECRET!                  |
| `populate`            | object         | ✅ Yes      | `{ path: "tenantId" }` to get industry        |
| `data`                | object         | ⚠️ Optional | Additional filters like `{ tenantId: "..." }` |

**Why This Matters:**

-   Missing `populate` → Can't access `userTenant.tenantId.industry` for configs
-   Missing `secret` → JWT verification fails silently
-   Missing `requiredPermissions` → Category-level access not checked
-   Wrong `category` → Looks up wrong collection

**Rule:** ALWAYS use the complete pattern. Copy from create/update routes as template.

### CRITICAL: Always Reuse Helpers Package

**BEFORE writing ANY utility function, check `@moix197/helpers` first!**

This package contains battle-tested utilities for common operations. Using these ensures consistency and prevents bugs.

**Most Common Helpers:**

```typescript
import {
    getByPath, // Get nested values: getByPath(obj, "user.email")
    setNestedValue, // Set nested values: setNestedValue(obj, "user.email", "test@example.com")
    interpolateString, // Replace {field} with values: interpolateString("Hello {name}", data)
    runConfigActions, // Execute lifecycle hooks
    slugify, // URL-safe slugs: slugify("Hello World") → "hello-world"
    flattenUpdateObject, // Flatten for MongoDB updates
} from "@moix197/helpers";
```

**Examples:**

```typescript
// ❌ BAD - Hardcoded field access
const planId = currentSubscription?.planId?._id || currentSubscription?.planId;

// ✅ GOOD - Generic with helper
const planId = getByPath(currentSubscription, componentProps.currentItemField);

// ❌ BAD - Manual nested access
const email = user && user.profile && user.profile.email;

// ✅ GOOD - Using helper
const email = getByPath(user, "profile.email");
```

**Rule:** If you need to access nested data, manipulate strings, or perform common data operations, check `@moix197/helpers` FIRST.

### CRITICAL: System Data Pattern (system.X)

**NEVER use `fetch()` for dashboard data!** Use the `useDashboardData` hook with category strings.

The system supports **dot notation** for accessing nested data categories (e.g., `system.plans`, `admin.features`).

**How it works:**

1. **In configs** - Use string instead of array for dynamic data:

```typescript
// Static options (hardcoded array)
{
    name: "currency",
    type: "select",
    options: [
        { value: "usd", name: "USD" },
        { value: "eur", name: "EUR" }
    ]
}

// Dynamic options (from context with caching)
{
    name: "planId",
    type: "select",
    options: "system.plans"  // ← String pattern
}
```

2. **In components** - Use `useDashboardData` hook:

```typescript
import { useDashboardData } from "@moix197/dashboard";

// Fetch system-level plans
const [plans, setPlans] = useState<any>(null);
useDashboardData("system.plans", setPlans, false);

// Fetch tenant-level data with filters
const [merchantAccounts, setMerchantAccounts] = useState<any>(null);
useDashboardData("merchantAccounts", setMerchantAccounts, false, null, {
    provider: "paypal",
    status: "connected",
});
```

**Benefits:**

-   ✅ Automatic caching (no duplicate API calls)
-   ✅ Real-time updates via websockets
-   ✅ Consistent data management
-   ✅ Dot notation support: `system.plans`, `admin.users`, etc.

**Pattern Detection:**

-   When `options` is a **string**, it's treated as a category → fetches from context
-   When `options` is an **array**, it's used directly as static options

**Common Categories:**

**System-Level (Global) - Use `system.` prefix:**

-   `system.plans` - Platform subscription plans (what tenants can subscribe to)
-   `system.merchantAccounts` - Platform payment processors (how tenants pay the platform)
-   `system.users` - All platform users across all tenants

**Tenant-Scoped (Filtered) - NO prefix:**

-   `plans` - Tenant's own plans (what their customers can buy)
-   `merchantAccounts` - Tenant's payment processors (how their customers pay them)
-   `userTenants` - User memberships within the current tenant

**Real-World Example:**

```typescript
// Tenant upgrading THEIR subscription to the platform
{
    optionsCategory: "system.plans",              // Platform's subscription tiers
    extraDataCategory: "system.merchantAccounts", // Platform's payment processors
}

// Tenant's customer buying from the tenant
{
    optionsCategory: "plans",              // Tenant's product plans
    extraDataCategory: "merchantAccounts", // Tenant's payment processors
}
```

**Rule:**

-   `system.X` = **Global data** (not filtered by tenant)
-   `X` = **Tenant-scoped data** (filtered by current tenant)
-   ALWAYS use `useDashboardData` for dashboard data. NEVER use `fetch()`, `axios`, or direct API calls.

### Generic Component Design Pattern

**Make components reusable via config, not hardcoding.**

When building components that work with data, use configuration properties and helpers to make them generic.

**❌ BAD - Hardcoded:**

```typescript
function SubscriptionUpgradeComponent({ subscriptions }: Props) {
    const [plans, setPlans] = useState([]);

    // Hardcoded to subscriptions
    const currentPlanId = subscriptions?.[0]?.planId?._id;

    // Hardcoded fetch
    useEffect(() => {
        fetch("/api/plans")
            .then((r) => r.json())
            .then(setPlans);
    }, []);

    // Only works for subscription upgrades
    return <SelectionGrid items={plans} currentItemId={currentPlanId} />;
}
```

**✅ GOOD - Generic:**

```typescript
function SelectionGridWrapper({ relatedItemData, relatedItem }: Props) {
    const componentProps = relatedItem.componentProps || {};
    const [options, setOptions] = useState<any>(null);

    // Generic field access via config
    const currentItemId = componentProps.currentItemField
        ? getByPath(relatedItemData?.[0], componentProps.currentItemField)
        : null;

    // Generic data fetching via config
    useDashboardData(componentProps.optionsCategory || "", setOptions, false);

    // Works for ANY selection scenario
    return <SelectionGrid items={options} currentItemId={currentItemId} />;
}
```

**Config Example:**

```typescript
{
    name: "subscriptions",
    customComponent: "SelectionGrid",
    componentProps: {
        currentItemField: "planId",           // Generic field path
        optionsCategory: "system.plans",      // Dynamic data source
        extraDataCategory: "merchantAccounts",
        extraDataFilters: { status: "connected" },
        displayConfig: { titleField: "name", priceField: "totalPrice" },
        actionConfig: { endpoint: "/api/payments/upgrade", actionLabel: "Upgrade" }
    }
}
```

**Key Principles:**

1. **Use `getByPath`** for accessing fields from config
2. **Use `useDashboardData`** for fetching data from config
3. **Accept config props** instead of hardcoding values
4. **Think reusability** - Could this work for other use cases?
5. **Presentation components stay pure** - No business logic, redirects, or side effects

### CRITICAL: Presentation Components - No Business Logic

**Generic UI components (like SelectionGrid) should ONLY handle presentation.** Never add business logic, redirects, or complex side effects.

**❌ BAD - Business logic in component:**

```typescript
// SelectionGrid component
async function handleSuccess(result: any) {
    showNotification(result);

    // ❌ DON'T DO THIS - redirect logic in UI component
    if (actionConfig.redirectOnSuccess && result.data?.approvalUrl) {
        const link = document.createElement("a"); // ❌ DOM manipulation in React
        link.href = result.data.approvalUrl;
        link.target = "_blank";
        link.click();
    }
}
```

**✅ GOOD - Let caller handle business logic:**

```typescript
// SelectionGrid component
async function handleSuccess(result: any) {
    showNotification(result);

    // ✅ Just call the callback, let caller decide what to do
    if (actionConfig.onSuccess) {
        actionConfig.onSuccess(result);
    }
}

// Caller handles business logic
<SelectionGrid
    actionConfig={{
        onSuccess: (result) => {
            // Caller handles redirect if needed
            if (result.data?.approvalUrl) {
                window.open(result.data.approvalUrl, "_blank");
            }
            // Or use Next.js router for internal navigation
            // router.push('/dashboard/success');
        },
    }}
/>;
```

**Why This Matters:**

1. **Separation of concerns** - UI components render, business logic lives elsewhere
2. **Reusability** - Component works for ALL use cases, not just one
3. **Next.js compatibility** - No DOM manipulation, use router properly
4. **Testability** - Easy to test pure presentation logic

**Rules for Generic Components:**

-   ✅ Accept callbacks (`onSuccess`, `onError`, `onChange`)
-   ✅ Call callbacks with data, let caller decide what to do
-   ✅ Handle UI state (loading, errors, validation)
-   ✅ Use config for all display/behavior variations
-   ❌ NO redirects (`window.location`, `router.push`, `document.createElement`)
-   ❌ NO complex business logic (calculations, data transformations)
-   ❌ NO API calls (except through props like `endpoint`)
-   ❌ NO DOM manipulation (`document.createElement`, jQuery, etc.)

**Common Pattern:**

```typescript
// Generic component provides hooks
<GenericComponent
    onSuccess={(result) => {
        // Caller handles business logic
        if (result.redirect) {
            window.open(result.redirect, "_blank");
        }
    }}
    onError={(error) => {
        // Caller handles errors
        logToSentry(error);
    }}
/>
```

### Most Common Hook Pattern

```typescript
beforeNew: [
    {
        type: "addValue",
        staticValues: { status: "pending" },
        userValues: { createdBy: "userTenant._id" },
        fromDbValues: [
            {
                name: "projects", // or "{scope}" for dynamic
                dynamicData: [{ key: "_id", value: "projectId" }],
                valuesToUse: [{ key: "title", value: "title" }],
            },
        ],
    },
];
```

## Specialized Claude Code Agents

6 specialized agents understand specific parts of the codebase:

| Problem                      | Agent                          |
| ---------------------------- | ------------------------------ |
| Permission/visibility issues | `security-flow-expert`         |
| Hook not running             | `lifecycle-hooks-architect`    |
| Access not propagating       | `access-mirroring-specialist`  |
| Config not working           | `data-config-master`           |
| Validation bypasses          | `validation-security-guardian` |
| Payment integration          | `payment-security-expert`      |

**Full documentation**: `.claude/agents/AGENTS.md`

## Architecture

### Core Technologies

-   **Framework**: Next.js 15.2.4 + TypeScript 5 + Turborepo
-   **UI**: Tailwind CSS 4.0 + Flowbite React
-   **Database**: MongoDB with Mongoose
-   **Auth**: Google OAuth + role-based permissions

### Key Packages

-   `@moix197/auth` - Authentication
-   `@moix197/dashboard` - Dashboard UI
-   `@moix197/db` - Database CRUD
-   `@moix197/validation` - Form validation
-   `@moix197/helpers` - Shared utilities
-   `@moix197/payments` - Payment integrations
-   `@moix197/base-ui` - UI components

## Data-Driven Architecture

Define configs in `./src/data/config/` and the system auto-generates:

-   Database models, API endpoints, UI forms, validation, CRUD operations

### Multi-Config Single-Model

Multiple configs can share the same database collection:

```typescript
const weddingPlannerProjects = {
    data: { name: "wedding-planner-projects", model: "projects" },
    beforeNew: [{ staticValues: { industry: "wedding_planning" } }],
};

const videographyProjects = {
    data: { name: "videography-projects", model: "projects" },
    beforeNew: [{ staticValues: { industry: "wedding_videography" } }],
};
```

### Config Structure

```typescript
const exampleConfig = {
    data: {
        name: "category_name",
        model: "database_collection", // Optional: override DB collection
        singularName: "Item",
        pluralName: "Items",
    },
    forms: {
        create: [
            /* form fields */
        ],
        update: {
            values: [
                /* update fields */
            ],
        },
    },
    beforeNew: [
        /* lifecycle hooks */
    ],
    afterNew: [
        /* lifecycle hooks */
    ],
    postCreationBehavior: {
        // Optional: Configure what happens after creating an item
        action: "redirect", // or "stay"
        delay: 3000, // ms before redirect
        showToast: true,
        clearForm: true, // only for action="stay"
    },
};
```

### Post-Creation Behavior

Control what happens after successfully creating a new item via the `/dashboard/[tenantSlug]/[category]/new` page.

**Default behavior (no config):** Immediate redirect to the created item's detail page, no toast notification.

**Config Options:**

```typescript
import type { PostCreationBehavior } from "@moix197/base-ui";

postCreationBehavior: {
    /**
     * What action to take after successful creation
     * - "redirect": Navigate to the newly created item's detail page
     * - "stay": Stay on the creation page (useful for batch creation)
     */
    action: "redirect" | "stay";

    /**
     * Delay in milliseconds before auto-redirect
     * Default: 3000 (3 seconds)
     * Set to 0 for immediate redirect
     * Only applies when action="redirect"
     */
    delay?: number;

    /**
     * Whether to show success toast notification
     * Default: true when action="redirect", false otherwise
     */
    showToast?: boolean;

    /**
     * Whether to clear the form after successful creation
     * Useful for batch creation workflows
     * Only applies when action="stay"
     */
    clearForm?: boolean;
}
```

**Examples:**

```typescript
// Tasks: Stay on page for batch creation
const tasksConfig = {
    data: { name: "tasks", model: "tasks" },
    postCreationBehavior: {
        action: "stay",
        showToast: true,
        clearForm: true,
    },
};

// Projects: Redirect with countdown (show toast with "View Now" / "Stay Here" buttons)
const projectsConfig = {
    data: { name: "projects", model: "projects" },
    postCreationBehavior: {
        action: "redirect",
        delay: 3000, // 3-second countdown
        showToast: true,
    },
};

// Invoices: Immediate redirect without notification
const invoicesConfig = {
    data: { name: "invoices", model: "invoices" },
    postCreationBehavior: {
        action: "redirect",
        delay: 0,
        showToast: false,
    },
};

// No config: Default behavior (immediate redirect, no toast)
const contactsConfig = {
    data: { name: "contacts", model: "contacts" },
    // No postCreationBehavior = immediate redirect
};
```

**Toast Features (when `showToast: true` and `action: "redirect"`):**

-   Visual countdown timer showing seconds remaining
-   "View Now" button to skip countdown and redirect immediately
-   "Stay Here" button to cancel redirect
-   Escape key to dismiss notification and cancel redirect
-   Auto-redirect when countdown reaches 0

## Lifecycle Hooks System

### Hook Types

**ALWAYS reuse existing hooks** - never create new types:

**`addValue`** - Add/merge values (most common):

```typescript
beforeNew: [
    {
        type: "addValue",
        staticValues: { status: "pending" },
        userValues: { createdBy: "userTenant._id" },
        fromDbValues: [
            {
                name: "projects", // or "{scope}" for dynamic
                dynamicData: [{ key: "_id", value: "projectId" }],
                valuesToUse: [{ key: "projectTitle", value: "title" }],
            },
        ],
    },
];
```

**`newItem`** - Create related items:

```typescript
afterUpdate: [
    {
        type: "newItem",
        category: "memberships",
        staticValues: { status: "active" },
        insertedItemValues: { scope: "scope", userId: "userId" },
    },
];
```

**`updateItem`** - Update related items:

```typescript
afterUpdate: [
    {
        type: "updateItem",
        category: "projects",
        filter: { _id: "projectId" },
        data: { lastUpdated: new Date() },
    },
];
```

### Custom Action Hooks

Define reusable actions triggered from UI:

```typescript
customActionHooks: {
    showInterest: {
        type: "newItem",
        category: "interests",
        staticValues: { status: "pending" },
        valuesToUseForNewItem: [
            { keyForNewItem: "scopeId", keyToGetValueFrom: "_id" }
        ]
    }
}

// Frontend integration:
itemsTable: {
    customActions: [{
        label: "Show Interest",
        hookType: "showInterest",
        targetCategory: "interests"
    }]
}
```

### Email Hooks

**Send emails from lifecycle hooks** using `type: "sendEmail"`:

**Basic Configuration:**

```typescript
afterUpdate: [
    {
        type: "sendEmail",

        // Optional: Only run if condition matches
        condition: {
            path: "status",
            equals: "accepted",
        },

        // Optional: Only run if these fields changed (afterUpdate only)
        triggerFields: ["status"],

        // Required: Who receives the email (same as notifications)
        recipients: {
            type: "specificUsers",
            fields: ["userTenantId"], // or "members", "roles", "relatedMembers", "self"
        },

        // Required: Email configuration
        email: {
            template: "custom", // or "workspaceInvite", "verification"
            subject: "Your application to {title} was accepted!",
            body: `
                <div style="font-family: sans-serif; padding: 20px;">
                    <h2>Good news, {userDisplay.name}!</h2>
                    <p>Your application has been accepted.</p>
                    <a href="https://app.com/{scope}/{scopeId}"
                       style="background:#3b82f6;color:white;padding:10px 20px;text-decoration:none;border-radius:8px;">
                        View Details
                    </a>
                </div>
            `,
        },
    },
];
```

**Recipient Types (Reuses Notification System):**

Same as notifications - supports:

-   `type: "members"` - All members with access to item
-   `type: "roles"` - Users with specific tenant roles
-   `type: "specificUsers"` - Users from specific fields
-   `type: "relatedMembers"` - Members of related items
-   `type: "self"` - Current user

**Template Types:**

1. **Custom Template** (most flexible):

```typescript
email: {
    template: "custom",  // or omit template field
    subject: "Task '{title}' assigned to you",
    body: `
        <div style="font-family: sans-serif;">
            <h2>New Task Assignment</h2>
            <p>You've been assigned to: {title}</p>
            <p>Due: {dueDate}</p>
        </div>
    `
}
```

2. **Workspace Invite Template**:

```typescript
email: {
    template: "workspaceInvite",
    subject: "Join {workspaceName}",
    templateData: {
        workspaceName: "{tenantName}",
        approveUrl: "https://app.com/approve/{_id}"
    }
}
```

3. **Verification/Magic Link Template**:

```typescript
email: {
    template: "verification",
    subject: "Sign in to {appName}",
    templateData: {
        magicLink: "https://app.com/auth/verify/{token}",
        appName: "MyApp"
    }
}
```

**String Interpolation:**

Use `{field}` syntax (same as notifications):

-   Simple fields: `{title}`, `{status}`
-   Nested fields: `{userDisplay.name}`, `{userDisplay.email}`
-   Dynamic categories: `{scope}`

**Real-World Examples:**

```typescript
// Example 1: Email when task completed
afterUpdate: [
    {
        type: "sendEmail",
        triggerFields: ["status"],
        condition: { path: "status", equals: "completed" },
        recipients: { type: "specificUsers", fields: ["createdBy"] },
        email: {
            subject: "Task '{title}' completed!",
            body: `
                <h2>Task Completed</h2>
                <p>The task "{title}" has been marked as completed.</p>
            `,
        },
    },
];

// Example 2: Email project members about new task
afterNew: [
    {
        type: "sendEmail",
        recipients: {
            type: "relatedMembers",
            relationField: "projectId",
            scope: "projects",
        },
        email: {
            subject: "New task in {projectTitle}",
            body: `
                <div style="font-family: sans-serif;">
                    <h2>New Task Created</h2>
                    <p>A new task was added to the project.</p>
                    <p><strong>{title}</strong></p>
                    <p>Assigned to: {assignedTo.name}</p>
                </div>
            `,
        },
    },
];

// Example 3: Email with condition
afterUpdate: [
    {
        type: "sendEmail",
        triggerFields: ["status"],
        condition: { path: "status", equals: "declined" },
        recipients: { type: "specificUsers", fields: ["userId"] },
        email: {
            subject: "Application Update",
            body: `<p>Your application has been declined.</p>`,
        },
    },
];
```

**Important Notes:**

-   Emails sent immediately (no queuing yet - future enhancement)
-   Email failures don't break main operation (error isolation)
-   HTML in body supports full styling (inline CSS recommended)
-   Reuses same recipient resolution as notifications
-   Each recipient gets individual email (no CC/BCC)

**Future Enhancement:**

A reusable queue system (BullMQ) can be added later for ALL async operations (emails, notifications, webhooks, etc.), not just emails.

## Helper Functions - ALWAYS Reuse

**Before writing ANY utility function**, check `@moix197/helpers`!

From `helpers/src/utils.ts`:

-   `getByPath(obj, "user.email")` - Get nested values
-   `setNestedValue(obj, "user.email", val)` - Set nested values
-   `slugify(string)` - URL-safe slugs
-   `flattenUpdateObject(obj)` - Flatten for MongoDB

From `helpers/src/addValuesFromConfig.ts`:

-   `interpolateString("Hello {name}", data)` - Replace placeholders
-   `runConfigActions(hooks, data)` - Execute lifecycle hooks

## Development Patterns

### Dashboard Data Fetching - CRITICAL

**NEVER use raw `fetch()`** for dashboard data! Always use `useDashboardData`:

```typescript
import { useDashboardData } from "@moix197/dashboard";

function MyComponent() {
    const [tasks, setTasks] = useState<any>(null);

    useDashboardData(
        "tasks", // Category
        setTasks, // State setter
        false, // Not single item
        null, // Individual filter
        { assigneeId: userTenantId } // General filters
    );
}
```

**Why:** Provides caching, websocket updates, deduplication, and consistent data management.

### Notifications System

**NEVER use `alert()`** - use the notification system with optimized hooks:

**IMPORTANT:** Use `useNotificationActions()` instead of `useNotifications()` for better performance (95% fewer re-renders).

```typescript
import { useNotificationActions } from "@moix197/notifications";

const { showNotification } = useNotificationActions();

// For API responses:
showNotification(result); // Auto-detects success/error

// Custom messages:
showNotification({
    err: false,
    message: "Success!",
    autoHideDuration: 3000, // Optional
});
```

#### Performance Optimization - Split Context Pattern

The notification system uses a **split context pattern** to prevent unnecessary re-renders:

-   **`useNotificationActions()`** - For triggering notifications (NEVER re-renders)
-   **`useNotificationState()`** - For displaying notifications (only re-renders when list changes)
-   **`useNotifications()`** - Legacy hook (causes re-renders, AVOID in new code)

**Why this matters:**

React Context subscribes components to the ENTIRE context value. When the notifications array changes, ALL components using `useNotifications()` re-render, even if they only use `showNotification()`.

The split pattern separates state from actions:

-   State context holds the notification list
-   Actions context holds stable callbacks (never changes)
-   Components subscribe only to what they need

**When to use each hook:**

```typescript
// ✅ GOOD - Components that trigger notifications (95% of use cases)
import { useNotificationActions } from "@moix197/notifications";
const { showNotification, dismissNotification } = useNotificationActions();

// ✅ GOOD - Components that display notifications (only notification UI)
import { useNotificationState } from "@moix197/notifications";
const notifications = useNotificationState();

// ❌ AVOID - Legacy hook (causes unnecessary re-renders)
import { useNotifications } from "@moix197/notifications";
const { notifications, showNotification } = useNotifications();
```

**Performance impact:** 15-30% overall improvement in active dashboards with many components.

**Examples:**

```typescript
// Dashboard page - only triggers notifications
function DashboardPage() {
    const { showNotification } = useNotificationActions();

    const update = async (data: any) => {
        const result = await postCall("/api/update", data);
        showNotification(result); // ✅ This component never re-renders from notifications
    };

    return <div>{/* ... */}</div>;
}

// Notification display - only shows notifications
function NotificationDisplay() {
    const notifications = useNotificationState();
    const { dismissNotification } = useNotificationActions();

    return (
        <div>
            {notifications
                .filter((n) => n.visible)
                .map((n) => (
                    <NotificationBox
                        key={n.id}
                        notification={n}
                        dismiss={dismissNotification}
                    />
                ))}
        </div>
    );
}
```

### SolidButton - Standard Button

**ALWAYS use `SolidButton`** instead of native `<button>`:

```typescript
import { SolidButton } from "@moix197/base-ui";

// With loading state:
<SolidButton onClick={handleSave} isLoading={isSaving}>
    Save
</SolidButton>

// With confirmation:
<SolidButton
    onClick={handleDelete}
    checkConfirmation={true}
    confirmationData={{
        titleText: "Delete this item?",
        bodyText: "This cannot be undone.",
        confirmText: "Delete",
        actionColor: "!bg-red-600"
    }}
>
    Delete
</SolidButton>
```

### Database Operations

**NEVER use direct Mongoose** - use database helpers:

```typescript
import { addItemToDb, updateItemFromDb, getDataFromDb } from "@moix197/db";

const item = await addItemToDb({
    category: "projects",
    data: validatedData,
    models: basicModels,
    modelKey: config.data.model, // For multi-config support
});
```

### API Route Security Pattern

```typescript
async function secureRoute(req: Request) {
    // 1. Authentication & authorization
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${category}:create`],
        models: basicModels,
    });

    // 2. Get tenant-specific configs
    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry || null
    );

    // 3. Validate against config (CRITICAL - never skip)
    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: activeTenantConfigs[category]?.forms["new"],
    });

    // 4. Use validated data only
    const result = await addItemToDb({
        category: body.category,
        data: validatedValues,
        models: basicModels,
    });
}
```

## Multi-Tenant System

### Tenant Hierarchy

-   **System Tenant**: Administrative access to all features
-   **Industry Tenants**: weddings, gyms, custom industries
-   **Data Isolation**: All models include `tenantId` for security

### Permission System

```typescript
// roles/registry.ts
weddings: {
    owner: {
        permissions: ["projects:*", "videography_projects:*"]
    },
    videographer: {
        permissions: ["videography_projects:*", "assets:read"]
    }
}
```

## Validation System Critical Rules

### Return Values

-   `{ err: false }` = validation PASSED - field is safe
-   `{ err: true }` = validation FAILED - reject data
-   **NEVER** return `{ err: false }` for unvalidated fields

### Nested Fields

-   Use dot notation: `event.location.name`
-   Parent objects pass if they contain validated nested fields
-   Use `getNestedValue()` and `setNestedValue()` from helpers

### Missing Validation Rules

-   Fields without rules should fail validation (security requirement)
-   Exception: Parent objects of nested fields
-   Always add rules to `validationsPerField` in `formSubmission.ts`

## Access Control System

### Visibility System

Controls data access at MongoDB query level:

```typescript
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

**Configure rules:**

```typescript
visibility: {
    rules: {
        private: {
            allowCreator: true,
            allowOwner: true,
            allowAssignees: true
        }
    },
    availableOptions: ["private", "public"],
    defaultVisibility: "private"
}
```

### Access Mirroring

Automatically grants access to related items when users are assigned:

**Direct Strategy** - Through parent-child relationship:

```typescript
{
    category: "projects",
    relationField: "projectId",  // task.projectId → projects._id
    strategy: "direct",
    mirrorFields: ["assignees"]
}
```

**Indirect Strategy** - Through shared field value:

```typescript
{
    category: "weddings",
    relationField: "projectId",  // task.projectId = wedding.projectId
    strategy: "indirect",
    matchField: "projectId",
    mirrorFields: ["assignees"]
}
```

**Complete config:**

```typescript
accessMirroring: {
    enabled: true,
    triggers: ["assignees"],
    targets: [
        {
            category: "projects",
            relationField: "projectId",
            strategy: "direct",
            mirrorFields: ["assignees"]
        },
        {
            category: "weddings",
            relationField: "projectId",
            strategy: "indirect",
            matchField: "projectId",
            mirrorFields: ["assignees"]
        }
    ]
}
```

**Automatic Cleanup:** When assignees are removed, system automatically cleans up mirrored access across ALL target categories.

## RelatedListInput - Configurable Actions

Display related items with custom actions (accept/decline, remove, etc.):

```typescript
{
    name: "interests",
    showListInput: true,      // Use RelatedListInput
    allowAddNew: false,       // Show "Add New" button
    label: "Task applications",
    relatedValue: "scopeId",
    passedValue: "_id",
    itemsTable: {
        values: [
            { key: "Email", value: "userDisplay.email" },
            { key: "Status", value: "status" }
        ]
    },
    statusColors: {
        pending: "yellow",
        accepted: "green"
    },
    customActions: [
        {
            icon: "FaTimes",
            color: "red",
            actionType: "updateField",
            field: "status",
            value: "declined",
            showWhen: { field: "status", equals: "pending" },
            confirmModal: {
                active: true,
                titleText: "Decline this application?",
                confirmText: "Decline"
            }
        },
        {
            icon: "FaUserMinus",
            color: "red",
            actionType: "delete",
            showWhen: { field: "status", notEquals: "pending" }
        }
    ]
}
```

**Action Types:** `updateField`, `delete`
**Available Icons:** `FaCheck`, `FaTimes`, `FaTrash`, `FaUserMinus`, `FaPlus`
**Colors:** `green`, `red`, `blue`, `yellow`

## Payment Security

**Critical Rules:**

-   Frontend sends ONLY IDs: planId, merchantAccountId (never amounts/prices)
-   Backend validates ownership: User/tenant owns resources
-   Use YOUR data: Get prices from database, never trust frontend
-   Automatic encryption: MerchantAccount credentials auto-encrypted

## Backend Validation with fromDbValues

### Dynamic Collection Validation

Validate against dynamic collections using `{fieldName}` syntax:

```typescript
beforeNew: [
    {
        type: "addValue",
        fromDbValues: [
            {
                name: "{scope}", // Uses scope field value
                dynamicData: [{ key: "_id", value: "scopeId" }],
                skipNotFound: false, // Throws error if not found
                valuesToUse: [], // Just validate, don't extract
            },
        ],
    },
];
```

**Security Benefit:** Prevents users from creating records with fake/invalid foreign keys.

### Array Enrichment

```typescript
fromDbValues: [
    {
        name: "userTenants",
        arrayField: "assignees",
        matchKey: "subjectId",
        batchLookup: true,
        valuesToUse: [
            { key: "display.name", value: "display.name" },
            { key: "display.email", value: "display.email" },
        ],
    },
];
```

## Payment Integration - Implementation Roadmap

Multi-phase PayPal integration following security-first, incremental testable approach.

### ✅ Completed Phases

**Phase 1: PayPal Provider (Backend Core)**

-   Location: `packages/payments/src/providers/paypal.ts`
-   Features:
    -   PayPal Orders API v2 integration
    -   One-time payment orders (`createOneTimeOrder`)
    -   Subscription support (`createSubscription`)
    -   Order capture with retry logic
    -   Webhook signature verification
    -   Mode support (sandbox/live)
-   Security: Credentials stored in encrypted MerchantAccount model
-   Status: ✅ Complete and tested

**Phase 2: Create Order API**

-   Location: `apps/base-app/src/app/api/payments/paypal/create-order/route.ts`
-   Features:
    -   Contact creation (B2C auto-create, B2B specified)
    -   Invoice creation with dynamic parent models (Plan, Book, Wedding, Task, etc.)
    -   Order deduplication (prevents duplicate orders on button spam)
    -   Expired session cleanup (auto-marks old sessions as "expired")
    -   CheckoutSession tracking
-   Helpers: `findOrCreatePaymentContact`, `findOrCreatePaymentInvoice`, `initializePaymentProvider`
-   Security:
    -   Frontend sends ONLY IDs (planId, merchantAccountId)
    -   Backend fetches authoritative pricing from database
    -   Required `activeTenant` for proper tenant isolation
    -   Full validation against config rules
-   Status: ✅ Complete and tested

**Phase 3: PayPal Smart Buttons (Frontend)**

-   Location: `packages/base-ui/src/components/payments/PayPalButton.tsx`
-   Features:
    -   Official React library (`@paypal/react-paypal-js`)
    -   TypeScript support with proper types
    -   Error handling with SolidButton fallback
    -   Success/error/cancel callbacks
    -   Order deduplication on client side
-   Props: `clientId`, `planId`, `merchantAccountId`, `activeTenant`, optional `contactId`/`parentModel`/`parentId`
-   Test page: `/dashboard/[tenantSlug]/test-paypal-payment`
-   Status: ✅ Complete and tested

**Phase 4: Payment Capture & Database Integration**

-   Create `/api/payments/paypal/capture` endpoint
-   Capture payments after user approval
-   Create Transaction records
-   Update Invoice status to "paid"
-   Handle capture failures and retries
-   Status: ✅ Complete and tested

**Phase 5: PayPal Webhooks (One-Time Payments)**

-   Create `/api/payments/paypal/webhook` endpoint
-   Handle `CHECKOUT.ORDER.APPROVED`
-   Handle `PAYMENT.CAPTURE.COMPLETED`
-   Handle `PAYMENT.CAPTURE.DENIED`
-   Webhook signature verification
-   Idempotency handling
-   Status: ✅ Complete and tested

**Phase 6: Subscription Upgrade Backend**

-   Location: `apps/base-app/src/app/api/payments/upgrade-subscription/route.ts`
-   Features:
    -   PayPal product management (`getOrCreateProduct` in `packages/payments/src/providers/paypal.ts`)
    -   Dynamic billing plan creation with product validation
    -   Product ID and billing plan ID caching in `Plan.meta`
    -   Subscription record creation in SYSTEM tenant
    -   Tenant-based billing (uses tenant ID, not user ID)
    -   Transaction integrity with automatic rollback on errors
    -   CheckoutSession tracking for subscription approval
    -   Status progression: `payment_session_pending` → `pending_activation`
-   Security:
    -   Only tenant owners can upgrade subscriptions (`role="owner"`)
    -   Frontend sends ONLY IDs (planId, merchantAccountId)
    -   Backend fetches authoritative pricing from Plan
    -   Validates merchant account ownership
    -   Automatic cleanup of failed subscription records
-   Status: ✅ Complete - backend creates PayPal subscription and checkoutSession

**Phase 7: Subscription Webhooks**

-   Location: `apps/base-app/src/app/api/webhooks/paypal/route.ts`
-   Features:
    -   `BILLING.SUBSCRIPTION.ACTIVATED` - Sets subscription status to "active", updates CheckoutSession to "approved"
    -   `BILLING.SUBSCRIPTION.CANCELLED` - Updates `cancelAt` to `currentPeriodEnd`, keeps status "active" (user retains access until period ends, no reimbursements)
    -   `BILLING.SUBSCRIPTION.SUSPENDED` - Sets subscription status to "paused"
    -   `PAYMENT.SALE.COMPLETED` - Creates Invoice and Transaction for recurring billing cycle
    -   Automatic cancellation of old subscriptions when new subscription activates
-   Helpers: `updateSubscriptionFromWebhook`, `createRecurringInvoiceAndTransaction` (in `packages/payments/src/helpers/webhook.ts`)
-   Idempotency: Transaction deduplication by `transactionId` prevents duplicate processing
-   Period Management: Calculates `periodStart` and `periodEnd` for each billing cycle
-   Status: ✅ Complete and tested

**Phase 7.5: Subscription Period Management & Proration**

-   Location: Multiple files (periods.ts, proration.ts, paypal.ts, upgrade-subscription route, Subscription model)
-   Features:
    -   **Three scenarios handled**: Free → Paid (new subscription), Upgrade (prorated charge), Downgrade (scheduled for later)
    -   **Upgrade flow**: Calculate prorated difference, charge immediately, keep billing date using PayPal's two billing cycles
    -   **Downgrade flow**: Create subscription with `status: "scheduled"`, no payment until next billing cycle
    -   **Provider-agnostic helpers**: `calculatePeriodEnd`, `calculateDaysBetween`, `calculateProratedCharge` in `packages/payments/src/helpers/`
    -   **PayPal proration**: `createSubscriptionWithCycles` method supports custom billing cycles
    -   **Period tracking**: Added `currentPeriodStart`, `currentPeriodEnd`, `scheduledActivationDate` to Subscription model
-   Security:
    -   All proration calculated on backend from authoritative pricing
    -   Frontend sends ONLY IDs (planId, merchantAccountId)
    -   Transaction integrity with automatic rollback on failure
    -   Subscription history preserved (no deletes)
-   Status: ✅ Complete and tested

**Phase 8: Smart Buttons - Add Subscriptions**

-   Extend PayPalButton for subscription flow
-   Handle subscription approval
-   Display subscription details
-   UI to show "Your plan will change to X on Date Y"
-   Status: Completed and tested.

### 🔄 Pending Phases

**Phase 9: Integration & Polish**

-   Error handling improvements
-   User feedback and UX polish
-   Admin dashboard for payments
-   Testing and documentation

**Phase 10: BullMQ Scheduled Tasks (Subscription Lifecycle Management)**

-   **Implementation**: Background job processing with BullMQ
-   **Purpose**: Automate subscription status transitions that cannot be triggered by webhooks
-   **Tasks**:
    1. **Cancel Expired Subscriptions**: Check for subscriptions where `cancelAt <= now()` AND `status: "active"` → Set to `status: "cancelled"`
    2. **Activate Scheduled Subscriptions**: Check for subscriptions where `scheduledActivationDate <= now()` AND `status: "scheduled"` → Set to `status: "active"`, calculate `currentPeriodStart` and `currentPeriodEnd`
    3. **Cancel PayPal Subscriptions (Grace Period)**: Check for subscriptions where:
        - `cancelAt - 48 hours <= now()` (48 hours or less until cancellation)
        - `status: "active"` AND `cancelAt` is set (downgrade scheduled)
        - No `paypalCancelledAt` field (not already cancelled)
          → Call PayPal cancel API, set `paypalCancelledAt: new Date()` to prevent duplicate cancellations
          → **Purpose**: Allow users to cancel scheduled downgrades up to 48 hours before activation (anti-rage-quit), while ensuring PayPal subscription is cancelled before period end
-   **Schedule**: Run every 15 minutes (configurable)
-   **Edge Cases**:
    -   Handle missed runs (process all overdue subscriptions)
    -   Idempotency (don't double-process)
    -   Retry logic for database failures
    -   Logging and monitoring
-   **Why BullMQ**: Allows for future expansion (payment reminders, trial expiration, usage reports, etc.)
-   **Note**: This completes the downgrade flow - users keep access until period ends, then scheduled subscription activates automatically

**For operational documentation (environment variables, deployment, troubleshooting), see README.md**
