# CLAUDE.md - Project Context for Claude Code

## Project Overview
**Base Template Monorepo** - A modular Next.js-based monorepo template with reusable packages for building web applications.

## Quick Commands

### Development
```bash
npm run dev          # Start development server for all apps
npm run build        # Build all apps and packages
npm run lint         # Run ESLint on main app (only before packaging, not after builds)
```

### Testing
```bash
# No test scripts configured yet
```

### Project Structure Commands
```bash
# Navigate to main app
cd apps/base-app

# Navigate to specific package
cd packages/[package-name]
```

## Project Architecture

### Monorepo Structure
- **Root**: Turborepo configuration with workspaces
- **apps/base-app**: Main Next.js application
- **packages/**: Reusable packages for different functionalities

### Key Packages
- `@moix197/auth` (web_auth) - Authentication system
- `@moix197/dashboard` (base-dashboard) - Dashboard functionality
- `@moix197/base-ui` - Core UI components
- `@moix197/db` - Database utilities
- `@moix197/forms` - Form components and utilities
- `@moix197/notifications` - Notification system
- `@moix197/text-editor` - Rich text editor
- `@moix197/file_explorer` (cubone_explorer/filex_explorer) - File management
- `@moix197/book` - Documentation system
- `@moix197/helpers` - Utility functions (shared across all packages)
- `@moix197/next-ui` - Next.js specific UI components
- `@moix197/validation` - Form validation utilities
- `@moix197/workspaces` - Workspace management
- `@moix197/realtime-server` - Real-time server functionality
- `@moix197/payments` - Payment provider integrations (current development)

## Technology Stack

### Core
- **Framework**: Next.js 15.2.4
- **Language**: TypeScript 5
- **Package Manager**: npm 10.2.4
- **Build Tool**: Turborepo 2.4.4

### UI & Styling
- **CSS Framework**: Tailwind CSS 4.0.17
- **UI Library**: Flowbite React 0.11.5
- **Icons**: React Icons 5.5.0

### Development Tools
- **Linting**: ESLint with Next.js config
- **Type Checking**: TypeScript
- **Git**: Version controlled

## Package Scripts Analysis

### Root Level (package.json)
```bash
npm run build        # turbo run build
npm run dev          # turbo run dev --parallel
npm install          # Includes flowbite-react patch & register
```

### Main App (apps/base-app/package.json)
```bash
npm run dev          # next dev
npm run build        # next build
npm run start        # next start
npm run lint         # next lint
```

### Realtime Server (packages/realtime-server/package.json)
```bash
npm run dev          # tsx src/index.ts
npm run build        # tsc -p tsconfig.json
npm run start        # node dist/index.js
```

## Configuration Files

### ESLint
- **Location**: `eslint.config.mjs` (root)
- **Extends**: `next/core-web-vitals`, `next/typescript`

### TypeScript
- **Location**: `apps/base-app/tsconfig.json`
- **Config**: Next.js TypeScript configuration

### Tailwind CSS
- **Location**: `apps/base-app/tailwind.config.ts`
- **PostCSS**: `apps/base-app/postcss.config.mjs`

## Environment Setup

### Required Environment Variables
```env
# Database Configuration
DB_NAME=your_database_name
DB_CONN_STRING=your_mongodb_connection_string

# Google Authentication
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

# File System
UPLOADS_ROOT_PATH=path_to_your_uploads_directory

# Payment Security (Required for MerchantAccount credential encryption)
PAYMENT_ENCRYPTION_KEY=your-256-bit-encryption-key-here
PAYMENT_ENCRYPTION_SALT=your-encryption-salt-here

# MercadoPago Integration
MERCADOPAGO_WEBHOOK_URL=https://your-domain.com/api/webhooks/mercadopago
WEBHOOK_BASE_URL=https://your-domain.com

# System Configuration (for multi-tenant setup)
SYSTEM_TENANT_ID=your-system-tenant-id
SYSTEM_DEFAULT_PLAN_ID=your-default-plan-id
```

## Data-Driven Architecture

This template uses a **data-driven approach** where:
- Database tables, UI components, forms, and API endpoints are auto-generated
- Data structures defined in `./src/data` directory drive the entire system
- No manual coding required for basic CRUD operations
- Automatic form validation, search, and filtering

### Database-Level Filtering System

The template includes a comprehensive filtering system that enables database-level filtering through table columns:

#### Key Features
- **Database-Level Filtering**: Filters are applied at the MongoDB query level, not just frontend filtering
- **Auto-Generated Filter Fields**: Filter inputs are automatically generated from table column configurations
- **Real-Time Search**: 500ms debounced search with immediate UI feedback
- **Case-Insensitive**: Uses MongoDB regex for partial, case-insensitive matching
- **Security**: Filters respect user permissions and tenant isolation

#### Implementation Components

**1. API Endpoint Enhancement** (`/api/getData/route.ts`)
- Accepts `filters` parameter in URL query string
- Converts filter object to MongoDB regex queries
- Maintains all existing security and permission checks

**2. Dashboard Context Updates** (`DashboardDataContextProvider.tsx`)
- Enhanced `getAllItems()` function supports filter parameters
- Intelligent caching: filtered results bypass cache for fresh data
- Maintains backward compatibility with existing code

**3. Dashboard Data Hook** (`useDashboardData.ts`)
- Added optional `filters` parameter
- Automatic re-fetching when filters change
- Preserves all existing functionality

**4. DataFilter Component** (`packages/base-ui/src/components/filters/DataFilter.tsx`)
- Reuses existing form components (`InputText`)
- Collapsible filter panel with active filter indicators
- Debounced input for performance
- Clear individual/all filters functionality

#### Usage Example

```typescript
// Automatic integration in category pages
const filterFields = useMemo(() => {
    return categoryConfig.itemsTable.values
        .filter((field: any) => field.type !== "isActive" && field.type !== "quickMenu")
        .map((field: any) => ({
            name: field.value,
            label: field.key || field.label || field.value,
            type: "text",
            validation: "text",
            placeholder: `Filter by ${field.key || field.value}...`
        }));
}, [categoryConfig]);

// Component usage
<DataFilter
    fields={filterFields}
    onFiltersChange={handleFiltersChange}
    onClearFilters={handleClearFilters}
/>
```

#### Filter Field Generation
- Automatically generated from `itemsTable.values` configuration
- Excludes action columns (`isActive`, `quickMenu` types)
- Maps database field names to user-friendly labels
- Supports all text-based searching

#### Database Query Structure
```javascript
// Example filter conversion
filters = { "displayName": "john", "email": "gmail" }
// Becomes MongoDB query:
{
    displayName: { $regex: "john", $options: 'i' },
    email: { $regex: "gmail", $options: 'i' },
    tenantId: "user-tenant-id" // Security: always maintains tenant isolation
}
```

#### Performance Considerations
- **Debounced Input**: 500ms delay prevents excessive API calls
- **Selective Caching**: Filtered results don't interfere with cached data
- **Database Indexes**: Ensure fields used for filtering are indexed
- **Partial Matching**: Uses regex for flexible search but may impact performance on large datasets

## Development Workflow

### Adding New Features
1. Define data structure in `./src/data`
2. System auto-generates:
   - Database tables
   - API endpoints
   - UI components
   - Form validation
   - CRUD operations

### Making Changes
1. **Linting**: Only run `npm run lint` before final packaging/deployment, not after every build
2. **Building**: Test with `npm run build`
3. **Type Checking**: Handled by TypeScript compiler

## Important Notes

### Package Management
- Uses npm workspaces for monorepo management
- All internal packages use `*` for dependency versions
- External dependencies have specific versions

### Authentication
- Google OAuth integration required
- Need Google Cloud Console setup
- Authorized redirect URIs must be configured

### File Management
- Built-in file upload/download capabilities
- Multiple file explorer implementations available
- Requires `UPLOADS_ROOT_PATH` configuration

### Real-time Features
- Socket.io server package available
- Express.js backend in realtime-server package
- TypeScript with tsx for development

## Development Best Practices & Architecture Principles

### Code Quality Standards
- **Descriptive Naming**: Use clear, self-documenting variable and function names
- **Human-Readable Code**: Write code as if it will be read by other developers
- **Code Reusability**: Extract common functionality into reusable helper functions
- **Separation of Concerns**: Create dedicated packages for specific features
- **Documentation First**: Always update both CLAUDE.md and README.md with every new feature or significant change
- **Incremental Testing**: Add tests gradually as we update parts of the app (don't create all tests at once)
- **ALWAYS REUSE EXISTING CODE**: Before creating new functionality, check if similar code already exists. Reuse components, validation systems, helper functions, and patterns. Examples:
  - Use existing validation engine (`@moix197/validation`) instead of creating new validation functions
  - Extend existing components rather than duplicating functionality
  - Reuse existing helper functions from `@moix197/helpers`
  - Follow established patterns and conventions in the codebase

### Modular Package Architecture
- **New Features = New Packages**: Each major feature should be its own package
- **Package Independence**: Avoid direct package-to-package dependencies (except helpers)
- **Configuration Injection**: Pass configs from base project to packages instead of hard-coding
- **Shared Utilities**: All common functions live in `@moix197/helpers` package

### Helper Package Philosophy
```typescript
// ✅ Good: Reusable utility in helpers package
import { slugify, generateInviteToken } from "@moix197/helpers";

// ❌ Bad: Duplicating utility functions across packages
function slugify(input: string) { /* ... */ } // Don't repeat this
```

### API Development Patterns

#### Database Operations
- **NEVER use direct Mongoose calls** like `Model.findByIdAndUpdate()`, `Model.create()`, etc.
- **ALWAYS use helper functions** from `@moix197/db` package:
  - `addItemToDb()` instead of `Model.create()`
  - `updateItemFromDb()` instead of `Model.findByIdAndUpdate()`
  - `checkIfItemExistsOnDb()` for existence checks
  - These abstractions protect against future Mongoose changes

```typescript
// ✅ Good: Using database helpers
import { addItemToDb, updateItemFromDb } from "@moix197/db";

