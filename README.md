# Base Template Monorepo

> ⚠️ **Work in Progress**: This project is under active development.

**A data-driven Next.js monorepo that auto-generates CRUD operations, forms, and UI components from simple configuration files.**

## 🚀 Quick Start

```bash
npm install     # Install dependencies
npm run dev     # Start development server
npm run build   # Build for production
```

Open [http://localhost:3000](http://localhost:3000) to see your app.

## 📁 Project Structure

```
├── apps/
│   └── base-app/           # Main Next.js application
└── packages/
    ├── auth/               # Authentication system
    ├── dashboard/          # Dashboard functionality
    ├── db/                 # Database operations
    ├── validation/         # Form validation
    ├── payments/           # Payment integrations
    ├── base-ui/            # Core UI components
    └── helpers/            # Shared utilities
```

## ⚡ Core Features

-   🏗️ **Data-Driven Architecture**: Define configs, get full CRUD automatically
-   🔄 **Multi-Config Support**: Multiple workflows sharing same database
-   🎨 **Auto-Generated UI**: Forms, tables, and validation from configs
-   🔐 **Multi-Tenant Security**: Role-based permissions with data isolation
-   👁️ **Visibility System**: Query-level access control with configurable rules
-   🔗 **Access Mirroring**: Automatic permission propagation to related items
-   💳 **Payment Integration**: Secure payment processing with auto-encryption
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
        new: [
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

### 2. The System Auto-Generates

-   ✅ Database model with MongoDB/Mongoose
-   ✅ API endpoints (`/api/create`, `/api/update`, `/api/getData`)
-   ✅ Dashboard UI with create/edit forms
-   ✅ Data validation and security checks
-   ✅ Search, filter, and pagination

## 🔧 Advanced Features

### Multi-Config Single Database

Perfect for industry-specific workflows:

```typescript
// Wedding planner projects
const weddingPlannerProjects = {
    data: {
        name: "wedding-planner-projects",
        model: "projects", // ← Same database table
    },
    forms: {
        new: [
            { name: "weddingDate", type: "date" },
            { name: "venue", type: "text" },
            { name: "guestCount", type: "number" },
        ],
    },
};

// Videography projects
const videographyProjects = {
    data: {
        name: "videography-projects",
        model: "projects", // ← Same database table
    },
    forms: {
        new: [
            { name: "shootDate", type: "date" },
            { name: "equipment", type: "text" },
            { name: "deliverables", type: "text" },
        ],
    },
};
```

### Hierarchical Navigation

Create nested, expandable navigation menus with dual-purpose interaction and automatic prefetching:

**Parent Configuration:**

```typescript
// ./src/data/config/video_projects.ts
const video_projects = {
    data: {
        name: "video_projects",
        pluralName: "Video Projects",
        icon: FaCamera,
        menuPosition: 1, // Position in nav
    },
    // ... rest of config
};
```

**Child Configurations:**

```typescript
// ./src/data/config/videography_tasks.ts
const videography_tasks = {
    data: {
        name: "videography_tasks",
        pluralName: "Video Tasks",
        navParent: "video_projects", // ← Nest under parent
        navOrder: 1, // ← Order within parent (optional)
    },
};

// ./src/data/config/weddings.ts
const weddings = {
    data: {
        name: "weddings",
        pluralName: "Weddings",
        navParent: "video_projects", // ← Same parent
        navOrder: 2,
    },
};
```

**Navigation Result:**

```
🏠 Home
📹 Video Projects [clickable + expandable]
  ✅ Video Tasks
  💍 Weddings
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
-   has_data - Data association (project → wedding)
-   member_of - Access membership (userTenant → scope)

Auto-Creation:
Relationships are automatically created via afterNew hooks with recursive execution:

-   **Tasks**: Creates `child_of` relationship to parent
-   **Weddings**: Creates `has_data` relationship to project
-   **Memberships**: Creates `member_of` relationship to scope
-   **Applied Addons**: Creates `applied_to` relationship to parent
-   **Applied Plans**: Creates `applied_to` relationship to parent

**Recursive Hook Execution**:
Nested items now automatically trigger their own afterNew hooks!

Example - Creating a videography project:
1. Project created (depth 0)
2. Project's afterNew → creates task with `triggerAfterHooks: true` (depth 1)
3. Task's afterNew → creates relationship automatically (depth 2) ✅
4. Project's afterNew → creates wedding with `triggerAfterHooks: true` (depth 1)
5. Wedding's afterNew → creates relationship automatically (depth 2) ✅
6. Project's afterNew → creates membership with `triggerAfterHooks: true` (depth 1)
7. Membership's afterNew → creates relationship automatically (depth 2) ✅

Configuration:
```typescript
afterNew: [
    {
        type: "newItem",
        category: "tasks",
        triggerAfterHooks: true,  // Enable recursive hooks
        staticValues: { scope: "projects" },
        insertedItemValues: { scopeId: "_id" }
    }
]
```

Safety features:
- Max depth: 3 levels (prevents infinite recursion)
- Transaction integrity: All operations atomic
- Full rollback on any error

**Auto-Deletion**:
Relationships automatically cleaned up on deletion via afterDelete hooks:

```typescript
afterDelete: [
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "from.id": "_id",        // Field reference - resolves to actual ID
            "from.kind": "tasks",    // Static value - used as-is
        }
    },
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "to.id": "_id",
            "to.kind": "tasks",
        }
    }
]
```

All deletions execute in atomic transactions - either ALL succeed or ALL rollback.

Query Helpers:
```typescript
import { getRelationships, getRelatedItems } from '@moix197/helpers';

