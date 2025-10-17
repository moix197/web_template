# CLAUDE.md - Project Context for Claude Code

## Project Overview
**Base Template Monorepo** - A data-driven Next.js monorepo template with auto-generated CRUD operations, forms, and UI components.

## Naming Conventions - CRITICAL ⚠️

### User vs UserTenant
**ALWAYS use consistent naming to avoid confusion:**

**`user` / `userId`** = System-level user (from `users` collection)
- Example: `userToken.id`, `session.user.id`
- Used for: Authentication, system-wide operations
- References the global user account across all tenants

**`userTenant` / `userTenantId`** = Tenant-specific user record (from `userTenants` collection)
- Example: `userTenant._id`, `currentUserTenant?.[0]?._id`
- Used for: Tenant-scoped data, permissions, roles, filters
- Each tenant has a separate record with tenant-specific role, status, etc.

**Why this matters:**
- A single system user can belong to multiple tenants
- Each tenant membership creates a `userTenant` record with tenant-specific role, status, etc.
- Using `userId` when you mean `userTenantId` will cause data to be scoped incorrectly and security issues

**Common pattern for getting userTenantId:**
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

const userTenantId = currentUserTenant?.[0]?._id;  // ← Use this for tenant-scoped data
```

**In database schemas and configs:**
```typescript
// ❌ WRONG - confusing with system user
userId: Types.ObjectId;

// ✅ CORRECT - explicit that it's a tenant-specific user
userTenantId: Types.ObjectId;
```

## Quick Reference - Read This First

### Before Writing ANY Code
1. ✅ **Use `useDashboardData` hook** - NEVER use raw fetch for dashboard data
2. ✅ **Check `@moix197/helpers`** - Reuse existing utility functions
3. ✅ **Use existing hooks** - `addValue`, `newItem`, `updateItem` only
4. ✅ **Validate everything** - Always use `validateValuesFromDataModelAndReturnOnlyValidOnes`
5. ✅ **Keep routes clean** - Put logic in hooks and helpers, not route handlers
6. ❌ **Never hardcode** - Use config-driven patterns
7. ❌ **Never trust frontend** - Always validate on backend

### Most Common Helpers
```typescript
// From @moix197/helpers
import {
    getByPath,           // Get nested values: getByPath(obj, "user.email")
    setNestedValue,      // Set nested values
    interpolateString,   // Replace {field} with values
    runConfigActions     // Execute lifecycle hooks
} from "@moix197/helpers";
```

### Most Common Hook Pattern
```typescript
beforeNew: [{
    type: "addValue",
    staticValues: { status: "pending" },
    userValues: { createdBy: "userTenant._id" },
    fromDbValues: [{
        name: "projects",  // or "{scope}" for dynamic
        dynamicData: [{ key: "_id", value: "projectId" }],
        valuesToUse: [{ key: "title", value: "title" }]
    }]
}]
```

## Quick Commands
```bash
npm run dev          # Start development server
npm run build        # Build all apps and packages
npm run lint         # Run ESLint (only before packaging)
pm2 start ecosystem.config.js  # Start production processes
pm2 reload ecosystem.config.js # Reload processes (zero-downtime)
```

## Specialized Claude Code Agents

This project includes **6 specialized agents** that deeply understand specific parts of the codebase. These are **living knowledge bases** that learn as you explain how things work.

### Quick Agent Reference

| Problem | Ask Agent |
|---------|-----------|
| User sees wrong data / Permission issues | `security-flow-expert` |
| Hook not running / Data enrichment | `lifecycle-hooks-architect` |
| Access not propagating / Membership issues | `access-mirroring-specialist` |
| Config not working / Form generation | `data-config-master` |
| Field not validating / Security bypasses | `validation-security-guardian` |
| Payment integration / Encryption issues | `payment-security-expert` |

### Using Agents

**In conversation with Claude Code:**
```
You: "Why can this user see data they shouldn't?"
Claude: Let me consult the security-flow-expert agent...
```

Or explicitly:
```
You: "Use security-flow-expert to help me debug this permission issue"
```

**Updating agent knowledge:**
```bash
# Add a learning when you discover something new
ts-node .claude/agents/update-agent.ts add-learning security-flow-expert "New bypass found" "Description..."

# Add a common issue when you fix a bug
ts-node .claude/agents/update-agent.ts add-issue data-config-master "Config not showing" "Check registry" "Import in configs.ts"

# List all agents
ts-node .claude/agents/update-agent.ts list

# View agent details
ts-node .claude/agents/update-agent.ts show security-flow-expert
```

### Available Agents

1. **security-flow-expert** - 5-layer security system (Auth → Permissions → Visibility → Filters → Data Scope)
2. **lifecycle-hooks-architect** - beforeNew/afterNew/beforeUpdate hooks and patterns
3. **access-mirroring-specialist** - Access propagation and membership system
4. **data-config-master** - Config-driven architecture and form generation
5. **validation-security-guardian** - Validation rules and security patterns
6. **payment-security-expert** - Payment integration and encryption

**Full documentation**: `.claude/agents/AGENTS.md`

### Why Agents?

- ✅ **Deeper understanding** - Agents know exact file paths, line numbers, and implementation details
- ✅ **Living documentation** - Evolves with your codebase as you teach them
- ✅ **Faster debugging** - Agents understand your specific flows and patterns
- ✅ **Knowledge preservation** - Tribal knowledge captured and searchable

**Remember**: These agents are living documents. When you discover something new or fix a bug, update the relevant agent so the knowledge is preserved!

## Architecture

### Core Technologies
- **Framework**: Next.js 15.2.4 + TypeScript 5 + Turborepo 2.4.4
- **UI**: Tailwind CSS 4.0.17 + Flowbite React 0.11.5
- **Database**: MongoDB with Mongoose
- **Auth**: Google OAuth + role-based permissions

### Key Packages
- `@moix197/auth` - Authentication system
- `@moix197/dashboard` - Dashboard functionality
- `@moix197/db` - Database CRUD operations
- `@moix197/validation` - Form validation
- `@moix197/helpers` - Shared utilities
- `@moix197/payments` - Payment integrations
- `@moix197/base-ui` - Core UI components

## Environment Variables
```env
# Database
DB_CONN_STRING=your_mongodb_connection_string
DB_NAME=your_database_name