const item = await addItemToDb({
    category: "transactions",
    data: transactionData,
    models: basicModels,
});

await updateItemFromDb({
    id: itemId,
    category: "invoices",
    data: updateData,
    models: basicModels,
});

// ❌ Bad: Direct Mongoose calls
const item = await TransactionModel.create(transactionData);
await InvoiceModel.findByIdAndUpdate(itemId, updateData);
```

#### Error Handling
- **NO try/catch blocks in route functions** - the `apiHandler` handles all errors
- **Let errors bubble up** to the central error handler
- **Focus on business logic** without repetitive error handling

```typescript
// ✅ Good: Clean function without try/catch
async function createPayment(req: Request): Promise<CreateResponse> {
    const body = await req.json();
    // Business logic here - errors handled by apiHandler
    const result = await addItemToDb({ category: "payments", data: body.data });
    return { message: "Payment created", value: result };
}

// ❌ Bad: Manual error handling everywhere
async function createPayment(req: Request): Promise<CreateResponse> {
    try {
        const body = await req.json();
        // Don't do this - apiHandler handles it
    } catch (error) {
        return { err: true, message: "Error occurred" };
    }
}
```

#### Route Structure & Security Validation
- **Correct export pattern**: `apiHandler({ POST: functionName })`
- **Authentication first**: Always use `requireUserWithRole()` for protected routes
- **CRITICAL: Role-based field validation** - NEVER skip this security layer

```typescript
// ✅ Good: Complete secure route with validation
import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireUserWithRole } from "@moix197/web_auth";
import { allowedFieldsForAction } from "@moix197/web_auth/src/server/guard";
import { validateValuesFromDataModelAndReturnOnlyValidOnes } from "@moix197/validation";
import { getConfigByCategory } from "@/data/config/configs";

