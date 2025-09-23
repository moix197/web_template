# Base Template Monorepo

> ⚠️ **Work in Progress**: This is an ongoing development project and is not yet a finished product. Features and documentation are being actively developed and may change.

A modular Next.js-based monorepo template with reusable packages for building web applications.

## 📋 Quick Start

```bash
# Install dependencies
npm install

# Start development server
npm run dev

# Build for production
npm run build
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Project Structure

//pretier-ignore
├── apps/
│ └── base-app/ # Main Next.js application
└── packages/
│ ├── base-dashboard/ # Dashboard functionality
│ ├── base-ui/ # Core UI components
│ ├── book/ # Book/documentation system
│ ├── cubone_explorer/ # File management system
│ ├── db/ # Database utilities
│ ├── filex_explorer/ # Alternative file management system
│ ├── forms/ # Form components and utilities
│ ├── next-ui/ # Next.js specific UI components
│ ├── notifications/ # Notification system
│ ├── scroll-animation/ # Scroll-based animations
│ ├── text_editor/ # Rich text editor package
│ ├── validation/ # Form validation utilities
│ └── web_auth/ # Authentication package

## Features

- 🏗️ **Monorepo Structure**: Using Turborepo for efficient package management
- 🎨 **UI Components**: Reusable components built with Tailwind CSS and Flowbite
- 📝 **Forms**: Flexible form system with validation
- 🗄️ **File Management**: Built-in file explorer with upload capabilities
- 🔐 **Authentication**: User authentication system
- 📊 **Dashboard**: Configurable dashboard system
- 📱 **Responsive Design**: Mobile-first approach
- 🌗 **Dark Mode**: Built-in dark mode support

## Data-Driven Architecture

This template was built with modularity as a core principle from the ground up. The entire system is designed to be data-driven, making it incredibly flexible and easy to customize.

### The Power of Data-Driven Design

The dashboard and all its components are automatically generated based on data structures defined in the `./src/data` directory. This means:

- 🎯 **Zero Code Changes**: You don't need to write any code to add new features
- 📊 **Automatic UI Generation**: The system automatically creates:
  - Database tables and operations
  - Menu items and navigation
  - Forms for data input and editing
  - List views and detail pages
  - Search and filter functionality
  - CRUD operations

### How It Works

1. Define your data structure in `./src/data`
2. The system automatically:
   - Creates necessary database tables
   - Generates API endpoints
   - Builds UI components
   - Sets up form validation
   - Implements data operations

### Example

```typescript
// ./src/data/products.ts
export const products = {
	name: "products",
	fields: {
		name: { type: "string", required: true },
		price: { type: "number", required: true },
		description: { type: "text" },
		category: { type: "select", options: ["Electronics", "Clothing", "Books"] },
	},
};
```

This simple definition automatically creates:

- A products table in the database
- A products section in the dashboard
- Create/Edit forms with validation
- List view with sorting and filtering
- API endpoints for all operations

### Benefits

- 🚀 **Rapid Development**: Add new features in minutes, not days
- 🔄 **Consistent UI**: All generated components follow the same design patterns
- 🛠️ **Maintainable**: Changes to the data structure automatically propagate through the system
- 📱 **Responsive**: All generated components are mobile-friendly
- 🔒 **Secure**: Built-in validation and security measures

## Getting Started

1. **Installation**

```bash
npm install
```

2. **Environment Configuration**

Create a `.env.local` file in the root directory with the following variables:

```env
# Database Configuration
DB_NAME=your_database_name
DB_CONN_STRING=your_mongodb_connection_string

# Google Authentication
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

# File System
UPLOADS_ROOT_PATH=path_to_your_uploads_directory
```

Required environment variables:

- `DB_NAME`: Name of your MongoDB database
- `DB_CONN_STRING`: MongoDB connection string (e.g., `mongodb://localhost:27017`)
- `GOOGLE_CLIENT_ID`: Google OAuth client ID for authentication
- `GOOGLE_CLIENT_SECRET`: Google OAuth client secret for authentication
- `UPLOADS_ROOT_PATH`: Absolute path to the directory where uploaded files will be stored

Note: For Google Authentication to work, you need to:

1. Create a project in the Google Cloud Console
2. Enable the Google OAuth API
3. Create OAuth 2.0 credentials
4. Add your application's domain to the authorized domains
5. Configure the authorized redirect URIs (e.g., `http://localhost:3000/api/auth/callback/google` for development)

6. **Development**

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

4. **Build**

```bash
npm run build
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/basic-features/font-optimization) to automatically optimize and load Inter, a custom Google Font.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js/) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/deployment) for more details.

## Package Configuration

### Base App

The main Next.js application that ties all packages together. Configure your app by:

- Setting up environment variables
- Configuring dashboard items
- Customizing themes

### Packages

#### base-dashboard

Configurable dashboard system:

- Custom layouts
- Data management
- Navigation

#### base-ui

Core UI components including:

- Buttons
- Navigation
- Tables
- Layout components

#### book

Documentation and book system:

- Markdown support
- Table of contents
- Search functionality

#### cubone_explorer

File management system:

- File upload/download
- Directory navigation
- File preview

#### db

Database utilities:

- Connection management
- Query builders
- Migration tools

#### filex_explorer

Alternative file management system:

- Advanced file operations
- Custom file types
- Extended preview capabilities

#### forms

Comprehensive form handling system with:

- **Input Components**: Text, number, email, password, textarea
- **Select Components**:
  - Basic select dropdown
  - Searchable select with filtering
  - Multi-select searchable with chips
- **Date Components**: Flexible date picker with multiple view modes
  - Full date selection (day/month/year)
  - Year-only selection
  - Month-only selection
  - Month-year combination
- **Advanced Components**: Radio buttons, toggles, file uploads
- **Validation**: Real-time and blur-based validation
- **Multi-step forms**: Wizard-style form progression
- **Auto-generation**: Forms generated from configuration objects

#### next-ui

Next.js specific UI components:

- Server components
- Client components
- Next.js specific hooks

#### notifications

Notification system:

- Toast messages
- Alert components
- Notification center

#### scroll-animation

Scroll-based animations:

- Scroll triggers
- Animation presets
- Performance optimized

#### text_editor

Rich text editor package:

- WYSIWYG editing
- Markdown support
- Custom plugins

#### validation

Form validation utilities:

- Schema validation
- Custom validators
- Error handling

#### web_auth

Authentication system:

- User management
- Role-based access
- Session handling

## Development

### Adding New Features

1. Create a new package in the `packages` directory
2. Add it to the workspace in root `package.json`
3. Import and use in the base app

### Styling

- Uses Tailwind CSS
- Configure theme in `tailwind.config.ts`
- Follows design system conventions

## API Documentation

### Data Configuration API

The system uses JSON configuration files to automatically generate forms, tables, and CRUD operations. Each entity is defined by a configuration object.

#### Basic Configuration Structure

```typescript
const entityConfig = {
    data: {
        name: "collection_name",           // Database collection
        singularName: "Display Name",     // Singular form for UI
        pluralName: "Display Names",      // Plural form for UI
        hideFromNav: boolean             // Hide from navigation
    },

    itemsTable: {
        values: ["field1", "field2"],     // Columns to display in table
        indexValueName: "field"          // Field for indexing
    },

    forms: {
        new: [/* form fields */],         // Create form configuration
        update: {                        // Update form configuration
            values: [/* form fields */],
            related: [/* related entities */]
        }
    }
}
```

#### Form Field Types

```typescript
// Text Input
{
    name: "fieldName",
    label: "Display Label",
    type: "text",
    validation: "name|email|text",
    placeholder: "Enter value..."
}

// Select Dropdown
{
    name: "fieldName",
    label: "Display Label",
    type: "select",
    options: [
        { value: "option1", name: "Option 1" },
        { value: "option2", name: "Option 2" }
    ]
}

// Toggle Switch
{
    name: "fieldName",
    type: "updateToggle",
    statusLabels: ["active", "inactive"]
}