# Authentication
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

# Security
PAYMENT_ENCRYPTION_KEY=your-256-bit-encryption-key
PAYMENT_ENCRYPTION_SALT=your-encryption-salt

# System
SYSTEM_TENANT_ID=your-system-tenant-id
UPLOADS_ROOT_PATH=path_to_uploads_directory
```

## Data-Driven Architecture

### Core Concept
Define data structures in `./src/data/config/` and the system auto-generates:
- Database models, API endpoints, UI forms, validation, CRUD operations

### Multi-Config Single-Model Support
Multiple configs can share the same database collection:

```typescript
const weddingPlannerProjects = {
    data: {
        name: "wedding-planner-projects",
        model: "projects", // ← Uses projects collection
    },
    beforeNew: [{ staticValues: { industry: "wedding_planning" } }]
}

const videographyProjects = {
    data: {
        name: "videography-projects",
        model: "projects", // ← Same collection, different workflow
    },
    beforeNew: [{ staticValues: { industry: "wedding_videography" } }]
}
```

### Config Structure
```typescript
const exampleConfig = {
    data: {
        name: "category_name",
        model: "database_collection", // Optional: override DB collection
        singularName: "Item",
        pluralName: "Items",
        icon: IconComponent
    },
    itemsTable: {
        values: ["field1", "field2"] // Table columns
    },
    beforeNew: [/* lifecycle hooks */],
    afterNew: [/* lifecycle hooks */],
    forms: {
        new: [/* form fields */],
        update: { values: [/* update fields */] }
    }
}
```

### Lifecycle Hooks with Dot Notation
```typescript
beforeNew: [{
    type: "addValue",
    userValues: {
        "createdBy.email": "userTenant.displayName", // Dot notation support
        "metadata.source": "system"
    },
    fromDbValues: [{
        name: "contacts",
        valuesToUse: [{
            key: "client.info.name",     // Creates nested objects
            value: "profile.displayName" // Reads nested properties
        }]
    }]
}]
```

## Lifecycle Hooks System

### CRITICAL: Always Reuse Existing Hook Types
**NEVER create new hook types in `addValuesFromConfig.ts`** - always use existing generic hooks:
- `addValue` - Add/merge values (static, user context, from DB)
- `newItem` - Create related items
- `updateItem` - Update related items

### Available Hook Types

#### 1. `addValue` - Add/Merge Values
Adds or merges values into the current item data. **Most commonly used hook.**

```typescript
beforeNew: [{
    type: "addValue",
    staticValues: {
        status: "pending",
        kind: "video_task"
    },
    userValues: {
        createdBy: "userTenant._id",
        "createdBy.email": "userTenant.display.email"
    },
    fromDbValues: [{
        name: "projects",  // Collection to query
        dynamicData: [{ key: "_id", value: "projectId" }],  // Query filter
        valuesToUse: [{ key: "projectTitle", value: "title" }]  // Extract values
    }]
}]
```

**Dynamic Collection Names** (NEW):
```typescript
fromDbValues: [{
    name: "{scope}",  // Uses value from scope field
    dynamicData: [{ key: "_id", value: "scopeId" }],
    skipNotFound: false,  // Throws error if not found
    valuesToUse: []  // Just validate existence
}]
```

#### 2. `newItem` - Create Related Items
Creates new items in other collections during lifecycle events.

```typescript
afterUpdate: [{
    type: "newItem",
    condition: {
        path: "status",
        equals: "accepted"
    },
    category: "memberships",
    staticValues: {
        direct: true,
        status: "active"
    },
    insertedItemValues: {
        scope: "scope",           // Copy from current item
        scopeId: "scopeId",
        userId: "userId"
    }
}]
```

#### 3. `updateItem` - Update Related Items
Updates existing items in other collections.

```typescript
afterUpdate: [{
    type: "updateItem",
    category: "projects",
    filter: { _id: "projectId" },
    data: {
        lastUpdated: new Date()
    }
}]
```

### Custom Action Hooks

Define reusable actions triggered from UI buttons. **Use existing hooks, don't hardcode!**

```typescript
customActionHooks: {
    showInterest: {
        type: "newItem",  // ← Existing hook type
        category: "interests",
        staticValues: {
            status: "pending",
            scope: "tasks"
        },
        userValues: {
            tenantId: "userTenant.tenantId._id",
            userTenantId: "userTenant._id"
        },
        valuesToUseForNewItem: [
            {
                keyForNewItem: "scopeId",
                keyToGetValueFrom: "_id"
            },
            {
                keyForNewItem: "scope",
                staticValue: "tasks"  // Can set static values
            }
        ]
    }
}
```

**Frontend Integration:**
```typescript
itemsTable: {
    customActions: [{
        label: "Show Interest",
        icon: FaHandPaper,
        hookType: "showInterest",  // References customActionHooks key
        targetCategory: "interests",
        confirmModal: {
            active: true,
            titleText: "Show your interest?",
            confirmText: "Yes",
            closeText: "Cancel"
        }
    }]
}
```

### Hook Execution Flow

1. **Frontend** (`QuickMenuWithIcons`):
   - User clicks custom action button
   - Transforms data using `valuesToUseForNewItem`
   - Merges `staticValues` from hook config
   - Sends to `/api/create`

2. **Backend** (`/api/create`):
   - Validates data against target category's `forms.new`
   - Runs target category's `beforeNew` hooks
   - Creates item with validated + merged values
   - Runs `afterNew` hooks

### Hook Rules

1. ✅ **DO**: Reuse existing hook types (`addValue`, `newItem`, `updateItem`)
2. ✅ **DO**: Use `fromDbValues` for database lookups and validation
3. ✅ **DO**: Use `{fieldName}` syntax for dynamic collection names
4. ❌ **DON'T**: Create new hardcoded hook types in backend
5. ❌ **DON'T**: Put business logic in route handlers - use hooks
6. ❌ **DON'T**: Skip validation - always validate user input

## RelatedListInput - Configurable Action Component

### Purpose
RelatedListInput displays related items in a modal with configurable actions (accept/decline, remove, etc.) and optional "Add New" functionality. Fully config-driven, no hardcoding required.

### When to Use
- Managing user access (memberships, permissions)
- Handling applications/requests (interests, invitations)
- Review workflows (accept/decline items)
- Any related items that need custom actions beyond standard CRUD

### Configuration

Add to your config's `update.related` array:

```typescript
{
    name: "interests",
    showListInput: true,     // Use RelatedListInput component
    allowAddNew: false,      // Show "Add New" button
    label: "Task applications",
    relatedValue: "scopeId", // Field in interests that links to parent
    passedValue: "_id",      // Field from parent to match
    additionalDataValues: {  // Auto-added to new items
        scope: "tasks",
    },
    itemsTable: {
        values: [            // Columns to display
            { key: "Email", value: "userDisplay.email" },
            { key: "Status", value: "status" },
        ],
    },
    statusColors: {          // Badge colors for status field
        pending: "yellow",
        accepted: "green",
        declined: "red",
    },
    customActions: [
        {
            icon: "FaTimes",           // Icon from iconMap
            color: "red",              // Button color
            actionType: "updateField", // or "delete"
            field: "status",           // Field to update
            value: "declined",         // New value
            showWhen: {                // Conditional rendering
                field: "status",
                equals: "pending",     // or notEquals
            },
            confirmModal: {
                active: true,
                titleText: "Decline this application?",
                bodyText: "The applicant will not be granted access to this task.",
                confirmText: "Decline",
                closeText: "Cancel",
            },
        },
    ],
}
```

### Action Types

#### updateField - Updates a specific field value
```typescript
{
    icon: "FaCheck",
    color: "green",
    actionType: "updateField",
    field: "status",
    value: "accepted",
    showWhen: {
        field: "status",
        equals: "pending",
    },
}
```

#### delete - Deletes the item
```typescript
{
    icon: "FaUserMinus",
    color: "red",
    actionType: "delete",
    showWhen: {
        field: "status",
        notEquals: "pending",
    },
    confirmModal: {
        active: true,
        titleText: "Remove this user?",
        bodyText: "This will permanently delete the record.",
        confirmText: "Remove",
        closeText: "Cancel",
    },
}
```

### Available Icons
Icons are mapped in RelatedListInput component (packages/forms/src/components/RelatedListInput.tsx:83-89):
- `FaCheck` - Checkmark (accept/approve)
- `FaTimes` - X (decline/reject)
- `FaTrash` - Trash can (delete)
- `FaUserMinus` - User with minus (remove access)
- `FaPlus` - Plus sign (add new)

To add more icons, import them and add to the iconMap.

### Color Options
Available button colors (defined in getButtonColor function):
- `green` - Success/approve actions
- `red` - Destructive/decline actions
- `blue` - Info/neutral actions
- `yellow` - Warning actions

### Conditional Rendering (showWhen)

Control when actions appear based on item data:

```typescript
// Show only when status is pending
showWhen: {
    field: "status",
    equals: "pending",
}

