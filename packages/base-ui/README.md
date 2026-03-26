# @moix197/base-ui

Shared UI component library for the platform. Built on shadcn primitives with project-specific components on top.

---

## SideNav

The `SideNav` component renders the dashboard sidebar. It is config-driven: nav items are built from category configs in `apps/base-app/src/data/config/` and passed down through the dashboard layout.

### Props (`SideNavProps`)

| Prop | Type | Description |
|------|------|-------------|
| `navItems` | `NavItem[]` | Navigation items to render |
| `workspaceData` | `object` | Workspace switcher data (items, active item, callback) |
| `user` | `object` | Current user info (name, email, role, image) |
| `logo` | `{ src, alt }` | Logo displayed in the header |
| `title` | `string` | App name displayed above the workspace switcher |
| `className` | `string` | Additional CSS classes |
| `activeTenantId` | `string` | Current tenant ID |
| `isLoading` | `boolean` | Shows skeleton loader when true |

### NavItem

Each nav item in the sidebar:

```typescript
type NavItem = {
  href?: string;           // Navigation link
  label: string;           // Display label
  icon?: FC<SVGProps>;     // Icon component (react-icons)
  onClick?: () => void;    // Click handler (for items without href)
  navParent?: string;      // Parent group key (makes this a child item)
  navOrder?: number;       // Sort order within its level
  categoryKey?: string;    // Unique identifier
  routeCategory?: string;  // Matched against URL params for active state
  actions?: NavAction[];   // Action buttons on the parent item (see below)
};
```

### Nav item types

**Regular items** — Top-level links. Active state is shown with a left border (`border-l-third`) and `bg-sidenav-active` background.

**Collapsible parents** — Items that have children (via `navParent`). Rendered as a `Collapsible` (Radix) with `SidebarMenuSub` children. Auto-opens when a child is active. The parent shows active styling when any child is active.

**Workspace switcher** — Rendered in the `SidebarHeader` as a `DropdownMenu`. Controlled via the `workspaceData` prop, not through `navItems`.

### Collapsible nav parents (navParentDef)

To group nav items under a collapsible parent, use `navParent` and `navParentDef` in your category configs:

```typescript
// In the config that defines the parent group:
const incomingEmails = {
  data: {
    name: "incomingEmails",
    pluralName: "Inbox",
    icon: FaInbox,
    navParent: "emails",       // This item is a child of "emails"
    navOrder: 1,
    navParentDef: {            // Defines the parent group itself
      key: "emails",
      label: "Emails",
      icon: FaEnvelope,
      navOrder: 10,
      actions: [               // Optional action buttons on the parent
        { icon: FaCog, href: "emailIntegrations" }
      ],
    },
  },
};

// Other configs that belong to the same group only need navParent:
const discardedEmails = {
  data: {
    navParent: "emails",
    navOrder: 2,
    // no navParentDef needed — already defined above
  },
};
```

This produces:

```
Emails          [cog icon on hover]
  ├── Inbox
  └── Discarded
```

- `navParentDef` can be defined in multiple configs with the same `key` — the first one processed creates the parent stub
- The dashboard layout auto-injects parent stubs into the nav items array
- `actions[].href` is a category key (e.g., `"emailIntegrations"`), resolved to a full tenant path by `buildCategoryHref` in the layout

### Parent actions (NavAction)

Action buttons rendered alongside the collapsible parent trigger using shadcn's `SidebarMenuAction`:

```typescript
type NavAction = {
  icon?: FC<SVGProps>;   // Icon component
  href?: string;         // Navigation link (full path, resolved by layout)
  onClick?: () => void;  // Click handler alternative
};
```

- Actions use `showOnHover` — hidden by default, appear when hovering the parent item
- If `href` is provided, renders as a `Link`; otherwise uses `onClick`
- Use `hideFromNav: true` on configs accessible only via parent actions (e.g., email settings)

### Active state styling

| Element | Active style |
|---------|-------------|
| Regular nav item | `bg-sidenav-active` + `border-l-third` + `font-medium` |
| Collapsible parent | `bg-sidenav-active` + `font-medium` (when any child is active) |
| Child sub-item | `bg-sidenav-active` + `border-l-third` + `font-medium` |
| Hover (all items) | `hover:border-l-third/30` (faded green left border) |

### Underlying shadcn components used

- `Sidebar`, `SidebarContent`, `SidebarHeader`, `SidebarFooter` — layout structure
- `SidebarMenu`, `SidebarMenuItem`, `SidebarMenuButton` — menu items
- `SidebarMenuSub`, `SidebarMenuSubItem`, `SidebarMenuSubButton` — nested children
- `SidebarMenuAction` — action buttons alongside menu items (`showOnHover`)
- `Collapsible`, `CollapsibleTrigger`, `CollapsibleContent` — expand/collapse (Radix)
- `DropdownMenu` — workspace switcher only