async function handleCreate(req: Request): Promise<any> {
    const body = await req.json();

    const { userToken, userTenant } = await requireUserWithRole({
        req,
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${body.category}:create`],
        models: basicModels,
        action: "create",
        category: body.category,
        // ... other auth config
    });

    // Get tenant-specific configs
    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry || null
    );

    // Validate values against config (for CREATE)
    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: activeTenantConfigs[body?.category]?.forms["new"],
    });

    const result = await addItemToDb({
        category: body.category,
        data: validatedValues, // Only validated values!
        models: basicModels,
    });
}

async function handleUpdate(req: Request): Promise<any> {
    const body = await req.json();

    const { userToken, userTenant } = await requireUserWithRole({
        req,
        action: "update",
        allowedSystemRoles: ["owner", "user"],
        requiredPermissions: [`${body.category}:update`],
        // ... other auth config
    });

    const activeTenantConfigs = getConfigByCategory(
        userTenant?.tenantId?.industry
    );
    const cfgForCat = activeTenantConfigs[body.category];

    // Check what fields user can modify (for UPDATE)
    const allowed = allowedFieldsForAction(
        cfgForCat,
        "update",
        {
            tenantRole: userTenant?.role,
            systemRole: userToken?.role,
        },
        {
            categoryName: body.category,
            industry: userTenant?.tenantId?.industry,
            tenantRoleKey: userTenant?.role,
        }
    );

    // Filter form definitions by allowed fields
    const allDefs = cfgForCat?.forms?.update?.values ?? [];
    const filteredDefs = allDefs.filter((f: any) => allowed.has(f.name));

    // Validate only the fields user can modify
    const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
        configs: activeTenantConfigs,
        category: body.category,
        values: body.data,
        validFields: filteredDefs,
        valueType: "update",
    });

    await updateItemFromDb({
        id: body.id,
        category: body.category,
        data: validatedValues, // Only validated values!
        models: basicModels,
    });
}

export const POST = apiHandler({ POST: handleCreate });

// ❌ Bad: Missing security validation
async function unsecureRoute(req: Request): Promise<any> {
    const body = await req.json();
    // DON'T DO THIS - bypasses all security!
    const result = await addItemToDb({
        category: body.category,
        data: body.data, // Unvalidated user input!
        models: basicModels,
    });
}
```

#### Security Validation Pattern Summary

**For CREATE operations:**
1. Use `validateValuesFromDataModelAndReturnOnlyValidOnes` with `forms["new"]`
2. This validates against config-defined fields for new items

**For UPDATE operations:**
1. Use `allowedFieldsForAction` to check user permissions
2. Filter form definitions by allowed fields
3. Use `validateValuesFromDataModelAndReturnOnlyValidOnes` with filtered fields
4. This ensures users can only modify fields they have permission for

**NEVER call database helpers without validation:**
- `addItemToDb` must receive validated data
- `updateItemFromDb` must receive validated data
- This protects against unauthorized field modification and injection attacks

#### Frontend Data Security - NEVER TRUST FRONTEND DATA

**CRITICAL PRINCIPLE: Never trust data from frontend for sensitive operations**

```typescript
// ❌ DANGEROUS: Trusting frontend data
async function unsecurePayment(req: Request) {
    const body = await req.json();

    // DON'T DO THIS - frontend can send any amount!
    const checkout = await provider.createCheckoutSession({
        amount: body.amount,        // ❌ User controlled
        currency: body.currency,    // ❌ User controlled
        description: body.description, // ❌ User controlled
    });
}

// ✅ SECURE: Get authoritative data from database
async function securePayment(req: Request) {
    const body = await req.json();

    // Only trust IDs from frontend
    const planId = body.planId;           // ✅ Just an ID
    const providerId = body.providerId;   // ✅ Just an ID

    // Get authoritative data from YOUR database
    const plans = await getDataFromDb({
        category: "plans",
        data: { _id: planId, tenantId: userTenant.tenantId },
        models: basicModels,
    });

    const providers = await getDataFromDb({
        category: "merchantAccounts",
        data: { _id: providerId, tenantId: userTenant.tenantId, status: "connected" },
        models: basicModels,
    });

    if (!plans.length || !providers.length) {
        throw new Error("Invalid plan or provider");
    }

    const plan = plans[0];
    const provider = providers[0];

    // Use YOUR data, not frontend data
    const checkout = await createCheckout({
        amount: plan.price,           // ✅ From your database
        currency: plan.currency,      // ✅ From your database
        description: plan.name,       // ✅ From your database
        provider: provider.provider,  // ✅ From your database
    });
}
```

#### Config Pattern for Database Selections

**Use dynamic options to load from database:**

```typescript
// ✅ Good: Load options from database
{
    name: "planId",
    label: "Select Plan",
    type: "select",
    validation: "text",
    options: "plans", // Loads all plans for this tenant
}

{
    name: "merchantAccountId",
    label: "Payment Provider",
    type: "select",
    validation: "text",
    options: "merchantAccounts", // Loads connected providers for this tenant
}

// ❌ Bad: Hardcoded options expose internal data
{
    name: "amount",
    type: "number", // User can input any amount!
}
```

#### Security Pattern Summary

1. **Frontend sends only IDs**: `planId`, `merchantAccountId`, `subscriptionId`
2. **Backend validates ownership**: Ensure user/tenant owns these resources
3. **Backend fetches authoritative data**: Get prices, amounts, settings from YOUR database
4. **Use YOUR data for payments**: Never trust frontend for amounts, prices, descriptions
5. **Config uses dynamic options**: `options: "categoryName"` loads from database

#### Config Lifecycle Hooks - Auto-Processing Data

**The system provides powerful lifecycle hooks to automatically process data during create operations:**

```typescript
// Example from tenants config
const configWithHooks = {
    // BEFORE creating the item - modify the data
    beforeNew: [
        {
            type: "addValue",
            modifiedValues: [
                {
                    name: "slug",        // Add a slug field
                    rule: "slug",        // Generate slug from...
                    valueToUse: "name",  // ...the name field
                }
            ]
        }
    ],

    // AFTER creating the item - create related items
    afterNew: [
        {
            type: "newItem",
            category: "userTenants",           // Create in userTenants
            insertedItemValues: {              // Use values from just-created item
                tenantId: "id",                // New tenant's ID
            },
            userValues: {                      // Use values from authenticated user
                userId: "id",                  // User's ID
                displayName: "account",        // User's account name
            },
            staticValues: {                    // Hardcoded values
                role: "owner",
                status: "active",
            },
            fromDbValues: [                    // Query database and use results
                {
                    name: "plans",             // Query plans collection
                    data: { _id: process.env.SYSTEM_DEFAULT_PLAN_ID },
                    valuesToUse: [
                        {
                            key: "appliedEntitlements",  // Field in new record
                            value: "entitlements",       // Field from plans query
                        },
                        {
                            key: "price",
                            value: "price",
                        }
                    ]
                }
            ]
        }
    ]
}
```

**How lifecycle hooks work in /api/create/route.ts:**

```typescript
// 1. Validate user input against config
const validatedValues = validateValuesFromDataModelAndReturnOnlyValidOnes({
    configs: activeTenantConfigs,
    category: body.category,
    values: body.data,
    validFields: activeTenantConfigs[body?.category]?.forms["new"],
});

// 2. Run beforeNew hooks - modify data before saving
const finalValues = await runConfigActions({
    config: activeTenantConfigs[body?.category]?.beforeNew,
    values: { ...validatedValues, ...tenantId },
    user: { ...userToken, userTenant: userTenant },
});

// 3. Create the main item
const insertedItem = await addItemToDb({
    category: body.category,
    data: finalValues,  // Use processed data
    models: basicModels,
});

// 4. Run afterNew hooks - create related items
await runConfigActions({
    config: activeTenantConfigs[body?.category]?.afterNew,
    values: insertedItem,  // Pass the created item
    user: { ...userToken, userTenant: userTenant },
    cb: addItemToDb,       // Callback for creating items
    getCb: checkIfItemExistsOnDb,  // Callback for querying
    models: basicModels,
});
```

**Use cases for lifecycle hooks:**

- **beforeNew**: Generate slugs, set defaults, calculate derived values
- **afterNew**: Create related records, set up relationships, send notifications
- **fromDbValues**: Pull data from existing records (plans, settings, etc.)

**Security benefit**: These hooks run server-side with validated data, ensuring business logic is enforced correctly regardless of frontend input.

### Configuration-Driven Development
- **Centralized Config**: All module configs in `/apps/base-app/src/config/`
- **Setup Pattern**: Use `setupAllModules()` to initialize all packages with their configs
- **Industry-Specific Configs**: Different tenant industries get different feature sets

### Multi-Tenant System Architecture

#### Tenant Hierarchy
```
System Tenant (isSystem: true)
├── Tenant A (weddings industry)
├── Tenant B (gyms industry)
└── Tenant C (custom industry)
```

#### Industry-Based Configuration
- **Weddings**: Gets books module for wedding planning
- **Gyms**: Gets transaction tracking
- **System**: Administrative access to all features
- **Common**: All tenants get users, payments, subscriptions, etc.

#### Subscription Model
- Each tenant has a subscription linked to the system tenant
- Subscriptions control feature access and limits
- Plans define entitlements and pricing

### Data-Driven Form Generation

#### Complete Config Structure Example
```typescript
// /src/data/config/tenants.ts
const tenants = {
    data: {
        name: "tenants",
        singularName: "workspace",
        pluralName: "workspaces",
        hideFromNav: true, // Hide from navigation menu
    },

    // Define what columns show in the table view
    itemsTable: {
        values: ["name", "industry", "isActive"],
        indexValueName: "", // Field used for indexing
    },

    // Actions to perform BEFORE creating new item
    beforeNew: [
        {
            type: "addValue",
            modifiedValues: [
                {
                    name: "slug", // Field to add
                    rule: "slug", // Transformation rule
                    valueToUse: "name", // Source field
                }
            ]
        }
    ],

    // Actions to perform AFTER creating new item
    afterNew: [
        {
            type: "newItem", // Create related item
            category: "userTenants", // Target config
            insertedItemValues: {
                tenantId: "id", // Use new item's ID
            },
            userValues: {
                userId: "id", // From user session
                displayName: "account", // From user session
            },
            staticValues: {
                role: "owner",
                status: "active",
            }
        },
        {
            type: "newItem",
            category: "subscriptions",
            insertedItemValues: {
                parent_id: "_id",
            },
            userValues: {
                billingAccountUserId: "id",
                displayName: "account",
            },
            staticValues: {
                status: "active",
                tenantId: process.env.SYSTEM_TENANT_ID,
                parentModel: "tenants",
                ownerType: "tenant",
                planId: process.env.SYSTEM_DEFAULT_PLAN_ID,
            },
            // Query DB and use values from found items
            fromDbValues: [
                {
                    name: "plans", // Collection to query
                    data: { _id: process.env.SYSTEM_DEFAULT_PLAN_ID },
                    valuesToUse: [
                        { key: "appliedEntitlements", value: "entitlements" },
                        { key: "appliedLimits", value: "limits" },
                        { key: "price", value: "price" },
                        { key: "currency", value: "currency" }
                    ]
                }
            ]
        }
    ],

    forms: {
        defaultValues: {
            isActive: false,
            isSystem: false,
        },

        // Create new item form
        new: [
            {
                name: "name",
                label: "Workspace name",
                placeholder: "Enter your workspace name here",
                type: "text",
                validation: "name",
            },
            {
                name: "industry",
                label: "Industry",
                type: "select",
                validation: "text",
                defaultValue: "weddings",
                options: [
                    { value: "weddings", name: "Weddings" },
                    { value: "gyms", name: "Gyms" },
                ],
            }
        ],

        // Update item form
        update: {
            // Related items (foreign key relationships)
            related: [
                {
                    name: "userTenants", // Related config
                    relatedValue: "tenantId", // Foreign key field
                    passedValue: "_id", // This item's field
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            {
                                key: "email",
                                value: "displayName",
                                className: "!col-span-4",
                            },
                            {
                                key: "role",
                                value: "role",
                                className: "!col-span-1 sm:justify-center",
                            }
                        ]
                    }
                },
                {
                    name: "invites", // Another related config
                    relatedValue: "tenantId",
                    passedValue: "_id",
                    showAsArrayList: true,
                    useDrawerToUpdate: true,
                    itemsTable: {
                        values: [
                            { key: "email", value: "account", className: "!col-span-5" },
                            { key: "role", value: "role", className: "sm:justify-center !col-span-1" },
                            { key: "status", value: "status", className: "sm:justify-center !col-span-1" },
                            { key: "expires", type: "date", value: "expiresAt", className: "sm:justify-center !col-span-1" }
                        ]
                    }
                }
            ],

            // Update form fields
            values: [
                {
                    name: "isActive",
                    statusLabels: ["active", "inactive"],
                    type: "updateToggle",
                    validation: "boolean",
                }
            ]
        }
    }
}
```

#### Config Features Explained

**Data Definition**
- `name`: Database collection name
- `singularName`/`pluralName`: UI display names
- `hideFromNav`: Control navigation visibility

**Table Generation**
- `itemsTable.values`: Columns to display in list view
- Automatic sorting, filtering, and pagination

**Lifecycle Hooks**
- `beforeNew`: Transform data before saving (e.g., slug generation)
- `afterNew`: Create related items or perform actions after save

**Action Types**
- `addValue`: Add/transform fields before save
- `newItem`: Create related database entries

**Value Sources**
- `insertedItemValues`: From the newly created item
- `userValues`: From authenticated user session
- `staticValues`: Hard-coded values
- `fromDbValues`: Query database and use results

**Form Generation**
- `forms.new`: Create item form fields
- `forms.update.values`: Update form fields
- `forms.update.related`: Related data management

**Field Types**
- `text`: Text input
- `select`: Dropdown with options
- `updateToggle`: Boolean toggle switch
- `date`: Date picker

**Relationships**
- `related`: Foreign key relationships to other configs
- `arrayList`: Arrays within the same document (e.g., book pages)
- `showAsArrayList`: Display as manageable list
- `useDrawerToUpdate`: Edit in slide-out panel

**Automatic Generation Features**
- **Forms**: Generated from config definitions with validation
- **Tables**: Auto-generated list views with sorting/filtering
- **API Endpoints**: CRUD operations created automatically
- **Validation**: Built-in validation rules
- **Relationships**: Related data handling and foreign key management
- **Lifecycle Actions**: Automated workflows on create/update/delete

#### Form Validation Patterns

**Validation Timing Strategy**
The form validation system uses different timing strategies based on the validation type to provide optimal user experience:

```typescript
// Email validation - Only on blur to avoid interrupting typing
{
    name: "email",
    label: "Email Address",
    type: "text",
    validation: "email", // Validates only when user leaves field
}

// Other validations - Real-time on typing
{
    name: "username",
    label: "Username",
    type: "text",
    validation: "alphanumeric", // Validates on every keystroke
}
```

**Validation Types and Timing**
- `email`: **Blur-only validation** - Prevents error messages while user is typing
- `text`, `alphanumeric`, `number`, `name`: **Real-time validation** - Immediate feedback
- `date`, `price`: **Real-time validation** - Format guidance while typing

**Implementation Details**
```typescript
// In InputText component
function validate(newValue: any, validationValue = validation, isBlurEvent = false) {
    // Skip email validation on typing, only validate on blur
    if (validationValue === 'email' && !isBlurEvent) {
        return false;
    }
    // ... rest of validation logic
}

// onBlur handler
onBlur={(e) => {
    // Validate emails on blur
    if (validation === 'email') {
        validate(e.target.value, validation, true);
    }
    // Only clear error if email is valid or not an email field
    if (validation !== 'email' || !validateEmail(e.target.value).err) {
        setError("");
    }
}}
```

**Why This Pattern?**
- **Email validation**: Emails are naturally invalid while being typed (user@gm...), so validating on keystroke creates poor UX
- **Format validations**: Phone numbers, dates, prices benefit from real-time feedback for format guidance
- **Text validations**: Alphanumeric, name fields need immediate feedback to prevent invalid characters

**Adding New Validation Types**
1. Add validation function to `packages/validation/src/utils/formTyping.ts`
2. Register in `validationFuncs` object in `InputText.tsx`
3. Consider if it should be blur-only (like email) or real-time
4. For blur-only validations, add condition to the `validate` function

#### Date Input Component

**Date Selection with Multiple Views**
The `InputDate` component provides flexible date selection using Flowbite React's Datepicker with different calendar view modes:

```typescript
// Full date picker (default)
{
    name: "eventDate",
    label: "Event Date",
    type: "date",
    dateView: "full", // Shows day/month/year calendar
    placeholder: "Select event date..."
}

// Year only picker
{
    name: "graduationYear",
    label: "Graduation Year",
    type: "date",
    dateView: "year", // Shows year selection view
    minDate: new Date(2000, 0, 1),
    maxDate: new Date(2030, 11, 31)
}

// Month picker
{
    name: "favoriteMonth",
    label: "Favorite Month",
    type: "date",
    dateView: "month", // Shows month selection view
}

// Month and year picker
{
    name: "employmentStart",
    label: "Employment Start",
    type: "date",
    dateView: "month-year", // Shows month selection view
    autoHide: true
}
```

**Available Props:**
- `dateView`: "full" | "month" | "year" | "month-year" (controls calendar view mode)
- `minDate`/`maxDate`: Date range restrictions
- `autoHide`: Auto-close calendar after selection (default: true)
- `weekStart`: First day of week (default: 1 for Monday)

**Date Storage Format:**
- All date views store as ISO date string (YYYY-MM-DD) for database compatibility
- Frontend displays the date based on the selected view mode
- Automatically handles Date object to ISO string conversion on save

**Styling**: Custom dark theme matching existing form components with proper hover states and selection indicators.

### Package Communication Pattern

#### ✅ Correct: Config Injection
```typescript
// In setupFileExplorer.ts
setFileExplorerConfig({
    customFileSystemModel: fileSystemModel,
    environment: "supabase"
});
```

#### ❌ Incorrect: Direct Package Dependencies
```typescript
// Don't do this - packages shouldn't import each other
import { getUserData } from "@moix197/auth";
```

### Payment Integration Package Structure
The `@moix197/payments` package follows the standard package structure:

```
packages/payments/
├── package.json           # Package configuration
├── index.ts              # Main export file - exports everything needed
└── src/                  # Source code directory
    ├── helpers.ts        # Package-specific helpers only
    ├── components/       # Payment-related UI components
    ├── providers/        # Payment provider integrations
    └── types/           # TypeScript type definitions
```

#### Package Development Guidelines

**index.ts Pattern**
```typescript
// Export everything that needs to be available to other packages
export * from "./src/components";
export * from "./src/providers";
export * from "./src/types";
// Don't export package-specific helpers unless truly needed elsewhere
```

**Helper Function Guidelines**
- **Package-specific helpers**: `src/helpers.ts` - Only for functions used exclusively within this package
- **Shared helpers**: `@moix197/helpers` - For functions that might be reused in other packages or base app
- **Decision criteria**: If unsure, start with package-specific and move to shared helpers if needed elsewhere

**Example Helper Placement**
```typescript
// ✅ Package-specific (src/helpers.ts)
function validatePaymentAmount(amount: number): boolean { /* */ }
function formatPaymentProviderName(provider: string): string { /* */ }

// ✅ Shared (@moix197/helpers)
function formatCurrency(amount: number, currency: string): string { /* */ }
function generateTransactionId(): string { /* */ }
```

**Setup Integration**
1. **Create Package**: `packages/payments/`
2. **Setup Config**: `apps/base-app/src/config/setupPayments.ts`
3. **Add to Setup**: Include in `setupAllModules()`
4. **Use Shared Helpers**: Import utilities from `@moix197/helpers`
5. **Config-Driven**: Pass payment provider configs from base app

### Database Schema Patterns

#### Multi-Tenant Data Isolation
```typescript
// Every model includes tenantId for data isolation
{
    tenantId: { type: Types.ObjectId, ref: "Tenant", required: true, index: true },
    // ... other fields
}
```

#### Provider-Agnostic Design
```typescript
// Support multiple payment providers
provider: { type: String, enum: ["mercadopago", "paypal"], required: true }
credentials: { type: Schema.Types.Mixed, default: {} } // Automatically encrypted
```

### Payment Security Implementation

#### Automatic Credential Encryption
The MerchantAccount model automatically encrypts sensitive credentials:

```typescript
// Mongoose middleware handles encryption transparently
MerchantAccountSchema.pre("save", function(next) {
    // Encrypts credentials before saving to database
    // Uses tenant-specific encryption for additional security
});

MerchantAccountSchema.post(["find", "findOne"], function(docs) {
    // Automatically decrypts credentials when reading
    // Forms and configs work unchanged
});
```

#### Encryption Features
- **AES-256-GCM**: Industry-standard encryption with authentication
- **Tenant-Specific Keys**: Each tenant gets unique encryption derived from their ID
- **PBKDF2 Key Derivation**: 100,000 iterations for key strengthening
- **Transparent Operation**: No changes needed in forms or data configs
- **Graceful Degradation**: Returns empty object if decryption fails

#### Security Best Practices
- Environment-based key management (never hardcode keys)
- Authenticated encryption prevents tampering
- Tenant isolation even if encryption keys are compromised
- Audit logging for encryption operations

## Testing Strategy

### Current Approach
- **No comprehensive test suite yet** - tests will be added incrementally
- **Test as we go**: Add tests when updating/refactoring existing features
- **Focus on critical paths**: Prioritize tests for business logic and data operations
- **Package-level testing**: Each package should have its own test suite

### Testing Guidelines
- **Unit Tests**: For helper functions and utilities
- **Integration Tests**: For config-driven form generation and database operations
- **E2E Tests**: For complete user workflows (tenant creation, payments, etc.)
- **Test Naming**: Use descriptive test names that explain the behavior being tested

### When to Add Tests
1. **New Features**: Add basic tests for new packages/features
2. **Bug Fixes**: Add regression tests when fixing bugs
3. **Refactoring**: Add tests before major refactoring to ensure behavior preservation
4. **Critical Business Logic**: Payment processing, user authentication, data validation

## Documentation Standards

### Keep Updated
- **CLAUDE.md**: Technical documentation for Claude Code and development context
- **README.md**: Human developer documentation for onboarding and understanding
- **Package README files**: Individual package documentation and usage examples
- **Config comments**: Inline documentation in complex config files

### Documentation Requirements
- **New Features**: Document in both CLAUDE.md and README.md
- **API Changes**: Update relevant documentation immediately
- **Configuration Changes**: Document new config options and examples
- **Architecture Changes**: Update architectural diagrams and explanations

## Troubleshooting

### Common Issues
- **Build failures**: Check TypeScript errors with `npm run lint`
- **Environment**: Verify all required env vars are set
- **Dependencies**: Run `npm install` in root for workspace setup
- **Flowbite**: Post-install script handles patching automatically
- **Package Config**: Ensure all packages are properly configured in `setupAllModules()`
- **Tenant Access**: Verify user has proper tenant permissions for data access
- **Missing Tests**: Add tests incrementally as you work on features (don't create all at once)

### File Locations
- **Main app source**: `apps/base-app/src/`
- **Package sources**: `packages/[package-name]/src/` or `packages/[package-name]/`
- **Configuration**: `/apps/base-app/src/config/` for package setups
- **Data Configs**: `/apps/base-app/src/data/config/` for form/table definitions
- **Models**: `/apps/base-app/src/data/models/` for database schemas
- **Helpers**: `/packages/helpers/src/` for shared utilities
- **Environment**: `.env.local` in root directory