// Show for all statuses except pending
showWhen: {
    field: "status",
    notEquals: "pending",
}

// Show for nested field values
showWhen: {
    field: "user.role",
    equals: "admin",
}
```

### Add New Functionality

Enable "Add New" button to create related items:

```typescript
{
    name: "memberships",
    showListInput: true,
    allowAddNew: true,  // Shows "Add New" button in modal
    // ... rest of config
}
```

**Requirements:**
1. `allowAddNew: true` in config
2. Target category must have `forms.new` defined
3. Parent component must pass `createNew` callback
4. `createNew` callback automatically adds `relatedValue` and `additionalDataValues`

### Complete Example: Task Interests

```typescript
// In videography_tasks.ts config
update: {
    related: [
        {
            name: "interests",
            showListInput: true,
            allowAddNew: false, // Users apply from task list, not here
            label: "Task applications",
            relatedValue: "scopeId",
            passedValue: "_id",
            additionalDataValues: {
                scope: "tasks",
            },
            itemsTable: {
                values: [
                    { key: "Email", value: "userDisplay.email" },
                    { key: "Status", value: "status" },
                ],
            },
            statusColors: {
                pending: "yellow",
                accepted: "green",
                declined: "red",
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
                        bodyText: "The applicant will not be granted access.",
                        confirmText: "Decline",
                        closeText: "Cancel",
                    },
                },
                {
                    icon: "FaCheck",
                    color: "green",
                    actionType: "updateField",
                    field: "status",
                    value: "accepted",
                    showWhen: { field: "status", equals: "pending" },
                    confirmModal: {
                        active: true,
                        titleText: "Accept this application?",
                        bodyText: "The applicant will be granted access.",
                        confirmText: "Accept",
                        closeText: "Cancel",
                    },
                },
                {
                    icon: "FaUserMinus",
                    color: "red",
                    actionType: "delete",
                    showWhen: { field: "status", notEquals: "pending" },
                    confirmModal: {
                        active: true,
                        titleText: "Remove this user?",
                        bodyText: "This will remove the interest record.",
                        confirmText: "Remove",
                        closeText: "Cancel",
                    },
                },
            ],
        },
    ],
}
```

### Integration with Other Components

RelatedListInput is used by `RelatedItemWithList` component when:
- `showListInput: true` is set in related config
- Component receives `parentId` and `createNew` callback
- Renders instead of ArrayList or MainWithTabs

**File locations:**
- Component: `packages/forms/src/components/RelatedListInput.tsx`
- Parent: `packages/base-dashboard/src/components/lists/RelatedItemWithList.tsx`
- Example config: `apps/base-app/src/data/config/videography_tasks.ts`

## Helper Functions - ALWAYS Reuse Before Creating

### Core Principle
**Before writing ANY utility function, check if it exists in `@moix197/helpers`!**

### Essential Helpers Reference

**From `helpers/src/utils.ts`:**
```typescript
import {
    getByPath,          // Get nested object values: getByPath(obj, "user.email")
    setNestedValue,     // Set nested values: setNestedValue(obj, "user.email", "x@y.com")
    slugify,            // Convert strings to URL-safe slugs
    flattenUpdateObject // Flatten nested objects for MongoDB updates
} from "@moix197/helpers";
```

**From `helpers/src/addValuesFromConfig.ts`:**
```typescript
import {
    interpolateString,  // Replace {fieldName} with values: interpolateString("Hello {name}", data)
    runConfigActions,   // Execute lifecycle hooks
} from "@moix197/helpers";
```

### When to Create New Helpers

Only create new helpers if:
1. ✅ Functionality doesn't exist in `@moix197/helpers`
2. ✅ Will be reused in 3+ places
3. ✅ Is a pure function (no side effects)
4. ✅ Has a single, clear responsibility

**Process:**
1. Check `packages/helpers/src/` for existing functions
2. If similar exists, extend it rather than duplicate
3. Add to `utils.ts` and export
4. Document with JSDoc comments

### Example: Reusing interpolateString

```typescript
// ❌ BAD: Reimplementing interpolation
function replaceValues(template: string, data: any) {
    return template.replace(/\{([^}]+)\}/g, (_, key) => data[key]);
}