// Get all relationships for an item
const rels = await getRelationships({
    tenantId, entityKind: 'tasks', entityId: taskId,
    direction: 'from', // or 'to' or 'both'
    models
});

// Get related items directly
const projects = await getRelatedItems({
    tenantId, entityKind: 'tasks', entityId: taskId,
    direction: 'from', relType: 'child_of',
    targetKind: 'projects', models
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
            industry: "wedding_videography",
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

### deleteItem Hook Type

Automatically delete related items when a record is deleted:

```typescript
afterDelete: [
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "from.id": "_id",        // Resolves to deleted item's ID
            "from.kind": "tasks",    // Static value
        }
    },
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "to.id": "_id",
            "to.kind": "tasks",
        }
    }
]
```

**Filter Resolution Rules**:
- **Static values**: Used as-is (e.g., `"tasks"`, `"userTenants"`)
- **Field references (with `_`)**: Resolved from deleted item (e.g., `"_id"` → actual ID)
- **Field references (without `_`)**: Resolved if field exists in deleted item (e.g., `"userId"` → actual user ID)

**Transaction Safety**:
All delete operations (main item + hook deletions) execute atomically in a MongoDB transaction:
- If ANY deletion fails, ALL deletions rollback
- No orphaned data
- Clean error messages

**Example - Complete Cleanup**:
```typescript
// When a membership is deleted:
afterDelete: [
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "from.id": "userId",        // membership.userId
            "from.kind": "userTenants",
        }
    },
    {
        type: "deleteItem",
        category: "relationships",
        filter: {
            "to.id": "userId",
            "to.kind": "userTenants",
        }
    },
    {
        type: "broadcastRefetch",  // Non-delete hooks run after transaction
    }
]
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

## 📅 Flexible Date Tracking System

The system supports **flexible, industry-specific date milestones** through a `dates` array, while maintaining root-level dates for common queries.

### Why Flexible Dates?

Different industries need different date milestones:

-   **Weddings**: Lead date, booked date, ceremony date, reception date
-   **Gyms**: Membership start, trial end, renewal date
-   **Video Production**: Shoot date, edit due, delivery date
-   **Consulting**: Discovery call, proposal sent, contract signed, project start

### Model Structure

Both **Projects** and **Tasks** support flexible dates:

```typescript
// DateEntry interface (shared by both models)
interface DateEntry {
    _id?: ObjectId;
    kind: string;        // "lead" | "booked" | "event" | "ceremony" | custom
    label?: string;      // Human-readable: "Lead created", "Wedding ceremony"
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
const ceremonyDate = getDateByKind(wedding.dates, "ceremony");
console.log(ceremonyDate?.utc); // Date object
console.log(ceremonyDate?.label); // "Wedding ceremony"
console.log(ceremonyDate?.tz); // "America/Chicago"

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

**Wedding Videography**:

```typescript
// Wedding project with multiple ceremony dates
const weddingProject = {
    title: "Smith Wedding",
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
            kind: "ceremony",
            label: "Wedding ceremony",
            utc: new Date("2025-06-20T18:00:00"),
            tz: "America/Chicago",
        },
        {
            kind: "reception",
            label: "Reception start",
            utc: new Date("2025-06-20T19:00:00"),
            tz: "America/Chicago",
        },
    ],
};
```

**Gym Membership**:

```typescript
// Gym member project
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
            label: "Initial fitness assessment",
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

-   **Authentication**: Google OAuth integration
-   **Authorization**: Role-based permissions per tenant
-   **Data Isolation**: All data filtered by `tenantId`
-   **Input Validation**: Config-driven validation rules
-   **Payment Security**: Auto-encrypted merchant credentials

### Permission Example

```typescript
// roles/registry.ts
weddings: {
    owner: {
        permissions: ["projects:*", "contacts:*", "payments:*"]
    },
    videographer: {
        permissions: ["videography_projects:*", "assets:read"]
    }
}
```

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
PAYMENT_ENCRYPTION_KEY=your-256-bit-key
SYSTEM_TENANT_ID=your-system-tenant-id

# File Uploads
UPLOADS_ROOT_PATH=/path/to/uploads
```

## 📦 Available Packages

| Package               | Purpose        | Key Features                            |
| --------------------- | -------------- | --------------------------------------- |
| `@moix197/auth`       | Authentication | Google OAuth, role management           |
| `@moix197/dashboard`  | Dashboard UI   | Auto-generated interfaces               |
| `@moix197/db`         | Database       | CRUD operations, multi-tenant           |
| `@moix197/validation` | Validation     | Form validation engine                  |
| `@moix197/payments`   | Payments       | Multi-provider support                  |
| `@moix197/mailer`     | Email          | Amazon SES integration, lifecycle hooks |
| `@moix197/base-ui`    | UI Components  | Reusable components                     |
| `@moix197/helpers`    | Utilities      | Shared functions, lifecycle hooks       |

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
            allowedRoles: ["owner", "admin", "videographer"],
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
    category: "weddings",
    relationField: "projectId",     // Use task.projectId as match value
    strategy: "indirect",
    matchField: "projectId",        // Find weddings where wedding.projectId = task.projectId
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
            category: "weddings",
            relationField: "projectId",     // Indirect: task.projectId = wedding.projectId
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

**Real-World Example**: When a videographer is assigned to a task:

1. **Direct mirroring**: Gets access to parent project (`task.projectId → projects._id`)
2. **Indirect mirroring**: Gets access to sibling wedding (`task.projectId = wedding.projectId`)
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

#### POST `/api/create`

Create new items with lifecycle hooks and access mirroring.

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

-   Requires `{category}:update` permission
-   Validates tenant ownership of all items
-   Uses same field validation as single update
-   Backend helper: `bulkUpdateDocuments()` in `@moix197/db`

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
    error: "Custom action type 'invalidHook' not found in 'weddings' hooks";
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

## 🔧 Custom Actions API

Execute backend operations from field list UI elements (e.g., create tasks from wedding segments).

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

Complete list of required and optional environment variables:

```env
# Database
DB_CONN_STRING=your_mongodb_connection_string
DB_NAME=your_database_name

# Authentication
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret
NEXTAUTH_SECRET=your_nextauth_secret
NEXTAUTH_URL=http://localhost:3000

# Email (Amazon SES)
AWS_SES_ACCESS_KEY_ID=your-aws-access-key-id
AWS_SES_SECRET_ACCESS_KEY=your-aws-secret-access-key
AWS_SES_REGION=us-east-2                            # AWS region (e.g., us-east-1, us-east-2, eu-west-1)
EMAIL_FROM=noreply@yourdomain.com                  # Verified sender email in AWS SES

# Security
PAYMENT_ENCRYPTION_KEY=your-256-bit-encryption-key  # For merchant account credentials
PAYMENT_ENCRYPTION_SALT=your-encryption-salt

# System
SYSTEM_TENANT_ID=your-system-tenant-id              # Admin tenant ID
UPLOADS_ROOT_PATH=path_to_uploads_directory         # File upload directory

# Optional
NEXT_PUBLIC_APP_URL=https://your-app-url.com        # For payment redirects
```

## 🔧 Quick Commands

### Development

```bash
npm install              # Install dependencies
npm run dev              # Start development server (port 3000)
npm run build            # Build all packages and apps
npm run lint             # Run ESLint checks
```

### Production (PM2)

```bash
pm2 start ecosystem.config.js      # Start all processes
pm2 reload ecosystem.config.js     # Zero-downtime reload
pm2 stop ecosystem.config.js       # Stop all processes
pm2 status                          # Check process status
pm2 logs                            # View logs
pm2 logs web-app                    # View specific app logs
```

### Database

```bash
mongosh                             # Connect to MongoDB shell
rs.status()                         # Check replica set status
```

## 🚀 Deployment & CI/CD

### Server Environments

-   **Production**: `/home/deploy-prod` - Deploys from `main` branch
-   **Staging**: `/home/deploy-staging` - Deploys from `develop` branch

### GitHub Actions Workflows

**CI Workflow** (`ci.yml`)

-   Runs on all pushes/PRs to `main` and `develop`
-   Validates code: lint, build, test, security audit
-   Does NOT deploy - validation only

**Production Deployment** (`deploy-production.yml`)

-   **Manual trigger only** - Click "Run workflow" in GitHub Actions
-   **Safety confirmation** - Must type "DEPLOY" exactly
-   **Requires deployment reason** for audit trail
-   Deploys to `/home/deploy-prod`
-   Runs: git pull, npm ci, build, PM2 reload

**Staging Deployment** (`deploy-staging.yml`)

-   **Auto-deploys** on push to `develop` branch
-   Deploys to `/home/deploy-staging`
-   Same process as production but automatic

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

-   **web-app**: Next.js application (port 3000)
-   **realtime-server**: WebSocket server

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

-   ✅ Production requires manual trigger + confirmation
-   ✅ No accidental deployments from git push
-   ✅ Full audit trail (who, when, why)
-   ✅ CI validates all code before merge
-   ✅ PM2 enables zero-downtime reloads

## 🐛 Troubleshooting

### Build Failures

-   **Issue**: `npm run build` fails
-   **Fix**: Run `npm run lint` to identify errors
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
-   **Example**: `model: "projects"` for both wedding-planner-projects and videography-projects

### Database Connection

-   **Issue**: Can't connect to MongoDB
-   **Fix**: Verify replica set is configured and running
-   **Check**: Connection string includes `?replicaSet=rs0`

### Payment Integration

-   **Issue**: PayPal/MercadoPago errors
-   **Fix**: Verify merchant account credentials are correct
-   **Check**: Environment has `PAYMENT_ENCRYPTION_KEY` set

## 📚 Example Industries

### Wedding Industry

-   **Planners**: Event management workflows
-   **Photographers**: Shoot scheduling and galleries
-   **Videographers**: Production tracking
-   **Vendors**: Service coordination

### Service Industries

-   **Gyms**: Member management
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

1. Create a tunnel by runing this command in a terminal ssh -L 27018:localhost:27017 deploy-staging@94.72.117.179 -N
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

**Built with ❤️ using Next.js, TypeScript, and MongoDB**