// Date Picker with Multiple Views
{
    name: "fieldName",
    label: "Display Label",
    type: "date",
    dateView: "full|year|month|month-year",  // Controls date format
    placeholder: "Select date...",
    minDate: new Date(2000, 0, 1),          // Optional: minimum date
    maxDate: new Date(2030, 11, 31),        // Optional: maximum date
    autoHide: true,                         // Auto-close after selection
    weekStart: 1                            // Week start (1=Monday, 0=Sunday)
}

// Searchable Select with Filter
{
    name: "fieldName",
    label: "Display Label",
    type: "searchableSelect",
    options: "categoryName",                // Dynamic from database
    keyToUseAsValue: "_id",
    keyToDisplay: "name",
    placeholder: "Search and select..."
}

// Multi-Select with Search
{
    name: "fieldName",
    label: "Display Label",
    type: "multiSearchableSelect",
    options: "categoryName",                // Dynamic from database
    validation: "text",                     // Validates each selected item
    keyToUseAsValue: "_id",
    keyToDisplay: "name",
    placeholder: "Select multiple options..."
}
```

#### Lifecycle Hooks

```typescript
// Before creating new item
beforeNew: [
    {
        type: "addValue",
        modifiedValues: [
            {
                name: "slug",
                rule: "slug",
                valueToUse: "name"
            }
        ]
    }
]

// After creating new item
afterNew: [
    {
        type: "newItem",
        category: "targetConfig",
        insertedItemValues: { targetField: "sourceField" },
        userValues: { userId: "id" },
        staticValues: { status: "active" }
    }
]
```

#### Related Data Configuration

```typescript
related: [
    {
        name: "configName",              // Target configuration
        relatedValue: "foreignKey",     // Foreign key field
        passedValue: "localField",      // Local field to match
        showAsArrayList: true,          // Display as list
        useDrawerToUpdate: true,        // Edit in drawer
        itemsTable: {
            values: [
                {
                    key: "displayName",
                    value: "dataField",
                    className: "!col-span-4"
                }
            ]
        }
    }
]
```

### Environment Variables

```env
# Database
DB_NAME=your_database_name
DB_CONN_STRING=mongodb://localhost:27017

# Authentication
GOOGLE_CLIENT_ID=your_google_client_id
GOOGLE_CLIENT_SECRET=your_google_client_secret

# File Storage
UPLOADS_ROOT_PATH=/path/to/uploads
NEXT_PUBLIC_SUPABASE_URL=your_supabase_url
NEXT_PUBLIC_SUPABASE_ANON_KEY=your_supabase_key

# System Configuration
SYSTEM_TENANT_ID=system_tenant_id
SYSTEM_DEFAULT_PLAN_ID=default_plan_id

# Payment Encryption (Required for secure credential storage)
PAYMENT_ENCRYPTION_KEY=your-256-bit-encryption-key-here
PAYMENT_ENCRYPTION_SALT=your-encryption-salt-here
```

### Payment Credentials Security

The system automatically encrypts sensitive payment credentials using AES-256-GCM encryption:

**How it works:**
- Credentials are encrypted before saving to database
- Each tenant gets tenant-specific encryption (additional security layer)
- Automatic decryption when reading from database
- Your forms and config work unchanged - encryption is transparent

**Required for payment providers:**
- Mercado Pago: `mp_access_token`, `mp_user_id`
- PayPal: `pp_client_id`, `pp_client_secret`, `pp_merchant_id`

**Security features:**
- AES-256-GCM encryption with authentication
- Tenant-specific key derivation
- PBKDF2 key strengthening (100,000 iterations)
- Graceful fallback if decryption fails

### Payment API Endpoints

#### Create Checkout Session

**Endpoint:** `POST /api/payments/checkout`

**Authentication:** Required (user must have `payments:create` permission)

**Request Body:**
```typescript
{
    provider: "mercadopago",           // Payment provider
    amount: number,                   // Amount in currency units
    currency: string,                 // Currency code (e.g., "ARS", "USD")
    kind: "one_time" | "recurring",   // Payment type
    successUrl: string,               // Redirect URL on success
    cancelUrl: string,                // Redirect URL on cancel
    invoiceId?: string,               // Optional invoice ID
    subscriptionId?: string,          // Optional subscription ID
    description?: string,             // Payment description
    customerEmail?: string            // Customer email (defaults to user email)
}
```

**Response:**
```typescript
{
    message: "Checkout session created successfully",
    data: {
        sessionId: string,            // Internal session ID
        approvalUrl: string           // URL to redirect user for payment
    }
}
```

**Usage Example:**
```typescript
const response = await fetch('/api/payments/checkout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
        provider: "mercadopago",
        amount: 100.00,
        currency: "ARS",
        kind: "one_time",
        successUrl: "https://myapp.com/success",
        cancelUrl: "https://myapp.com/cancel",
        description: "Premium subscription"
    })
});