// ✅ GOOD: Using existing helper
import { interpolateString } from "@moix197/helpers";
const result = interpolateString("Hello {user.name}", data);
```

## Development Patterns

### Dashboard Data Fetching - CRITICAL PATTERN

**NEVER use raw `fetch()` for dashboard data!** Always use the `useDashboardData` hook which provides:
- ✅ Automatic caching via `DashboardDataContext`
- ✅ Real-time websocket updates via `RealtimeDashboardBridge`
- ✅ Optimized queries with deduplication
- ✅ Consistent data management across the app

#### ❌ WRONG: Using raw fetch
```typescript
// DON'T DO THIS!
const fetchNotifications = async () => {
    const response = await fetch(`/api/getData?category=notifications&filters=...`);
    const data = await response.json();
    setNotifications(data.result.value);
};
```

**Problems:**
- Bypasses caching layer
- Duplicates websocket logic
- No automatic updates
- Manual state management

#### ✅ CORRECT: Using useDashboardData hook
```typescript
import { useDashboardData } from "@moix197/dashboard";

function MyComponent() {
    const [notifications, setNotifications] = useState<any>(null);

    // Automatically: caches, deduplicates, updates via websockets
    useDashboardData(
        "notifications",           // Category name
        setNotifications,          // State setter
        false,                     // Not a single item
        null,                      // No individual filter
        { recipientId: userTenantId }  // General filters
    );

    // notifications automatically updates when data changes!
}
```

**The hook signature:**
```typescript
useDashboardData(
    category: string,                    // e.g., "notifications", "tasks", "projects"
    setData: (value: any) => void,       // Your state setter
    individualItem: string | false,      // Item ID for single item, or false
    individualFilter: object | null,     // Filter for single item lookup
    filters: object | null              // General filters for the query
)
```

#### Real-World Examples

**Example 1: Fetch all items**
```typescript
const [tasks, setTasks] = useState<any>(null);
useDashboardData("tasks", setTasks, false, null);
```

**Example 2: Fetch with filters**
```typescript
const [myTasks, setMyTasks] = useState<any>(null);
useDashboardData(
    "tasks",
    setMyTasks,
    false,
    null,
    { assigneeId: currentUserId }  // Only tasks assigned to me
);
```

**Example 3: Fetch single item**
```typescript
const [project, setProject] = useState<any>(null);
useDashboardData(
    "projects",
    setProject,
    projectId,  // The specific project ID
    null
);
```

#### How It Works Behind the Scenes

1. **DashboardDataContext** maintains cached data for each category
2. **useDashboardData** hook reads from cache if available, otherwise fetches
3. **RealtimeDashboardBridge** listens to websocket events:
   - `category:itemCreated` → adds new item to cache
   - `category:itemUpdated` → updates item in cache
   - `category:itemDeleted` → removes item from cache
4. All components using `useDashboardData` for that category automatically re-render with new data

**Result:** Single source of truth, instant updates, zero redundant API calls.

#### Component Architecture Pattern

**For presentational components (base-ui package):**
- Receive data as props
- Don't use `useDashboardData` directly
- Stay reusable and testable

**For container components (app layouts):**
- Use `useDashboardData` to fetch data
- Pass data down to presentational components
- Manage websocket subscriptions via RealtimeDashboardBridge

**Example: TopBar + Notifications**
```typescript
// ✅ Tenant Layout (container) - fetches data
import { useDashboardData } from "@moix197/dashboard";
import { TopBar } from "@moix197/base-ui";

