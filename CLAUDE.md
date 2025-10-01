# CLAUDE.md - Project Context for Claude Code

## Project Overview
**Base Template Monorepo** - A data-driven Next.js monorepo template with auto-generated CRUD operations, forms, and UI components.

## Quick Commands
```bash
npm run dev          # Start development server
npm run build        # Build all apps and packages
npm run lint         # Run ESLint (only before packaging)
pm2 start ecosystem.config.js  # Start production processes
pm2 reload ecosystem.config.js # Reload processes (zero-downtime)
```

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

## Development Patterns

### Notifications - NEVER Use window.alert
```typescript
// ✅ Good: Use useNotifications hook
import { useNotifications } from "@moix197/notifications";

const { showNotification } = useNotifications();

// For API responses (automatically handles success/error styling)
const result = await postCall("/api/endpoint", data);
showNotification(result);

// For custom messages
showNotification({
    err: false,
    message: "Operation completed successfully!"
});

showNotification({
    err: true,
    message: "Something went wrong!"
});

// ❌ Bad: Browser alerts
window.alert("Success!");
alert("Error occurred!");
```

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
- **ALWAYS REUSE EXISTING CODE**: Check for similar functionality before creating new
- **Descriptive Naming**: Use clear, self-documenting names
- **Config-Driven**: Pass configs to packages, avoid hard-coding
- **Security First**: Always validate user input, never trust frontend data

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

## Custom Actions for Field Lists

**Use Case**: Execute backend operations from field list UI (e.g., creating tasks from wedding segments)

**Architecture**: Custom actions use a `hookType` identifier that triggers backend hooks via API calls, maintaining proper security and validation.

### ❌ WRONG: Never execute backend code on frontend
```typescript
customActions: [{
    label: "Create Tasks",
    onClick: async (item) => {
        // This tries to run backend code on frontend - WILL FAIL
        await runConfigActions(...);
    }
}]
```

### ✅ CORRECT: Use hookType for backend operations
```typescript
customActions: [{
    label: "Create Tasks",
    title: "Create tasks for this segment",
    icon: FaTasks,
    hookType: "segmentTaskSync", // References backend hook
}]
```

### Complete Custom Action Flow

**1. Config Structure**: Define custom actions with `hookType`
```typescript
// In weddings.ts config
forms: {
    update: {
        fieldList: [{
            name: "segments",
            customActions: [{
                label: "Create Tasks",
                icon: FaTasks,
                hookType: "segmentTaskSync",
            }]
        }]
    }
},
segmentHooks: {
    segmentTaskSync: {
        type: "segmentTaskSync",
        taskTemplates: [{
            kind: "shoot",
            title: "Shoot {kind} session",
            description: "Capture {kind} at {location.name}",
            priority: "high",
            estimateMin: 120,
        }],
        syncFields: ["startAt", "endAt", "location"]
    }
}
```

**2. Frontend Handling**: `QuickMenuWithIcons` detects `hookType` and makes API call
```typescript
if (action.hookType) {
    // Makes secure API call to backend
    const response = await fetch("/api/create", {
        method: "POST",
        body: JSON.stringify({
            customActionType: action.hookType,
            relatedItemData: item, // The segment data
            category: "tasks",
            data: {}
        })
    });
}
```

**3. Backend Processing**: `/api/create` route handles custom actions
```typescript
if (body.customActionType) {
    const customConfig = getCustomActionConfig(body.customActionType);
    // Executes hook with proper authentication & validation
    await runConfigActions({
        config: [customConfig],
        values: body.relatedItemData,
        user: userToken,
        cb: operationCallback, // Actually creates database records
        models: basicModels
    });
}
```

### Security Features
- ✅ **Authentication**: All custom actions go through `requireUserWithRole`
- ✅ **Validation**: Backend validates all data before processing
- ✅ **Permission Checks**: Users need appropriate permissions for target category
- ✅ **Tenant Isolation**: Actions respect tenant boundaries

### Supported Hook Types
- `segmentTaskSync`: Creates tasks from wedding segments with templates
- *Extensible*: Add new hook types to `runConfigActions` as needed

### Custom Action Rules
1. **NEVER** put backend code in `onClick` functions in configs
2. **ALWAYS** use `hookType` to reference backend hooks
3. **DEFINE** hooks in config's `segmentHooks` or similar sections
4. **ENSURE** proper permissions exist for the target category (e.g., `tasks:create`)
5. **TEST** custom actions thoroughly as they bypass normal form validation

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