const { data } = await response.json();
// Redirect user to data.approvalUrl
window.location.href = data.approvalUrl;
```

#### MercadoPago Webhook Handler

**Endpoint:** `POST /api/webhooks/mercadopago`

**Authentication:** None (external webhook)

**Features:**
- Receives payment notifications from MercadoPago
- Automatically creates/updates transactions (idempotent)
- Updates invoice status (pending/paid/void)
- Updates checkout session status
- Broadcasts real-time updates to frontend
- Multi-tenant support (finds correct tenant automatically)

**Webhook Configuration in MercadoPago:**
```
Notification URL: https://yourdomain.com/api/webhooks/mercadopago
Events: payment.updated
```

**Required Environment Variables:**
```env
# MercadoPago Integration
MERCADOPAGO_WEBHOOK_URL=https://yourdomain.com/api/webhooks/mercadopago
WEBHOOK_BASE_URL=https://yourdomain.com

# Realtime Server (for broadcasting payment updates)
REALTIME_URL=http://localhost:4001
WS_SECRET=your-websocket-secret
```

#### Payment Flow Overview

1. **Create Checkout Session:**
   - Frontend calls `/api/payments/checkout`
   - Backend creates MercadoPago preference
   - Returns approval URL for user redirection

2. **User Payment:**
   - User completes payment on MercadoPago
   - MercadoPago sends webhook to `/api/webhooks/mercadopago`

3. **Webhook Processing:**
   - Validates payment details
   - Creates/updates transaction record
   - Updates invoice status
   - Broadcasts real-time update to frontend

4. **Frontend Updates:**
   - Receives real-time payment status via WebSocket
   - Updates UI automatically without page refresh

#### Real-time Payment Events

The system broadcasts payment events via the realtime-server:

**Event:** `payment:statusUpdated`
```typescript
{
    tenantId: string,
    transactionId: string,
    invoiceId: string,
    paymentStatus: "pending" | "completed" | "failed",
    invoiceStatus: "pending" | "paid" | "void",
    updatedAt: string
}
```

**Frontend Integration:**
```typescript
// Listen for payment updates
socket.on('payment:statusUpdated', (data) => {
    if (data.invoiceId === currentInvoiceId) {
        updatePaymentStatus(data.paymentStatus);
        if (data.invoiceStatus === 'paid') {
            showSuccessMessage();
        }
    }
});
```

### Package Configuration

To configure a new package, create a setup file in `/apps/base-app/src/config/`:

```typescript
// setupNewPackage.ts
import { setPackageConfig } from "@package/name";

function setupNewPackage() {
    setPackageConfig({
        // Package-specific configuration
        customModel: yourModel,
        environment: "production"
    });
}

export { setupNewPackage };
```

Then add to `setupAllModules.ts`:

```typescript
import { setupNewPackage } from "./setupNewPackage";

function setupAllModules() {
    setupFileExplorer();
    setupAuth();
    setupMailer();
    setupNewPackage(); // Add new package
}
```

## Deployment

This template is production-ready and can be deployed to any platform that supports Next.js applications. The recommended deployment platform is Vercel, as it provides the best integration with Next.js.

### Deployment Steps

1. **Prepare Your Environment**

   - Set up all required environment variables in your deployment platform
   - Ensure your database is accessible from the deployment environment
   - Configure Google OAuth credentials for production

2. **Build and Deploy**

   - The template includes all necessary build configurations
   - No additional setup is required for deployment
   - The build process will automatically handle all dependencies

3. **Post-Deployment**
   - Verify all environment variables are correctly set
   - Test authentication flow
   - Check file upload functionality
   - Monitor database connections

## License

MIT License