function TenantLayout() {
    const [notifications, setNotifications] = useState<any>(null);

    useDashboardData("notifications", setNotifications, false, null, { recipientId: userTenantId });

    return <TopBar notifications={notifications || []} />;
}

// ✅ TopBar (presentational) - receives data as prop
function TopBar({ notifications }: { notifications: any[] }) {
    return <NotificationBell notifications={notifications} />;
}
```

### Notifications System - ALWAYS Use This, NEVER Use Alerts

**CRITICAL**: This project has a built-in notification system. **NEVER use `window.alert()`, `alert()`, or `confirm()`** for user feedback.

#### Notification Hook (`@moix197/notifications`)

```typescript
import { useNotifications } from "@moix197/notifications";

const { showNotification, dismissNotification } = useNotifications();
```

#### Common Patterns

**For API Responses** (Automatically styled based on `err` flag):
```typescript
const result = await postCall("/api/create", data);
showNotification(result);  // Auto-detects success/error and styles accordingly
```

**For Custom Messages**:
```typescript
// Success notification
showNotification({
    err: false,
    message: "Preset saved successfully!",
});

// Error notification
showNotification({
    err: true,
    message: "Please enter a preset name",
});

// With custom title and auto-hide duration
showNotification({
    err: false,
    title: "Upload Complete",
    message: "Your file has been uploaded",
    autoHideDuration: 3000,  // milliseconds (default: 5000)
});
```

#### Notification Interface
```typescript
interface Notification {
    err?: boolean;           // false = success (green), true = error (red)
    title?: string;          // Optional custom title (defaults to "success" or "error")
    message: string;         // Required: the message to display
    type?: string;           // Optional: custom type for styling
    autoHideDuration?: number; // Optional: milliseconds before auto-hide (default: 5000)
}
```

#### ❌ NEVER Do This
```typescript
alert("Success!");                              // ❌ NO
window.alert("Error occurred!");                // ❌ NO
confirm("Are you sure?");                       // ❌ NO (use SolidButton confirmation instead)
```

#### ✅ ALWAYS Do This
```typescript
showNotification({ err: false, message: "Success!" });           // ✅ YES
showNotification({ err: true, message: "Error occurred!" });     // ✅ YES
// For confirmations, use SolidButton's checkConfirmation prop (see below)
```

### SolidButton - Standard Button Component

**CRITICAL**: `SolidButton` is the standard button component for this project. **ALWAYS use `SolidButton`** instead of flowbite-react's `Button` or native HTML `<button>` elements for interactive actions.

#### Why SolidButton?

- ✅ Built-in loading spinner (automatically overlays when `isLoading={true}`)
- ✅ Built-in confirmation modal (no need for separate modal state)
- ✅ Consistent styling across the application
- ✅ Support for href (link buttons)
- ✅ Long-press popover support for mobile
- ✅ Proper disabled states and accessibility

#### Basic Usage

```typescript
import { SolidButton } from "@moix197/base-ui";

// Simple button
<SolidButton onClick={handleClick}>
    Click Me
</SolidButton>

// Link button
<SolidButton href="/dashboard/projects">
    View Projects
</SolidButton>
```

#### Loading State (Built-in Spinner)

**NEVER manually render "Saving..." or disable buttons during async operations.** Use the built-in `isLoading` prop:

```typescript
const [isSaving, setIsSaving] = useState(false);

const handleSave = async () => {
    setIsSaving(true);
    try {
        const result = await postCall("/api/create", data);
        showNotification(result);
    } finally {
        setIsSaving(false);
    }
};

// ✅ CORRECT: Uses built-in spinner
<SolidButton onClick={handleSave} isLoading={isSaving}>
    Save
</SolidButton>

// ❌ WRONG: Manual loading text
<SolidButton onClick={handleSave} disabled={isSaving}>
    {isSaving ? "Saving..." : "Save"}
</SolidButton>
```

**What happens with `isLoading`:**
- Shows animated spinner overlay on top of button
- Automatically disables button interaction
- Maintains button size (no layout shift)
- Uses `LoadingCont` component under the hood

#### Confirmation Modal (Built-in)

**NEVER use `window.confirm()` or manual modal state for confirmations.** Use the built-in `checkConfirmation` prop:

```typescript
// ✅ CORRECT: Built-in confirmation modal
<SolidButton
    onClick={handleDelete}
    checkConfirmation={true}
    confirmationData={{
        titleText: "Delete this preset?",
        bodyText: "This action cannot be undone.",
        confirmText: "Delete",
        closeText: "Cancel",
        actionColor: "!bg-red-600 hover:!bg-red-700",
    }}
>
    <FaTrash /> Delete
</SolidButton>

// ❌ WRONG: Manual confirm dialog
<SolidButton onClick={() => {
    if (confirm("Are you sure?")) {
        handleDelete();
    }
}}>
    Delete
</SolidButton>
```

**Confirmation Data Interface:**
```typescript
interface ConfirmationData {
    titleText?: string;      // Modal title (default: "Are you sure you want to delete this item?")
    bodyText?: string;       // Modal body text (optional)
    confirmText?: string;    // Confirm button text (default: "Yes, I'm sure")
    closeText?: string;      // Cancel button text (default: "No, cancel")
    actionColor?: string;    // Custom Tailwind classes for confirm button (optional)
}
```

#### Custom Styling

SolidButton uses Tailwind classes with `!important` for overrides:

```typescript
// Custom width
<SolidButton className="!w-auto">
    Narrow Button
</SolidButton>

// Custom colors (use ! prefix to override defaults)
<SolidButton className="!bg-gray-600 hover:!bg-gray-700">
    Cancel
</SolidButton>

// Size variants (xs, sm, md, lg)
<SolidButton size="xs">
    Small Button
</SolidButton>
```

#### Spinner Customization

```typescript
<SolidButton
    isLoading={isSaving}
    spinner={{
        size: "md",           // xs, sm, md, lg
        color: "info",        // Color variant
        className: "!bg-third" // Custom overlay background
    }}
>
    Save
</SolidButton>
```

#### Complete Example: Save with Loading + Confirmation

```typescript
import { SolidButton } from "@moix197/base-ui";
import { useNotifications } from "@moix197/notifications";
import { useState } from "react";

function MyComponent() {
    const [isSaving, setIsSaving] = useState(false);
    const { showNotification } = useNotifications();

    const handleSave = async () => {
        setIsSaving(true);
        try {
            const result = await postCall("/api/create", data);
            showNotification(result);
        } catch (error) {
            showNotification({ err: true, message: "Save failed" });
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async () => {
        const result = await getCall("/api/delete", { itemId }, "DELETE");
        showNotification(result);
    };

    return (
        <div className="flex gap-2">
            <SolidButton
                onClick={handleSave}
                isLoading={isSaving}
                className="!w-auto"
            >
                Save
            </SolidButton>

            <SolidButton
                onClick={handleDelete}
                checkConfirmation={true}
                confirmationData={{
                    titleText: "Delete this item?",
                    bodyText: "This cannot be undone.",
                    confirmText: "Delete",
                    closeText: "Cancel",
                    actionColor: "!bg-red-600 hover:!bg-red-700",
                }}
                className="!bg-red-600 hover:!bg-red-700 !w-auto"
            >
                Delete
            </SolidButton>
        </div>
    );
}
```

#### When NOT to Use SolidButton

Only use native `<button>` for:
- Non-interactive elements (e.g., icons in read-only lists)
- Custom-styled buttons that intentionally break design system
- Third-party library components that require specific button types

For **all other cases**, use `SolidButton`.

#### Props Reference

```typescript
interface SolidButtonProps {
    children?: React.ReactNode;
    href?: string;                    // Makes it a link button
    className?: string;               // Tailwind classes (use ! for overrides)
    size?: string;                    // xs, sm, md, lg
    onClick?: (e) => void | Promise<void>;
    disabled?: boolean;
    isLoading?: boolean;              // Shows built-in spinner
    checkConfirmation?: boolean;      // Shows built-in confirmation modal
    confirmationData?: {
        titleText?: string;
        bodyText?: string;
        confirmText?: string;
        closeText?: string;
        actionColor?: string;
    };
    spinner?: {
        size?: "xs" | "sm" | "md" | "lg";
        color?: string;
        className?: string;
    };
    popoverText?: string;             // Shows on long-press (mobile)
    title?: string;                   // HTML title attribute
}
```

**File Location**: `packages/base-ui/src/components/buttons/GeneralButtons.tsx`

### Database Operations - NEVER Use Direct Mongoose
```typescript
// ✅ Good: Use database helpers
import { addItemToDb, updateItemFromDb } from "@moix197/db";

const item = await addItemToDb({
    category: "projects",
    data: validatedData,
    models: basicModels,
    modelKey: config.data.model // For multi-config support
});

// ❌ Bad: Direct Mongoose calls
const item = await ProjectModel.create(data);
```

### API Route Security Pattern
```typescript
async function secureRoute(req: Request) {
    // 1. Authentication & authorization
    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${category}:create`],
        models: basicModels
    });

    // 2. Get tenant-specific configs
    const activeTenantConfigs = getConfigByCategory(userTenant?.tenantId?.industry);

    // 3. Validate against config (CRITICAL - never skip)
    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: activeTenantConfigs[category]?.forms["new"]
    });

    // 4. Use validated data only
    const modelKey = activeTenantConfigs[category]?.data?.model;
    const result = await addItemToDb({
        category: body.category,
        data: validatedValues, // Only validated data!
        models: basicModels,
        modelKey
    });
}
```

### Form Generation Example
```typescript
forms: {
    new: [
        {
            name: "title",
            label: "Project Title",
            type: "text",
            validation: "name",
            placeholder: "Enter title..."
        },
        {
            name: "client",
            label: "Client",
            type: "searchableSelect",
            validation: "text",
            options: "contacts", // Loads from contacts collection
            keyToUseAsValue: "_id",
            keyToDisplay: "email"
        },
        {
            name: "eventDate",
            label: "Event Date",
            type: "date",
            dateView: "full", // "full" | "month" | "year" | "month-year"
            validation: "date"
        }
    ]
}
```

## Multi-Tenant System

### Tenant Hierarchy
- **System Tenant**: Administrative access to all features
- **Industry Tenants**: weddings, gyms, custom industries
- **Data Isolation**: All models include `tenantId` for security

### Permission System
```typescript
// roles/registry.ts
weddings: {
    owner: {
        permissions: ["projects:*", "videography_projects:*", "contacts:*"]
    },
    videographer: {
        permissions: ["videography_projects:*", "assets:read"]
    }
}
```

## Development Guidelines

### Code Quality
- **ALWAYS REUSE EXISTING CODE**: Check `@moix197/helpers` before writing ANY utility function
- **Check Existing Hooks**: Use `addValue`, `newItem`, `updateItem` - never create new hook types
- **Descriptive Naming**: Use clear, self-documenting names
- **Config-Driven**: Pass configs to packages, avoid hard-coding
- **Security First**: Always validate user input, never trust frontend data
- **No Messy Routes**: Keep route handlers clean - use hooks and helpers for logic

### Package Structure
- **New Features = New Packages**: Each major feature gets its own package
- **Shared Utilities**: Common functions go in `@moix197/helpers`
- **No Direct Dependencies**: Packages shouldn't import each other (except helpers)

### Error Handling
- **NO try/catch in routes**: Let `apiHandler` handle all errors
- **Let errors bubble up**: Focus on business logic, not error handling

### Testing Strategy
- **Incremental Testing**: Add tests when updating features (not all at once)
- **Critical Paths**: Prioritize business logic and data operations
- **Package-Level**: Each package has its own test suite

## Validation System Critical Rules

### **CRITICAL**: Validation Return Values
- `{ err: false }` = "validation PASSED" - field is valid and safe to use
- `{ err: true }` = "validation FAILED" - field has errors, reject the data
- **NEVER** return `{ err: false }` for unvalidated fields - this is a major security flaw

### **Nested Field Validation**
- Fields like `event.location.name` are validated using dot notation
- Parent objects (e.g., `event`) should only pass validation if they contain nested fields
- Use `getNestedValue()` and `setNestedValue()` from `@moix197/helpers` for nested field operations
- The validation system flattens nested data for validation, then reconstructs it

### **Missing Validation Rules**
- Any field without validation rules should fail validation (security requirement)
- Exception: Parent objects of nested fields (e.g., `event` when `event.location.name` exists)
- Always add validation rules to `validationsPerField` in `formSubmission.ts`

## Payment Security
- **Frontend sends only IDs**: planId, merchantAccountId (never amounts/prices)
- **Backend validates ownership**: Ensure user/tenant owns resources
- **Use YOUR data**: Get prices from database, never trust frontend
- **Automatic encryption**: MerchantAccount credentials auto-encrypted

## Troubleshooting
- **Build failures**: Check `npm run lint`
- **Missing permissions**: Update `roles/registry.ts`
- **Config not showing**: Verify category name matches config name
- **Multi-config issues**: Ensure `model` field points to correct collection

## Backend Validation with fromDbValues

### Dynamic Collection Validation
Use `{fieldName}` syntax to validate against dynamic collections:

```typescript
beforeNew: [{
    type: "addValue",
    fromDbValues: [{
        name: "{scope}",  // Dynamic: uses value from scope field
        dynamicData: [{ key: "_id", value: "scopeId" }],
        skipNotFound: false,  // Throws error if item doesn't exist
        valuesToUse: []  // Just validate, don't extract values
    }]
}]
```

**Security Benefit**: Prevents users from creating records with fake/invalid foreign keys.

**Example Use Case**: Validate that `scopeId` actually exists in the `scope` collection before creating an Interest record.

### fromDbValues Features

**Static Collection:**
```typescript
fromDbValues: [{
    name: "projects",  // Hardcoded collection
    dynamicData: [{ key: "_id", value: "projectId" }],
    valuesToUse: [{ key: "projectTitle", value: "title" }]
}]
```

**Dynamic Collection:**
```typescript
fromDbValues: [{
    name: "{scope}",  // Uses scope field value
    dynamicData: [{ key: "_id", value: "scopeId" }],
    valuesToUse: []
}]
```

**Array Enrichment:**
```typescript
fromDbValues: [{
    name: "userTenants",
    arrayField: "assignees",  // Array to enrich
    matchKey: "subjectId",    // Field in array items
    batchLookup: true,
    valuesToUse: [
        { key: "display.name", value: "display.name" },
        { key: "display.email", value: "display.email" }
    ]
}]
```

## Access Control System

### Visibility System
Controls which users can see specific data items based on configurable rules.

#### How It Works
- **Query-Level Filtering**: Visibility is enforced at the MongoDB query level for performance
- **User Context**: Uses `userTenant._id` (not `userToken.id`) for assignee matching
- **Simple Access Check**: User can see items where they are creator, owner, or assignee

```typescript
// Visibility query structure
{
  $or: [
    { createdBy: userTenant._id },
    { mirroredCreatedBy: userTenant._id },
    { owner: userTenant._id },
    { mirroredOwner: userTenant._id },
    { "assignees.subjectId": userTenant._id },
    { "mirroredAssignees.subjectId": userTenant._id }
  ]
}
```

#### Visibility Rules Configuration
```typescript
visibility: {
    rules: {
        private: {
            allowedRoles: [],
            allowCreator: true,
            allowOwner: true,
            allowAssignees: true,
            allowTenantOwner: true,
        },
        production_team: {
            allowedRoles: ["owner", "admin", "videographer", "editor"],
            allowCreator: true,
            allowOwner: true,
            allowAssignees: true,
            allowTenantOwner: true,
        }
    },
    availableOptions: ["private", "public", "production_team"],
    defaultVisibility: "private",
}
```

### Access Mirroring
Automatically grants access to related items when users are assigned to parent items.

#### Direct Strategy
Access is mirrored directly through a relationship field:
```typescript
{
    category: "projects",
    relationField: "projectId", // task.projectId → projects._id
    strategy: "direct",
    mirrorFields: ["assignees"],
}
```

#### Indirect Strategy
Access is mirrored to items that share a common field value:
```typescript
{
    category: "weddings",
    relationField: "projectId", // Find weddings where wedding.projectId = task.projectId
    strategy: "indirect",
    matchField: "projectId",
    mirrorFields: ["assignees"],
}
```

#### Complete Access Mirroring Configuration
```typescript
accessMirroring: {
    enabled: true,
    triggers: ["assignees"], // Which fields trigger mirroring
    targets: [
        {
            category: "projects",
            relationField: "projectId",
            strategy: "direct",
            mirrorFields: ["assignees"],
        },
        {
            category: "weddings",
            relationField: "projectId",
            strategy: "indirect",
            matchField: "projectId",
            mirrorFields: ["assignees"],
        }
    ],
}
```

#### Real-World Example
When a videographer is assigned to a task:
1. **Direct**: Gets access to the parent project (`task.projectId → projects._id`)
2. **Indirect**: Gets access to wedding with same project ID (`wedding.projectId = task.projectId`)
3. **Mirrored Fields**: `mirroredAssignees` updated on target items

### Critical Implementation Notes
- **ID Matching**: Visibility queries use `userTenant._id`, assignees store `userTenant._id`
- **Performance**: Access control happens at query level, not post-processing
- **Tenant Isolation**: All queries include `tenantId` filter
- **Security**: Never bypass visibility validation in API routes
- **Automatic Cleanup**: When assignees are removed, mirrored access is automatically cleaned up across all target categories

### Access Mirroring Cleanup (Latest Enhancement)
**Fixed Issue**: Removing assignees from projects/tasks now properly cleans up mirrored memberships.

**How It Works**:
1. **Removal Detection**: System compares old vs new assignees during updates
2. **Explicit Removal Operations**: Creates separate "remove" operations for unassigned users
3. **Comprehensive Cleanup**: Removes mirrored access from ALL target categories (projects, weddings, etc.)
4. **Count Management**: Properly decrements `taskCount` and removes memberships when count reaches zero

**Technical Implementation**:
- `buildRemovalOperationsForUpdate()` detects removed users
- Leverages existing `removeMembership()` logic for proper cleanup
- Handles both direct and indirect mirroring strategies
- Maintains data consistency across access control system

## Deployment & CI/CD

### Server Environments
- **Production**: `/home/deploy-prod` - Deploys from `main` branch
- **Staging**: `/home/deploy-staging` - Deploys from `develop` branch

### GitHub Actions Workflows

**CI Workflow** (`ci.yml`)
- Runs on all pushes/PRs to `main` and `develop`
- Validates code: lint, build, test, security audit
- Does NOT deploy - validation only

**Production Deployment** (`deploy-production.yml`)
- **Manual trigger only** - Click "Run workflow" in GitHub Actions
- **Safety confirmation** - Must type "DEPLOY" exactly
- **Requires deployment reason** for audit trail
- Deploys to `/home/deploy-prod`
- Runs: git pull, npm ci, build, PM2 reload

**Staging Deployment** (`deploy-staging.yml`)
- **Auto-deploys** on push to `develop` branch
- Deploys to `/home/deploy-staging`
- Same process as production but automatic

### Required GitHub Secrets
Add these in: `Repository Settings → Secrets and variables → Actions`

```
SSH_PRIVATE_KEY    # Full contents of your SSH private key
SERVER_HOST        # Server IP address
SERVER_USER        # SSH username (e.g., ubuntu, deploy)
SERVER_PORT        # Optional: SSH port (defaults to 22)
SERVER_PATH        # Optional: Custom deployment path (overrides defaults)
TURBO_TOKEN        # Optional: Turborepo remote cache token
TURBO_TEAM         # Optional: Turborepo team name
```

### PM2 Process Management
Uses `ecosystem.config.js` for zero-downtime deployments:
- **web-app**: Next.js application (port 3000)
- **realtime-server**: WebSocket server

```bash
pm2 start ecosystem.config.js     # Start all processes
pm2 reload ecosystem.config.js    # Zero-downtime reload
pm2 status                         # Check process status
pm2 logs                          # View logs
```

### Deployment Flow
1. **Develop features** on `develop` branch
2. **Push to develop** → Auto-deploys to staging
3. **Test on staging** environment
4. **Merge to main** → Does NOT auto-deploy
5. **Manual production deploy**:
   - Go to GitHub Actions → "Deploy to Production"
   - Click "Run workflow"
   - Type "DEPLOY" + reason
   - Approve and run

### Safety Features
- ✅ Production requires manual trigger + confirmation
- ✅ No accidental deployments from git push
- ✅ Full audit trail (who, when, why)
- ✅ CI validates all code before merge
- ✅ PM2 enables zero-downtime reloads