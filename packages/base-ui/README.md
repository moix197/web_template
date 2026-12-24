# @moix197/base-ui

Shared UI component library for the platform. Built on shadcn primitives with project-specific components on top.

---

## Adding components from shadcn registry

To add a new shadcn component to this package, run:

```bash
cd packages/base-ui
npx shadcn add <component-name> --dry-run
```

The `--base radix` flag is no longer available in shadcn CLI 4. All components added from the registry use the project's configured style (components.json) and our configured component paths (`@/components`, `@/lib/utils`, etc.).

**Always review the dry-run output first** using `--diff` to inspect changes:

```bash
npx shadcn add <component-name> --dry-run --diff <file-path>
```

**Important:** Never overwrite existing components without review. The registry may update import paths (e.g., relative `../../lib/utils` becomes absolute `@/lib/utils`) and component formatting. After confirming changes are acceptable, apply with:

```bash
npx shadcn add <component-name>
```

---

## Exports overview

Everything is exported from the `@moix197/base-ui` barrel. Components with their own section below are not repeated here.

**Shadcn primitives** (`src/components/ui`): `Textarea`, `Calendar`, `Separator`, `ScrollArea` / `ScrollBar`, `Spinner`, `Skeleton`, `Switch`, `RadioGroup` / `RadioGroupItem`, `Toaster` and `toast` (sonner; import both from here, never `toast` from `sonner`: a second installed copy has its own state and its messages are never shown), `Blockquote`, `Rating` / `RatingStar` (`value`, `max`, `size`), `Alert` / `AlertTitle` / `AlertDescription`, `Collapsible*`, `Popover*`, `Card*`, `Tooltip*` (`TooltipTrigger`, `TooltipContent`, `TooltipProvider`, `TooltipArrow`), `Command*` (`CommandDialog`, `CommandInput`, `CommandList`, `CommandEmpty`, `CommandGroup`, `CommandItem`, `CommandShortcut`, `CommandSeparator`), `Sheet*` (`SheetPortal`, `SheetOverlay`, `SheetTrigger`, `SheetClose`, `SheetContent`, `SheetHeader`, `SheetFooter`, `SheetTitle`, `SheetDescription`), `DropdownMenu*` (trigger, content, item, checkbox/radio item, label, separator, shortcut, group, portal, sub, sub trigger/content, radio group), `ShadcnSelect` + `Select*` parts (the shadcn select; `Select` is the simple `options` wrapper), `ShadcnSidebar` + `Sidebar*` parts, `SidebarProvider`, `useSidebar`.

`Calendar` runs on react-day-picker 10 (`classNames.month_grid` replaced v9 `table`); it keeps local additions to the registry file (`locale` prop, `--cell-radius` styling). Re-pull with `npx shadcn add calendar` (no `--base`) and re-apply them.

**Forms / inputs**: `Button` (shadcn button with Flowbite-compatible props), `Label`, `Input`, `Checkbox`, `Select` (`options`, `value`, `onValueChange`), `Combobox` (searchable select, `ComboboxOption`; `id` for its label), `DatePicker` (`value`, `onChange`, `minDate`, `maxDate`; `id` and `labelledBy` for its label), `CalculatedNumberInput` (computes its value from sibling fields via `calculation: "priceWithTaxAndDiscount" | "priceWithTaxDiscountAndQuantity"`), `PriceCalculationBreakdown` (base + tax - discount x quantity = total), `DataFilter`, `PresetManager` (saved filter presets).

**Buttons**: `SolidButton`, `BasicButton`, `CloseButton` (`label` required for aria, `variant: "ghost" | "danger"`), `ThemeToggle`, `FileUploadButton`, `PayPalButton` (`planId`, `merchantAccountId`, `activeTenant`, `mode`, `onSuccess`, `onError`; after a failure it shows the message above the buttons, and reopens PayPal when the capture route answers `data.retry: "same_order"`), `toConfirmationModalTexts`.

**Display**: `Badge`, `StatusBadge` (`status` string mapped to a color), `Avatar` (`img`, `name` initials fallback), `TrueFalseWithIcons`, `SaveStatusIndicator` (`saveState` from `useAutoSave`), `LoadingCont` (`isLoading` wrapper with spinner), `HoverTooltip`, `AutoCarousel` (testimonial carousel), `ImageSmoother` (overlay), `ValuesSwitcher`, `TitleXl` / `TitleLg` (`as="h1"` for the title of a page) / `TitleSection`, `CategoryPageHeader` (`icon`, `title`, `itemCount`, `action`), `ScrollableContainer`, `ListSkeleton`, `SideNavSkeleton`, `ContentAreaSkeleton`, `TimelineList` (timeline variant of `TableHover`, same `ItemListProps` plus `highlight`).

**Layout / navigation**: `Tabs` / `TabItem` / `TabsRef` (Flowbite-style compat tabs; `asChild` when the `title` of a tab is a link, so that the link is the tab), `GenericTabs` / `GenericTabItem` (`variant: "default" | "underline" | "pills"`), `TopBar`, `UserMenu`, `SectionNavigator` (floating section jump menu), `PublicNavbar`, `Footer`, `FAQ`, `SectionLayout`, `SectionWithContent`, `GenericDropdown`, `DropdownButton` (`DropdownAction[]` with optional `confirmModal`), `SortToggle`, `CommandPalette` / `CommandPaletteFAB` (quick navigation incl. related items), `DrawerBasic` (`openDrawer`, `position`), `Modal` / `ModalHeader` / `ModalBody` / `ModalFooter` (Flowbite-compat), `GenericModal` (`isOpen`, `onClose`, `title`).

**Domain components**: `SelectionGrid`, `CommentList` / `CommentCard` / `InlineCommentForm` (comments with mentions), `FileListDisplay`, `FilePreviewModal`, `PDFExtractionModal`, `AlertBanner` (`type`, `title`, `description`, `action`, `onDismiss`), `ExpiryAlert`, `ScheduledItemAlert`, `PendingPaymentAlert`.

**Hooks / providers / helpers**: `ThemeProvider` / `useTheme`, `useFileDownload` (`downloadFile({ url, filename })`), `useAutoSave` (the fields of a page save one after the other, so two quick changes of one person never clash on the server; the browser warns before the page is left while one still waits), `saveInOrder(save)` (the same order for a save without a field; never call it inside another save), `useKeyboardShortcut(key, callback, { cmd, ctrl, shift, alt })`, `useRelatedItems(category, item, tenantSlug, context)` (parent/sibling items for the command palette), `useCustomActionHandler({ activeTenantId, category })`, `shouldShowAction(item, action)` (evaluates `showWhen`), `getStatusBadgeColor` / `getStatusBorderColor` (status string to badge color / border class), `isReactNodeValue` / `toRenderableNode` / `toDateValue` (value coercion for table cells), `mergeObjects`, `delay`, `debounce`.

---

## Shared fetch helpers — `getCall` / `postCall` and session invalidation

`getCall(url, params?, method?)` and `postCall(url, content, type?)` (`src/utils/helpers.ts`) return the parsed JSON body as `unknown` (read it with `readProperty` from `@moix197/helpers`, `notificationFromResponse` or `toAutoSaveResult`; nothing validates it) (or `{ err: true, error }` on a network/parse failure). Every response is passed to `reportApiResponse(status, body)` (`src/utils/sessionInvalidation.ts`): a 401 with `code: "session_invalid"` (banned / deleted / expired session) runs the handler registered with `setSessionInvalidHandler(fn | null)` **once per page load** (`notifySessionInvalid()`), so parallel failing calls cannot loop or repeat. With no handler registered (public pages) nothing happens. A plain 403 never matches. `useDashboardData` fetches through these helpers. The base-app dashboard registers the handler via `SessionInvalidationListener` (`@moix197/auth`), which signs out to `/login`.

---

## QuickMenuWithIcons

Action menu component used in list rows and form-section headers. Renders up to 2 inline icon-buttons and an overflow `DropdownButton` for the rest. Handles `updateField`, `delete`, `backendAction`, and `hookType` action types. Now barrel-exported from `@moix197/base-ui`.

### Props (key)

| Prop | Type | Required | Description |
|------|------|----------|-------------|
| `item` | `TItem extends ActionItem` (`DataRecord & { _id? }`) | Yes | The record being acted on (generic: callbacks receive the same type) |
| `customActions` | `readonly QuickMenuAction[]` | No (default `[]`) | `CustomActionDef` with locale-resolved texts (`ResolvedCustomAction`), or a code action `{ onClick(item, index) }` (`CodeCustomAction`) |
| `category` | `string` | No | Category name for the active record |
| `activeTenantId` | `string` | No | Active tenant ID |
| `config` | `QuickMenuConfig` | No | Locale-resolved category configs (reads `forms.update.values`, `customActionHooks`) |
| `existingValues` | `DataRecord \| readonly DataRecord[] \| null` | No | Parent values for template rendering / `useDataFromParent`: a record, a nested list section's rows, or `null` |
| `relatedDataByCategory` | `Record<string, unknown[]>` | No (default `{}`) | Related data keyed by category — tolerates `{}` without crash |
| `deleteItemCb` | `function` | No | Delete callback — rendered only when provided |
| `editItemCb` | `function` | No | Edit/view callback — rendered only when provided |

---

## SectionBorder

Collapsible section wrapper with controlled and uncontrolled persistence modes.

### Props (`SectionBorderProps`)

| Prop | Type | Required | Description |
|------|------|----------|-------------|
| `children` | `React.ReactNode` | Yes | Section body content |
| `title` | `string` | No | Section heading; required to enable the collapsible header |
| `collapsible` | `boolean` | No | Enables expand/collapse behavior (default: `false`) |
| `defaultExpanded` | `boolean` | No | Initial open state when no persisted value exists (default: `true`) |
| `sectionId` | `string` | No | Unique key for this section; required for persistence |
| `pageKey` | `string` | No | Category prefix for the localStorage key (e.g. `"projects"`) |
| `persistState` | `boolean` | No | Enable state persistence (default: `true`) |
| `getPersistedState` | `(sectionId: string) => boolean` | No | Controlled mode: read on every render to seed and re-sync the open state |
| `onPersistState` | `(sectionId: string, isOpen: boolean) => void` | No | Controlled mode: called on every user toggle with the new open state |
| `badge` | `BadgeConfig` | No | Optional badge in the header |
| `required` | `boolean` | No | Prevents collapsing (default: `false`) |
| `headerActions` | `HeaderAction[]` | No | Action buttons rendered in the section header |
| `headerContent` | `React.ReactNode` | No | Custom components inserted in the header |
| `className` | `string` | No | Additional CSS classes on the wrapper |

### Controlled vs uncontrolled persistence

**Controlled mode** — active when both `getPersistedState` AND `onPersistState` are provided together with `sectionId` and `persistState={true}`:

- `getPersistedState(sectionId)` seeds the initial open/closed state on mount and is re-read on every render to re-sync (see "Load-time re-sync" below). It must return `boolean`.
- `onPersistState(sectionId, isOpen)` is called **on user interaction only** — specifically inside the `handleOpenChange` event handler immediately after the local state is updated. It is **never** called on mount, on effect re-runs, or when the callback identity changes due to a re-render. This makes it safe under React StrictMode's double-invocation of effects.
- localStorage is NOT written in controlled mode.

**Uncontrolled mode** — active when either callback is absent (or both are absent):

- The component reads its initial state from `localStorage` via `getLocalStorage` from `@moix197/helpers`.
- On every user toggle, the new state is persisted to `localStorage` via `setLocalStorage` from `@moix197/helpers`. The write is skipped on the first render (guarded by an internal `hasMounted` ref) to avoid writing back the seeded value on mount.
- The storage key is derived from `pageKey` and/or `sectionId`.

### Persistence fire contract

```
mount          →  onPersistState: NEVER called
callback swap  →  onPersistState: NEVER called
user toggle    →  onPersistState: called exactly once with (sectionId, newOpenState)
StrictMode     →  onPersistState: 0 calls on mount; 1 call per user toggle
```

### Load-time re-sync (controlled mode)

When the persisted state lives in an async-loaded source (e.g. a DB-backed
preferences document), `getPersistedState` returns the default-open value at
mount because the document has not resolved yet. A box that is CLOSED in the
store would therefore render OPEN and never self-correct.

To fix this, `SectionBorder` re-reads `getPersistedState(sectionId)` on every
render and runs a `useEffect` keyed on the returned **boolean value** (not the
callback identity):

- On mount the value equals the seeded state → no change.
- When the document resolves and the value transitions (e.g. `true → false`),
  the effect fires once and corrects `isExpanded`.
- The effect is value-keyed, so it **never re-runs while the value is
  unchanged** — an in-flight user toggle is never clobbered by a re-render that
  produces a new callback identity but the same value.
- In **uncontrolled mode** the derived value is `null`, so the effect
  early-returns on every render and the localStorage path is entirely
  unaffected.
- StrictMode double-invocation passes the same value twice → idempotent.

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

---

## TableHover

The `TableHover` component (`src/components/tables/TableHover.tsx`) renders a config-driven data grid. It is the default display mode for `ArrayList`.

### Props (`ItemListProps<TRow>`)

`TableHover`, `StackedList` and `TimelineList` share `ItemListProps<TRow>` (`src/components/tables/tableTypes.ts`; `TRow extends TableRow`, i.e. a `DataRecord` with optional `_id` / `_isPending`). `data` accepts `null`; `config` is the locale-resolved config map (`TableConfig`); `customActions` is `readonly QuickMenuAction[]`. The table below lists the props:

| Prop | Type | Description |
|------|------|-------------|
| `data` | `readonly TRow[] \| null \| undefined` | Rows to display |
| `valuesToUse` | `readonly TableColumn[] \| undefined` | Columns: a `TableValue` definition (`key`, optional `value` path, `label`, `type`, ...) or a bare value path string, which `columnDef()` normalises to `{ key: path, value: path }` so it renders, filters and sorts like the object form in all three views. `undefined` renders no column |
| `initialLimit` | `number` | Max items before "Show all" button appears |
| `indexOffset` | `number` | Row index offset (default: 0). Used by ArrayList when rendering grouped data so callbacks receive the correct flat-array index |
| `cb` | `(item, index) => void` | Row click callback |
| `deleteItemCb` | `(item: TableRowAction<TRow>) => void` | Delete callback; gets the row plus `index` and `itemName` (from the quick menu) |
| `moveItemCb` | `(item: TableRowAction<TRow>, direction) => void \| Promise<void>` | Move up/down callback; same `item` as `deleteItemCb` |
| `arrayListActiveItem` | `unknown` | Currently active/selected item (highlighted with ring) |
| `itemUrl` | `string` | Optional URL for row navigation |
| `quickMenuData` | `string[]` | Quick menu configuration |
| `customActions` | `Array` | Custom action buttons (icon, label, onClick, hookType) |
| `sortableFields` | `string[]` | Fields that support column sorting |
| `currentSortField` | `string` | Currently sorted field |
| `currentSortOrder` | `string` | Current sort direction |
| `onSortChange` | `(field, order) => void` | Sort change callback |
| `existingValues` | `TableParentValues` (`DataRecord \| readonly DataRecord[] \| null`) | Parent values forwarded to `QuickMenuWithIcons` |
| `useDrawerToUpdate` | `boolean` | Open drawer form on row click |
| `isLoading` | `boolean` | Shows loading state |
| `tenantTz` | `string` | IANA timezone used to render `date`-type cells (default: `"UTC"`). Date cells are formatted via `formatInTenantTimezone(date, tenantTz, locale)` from `@moix197/helpers` instead of `toLocaleDateString()`. Pass the active tenant's timezone from `useTenantTimezone()` (`@moix197/dashboard`). |
| `locale` | `string` | Locale passed to `formatInTenantTimezone` for date formatting (default: `"en"`). Falls back to the `useLocale()` context locale when omitted. |

> `tenantTz` and `locale` are shared by `TableHover`, `StackedList`, and `TimelineList` — all three render `date`-type cells through `formatInTenantTimezone(date, tenantTz, locale)` so event datetimes display in the active tenant's timezone.

### Key features

- **Status left-border stripe** — 4px colored left border on each row, derived from the first `badge` or `status` type column. Color mapped via `getStatusBorderColor`
- **Sticky header** — Column headers stick to top when data exceeds 10 items (container gets `max-h-[600px]` with overflow scroll)
- **Column visual hierarchy** — First non-index column rendered `font-semibold`; secondary columns use `text-muted-foreground`
- **Show-more truncation** — When `initialLimit` is set, renders a "Show all X items" button below the truncated list
- **Sortable columns** — Columns listed in `sortableFields` render a `SortToggle` in the header
- **Responsive** — Auto-calculated grid columns (2–12 based on field count). Column headers hidden on mobile with inline labels instead

---

## StackedList

The `StackedList` component (`src/components/tables/StackedList.tsx`) renders items as two-line cards in a responsive grid. It is the alternative display mode to `TableHover`, activated by setting `displayMode: "list"` in the config.

### Props

Same `ItemListProps` interface as TableHover (see above) — including the `tenantTz` (default `"UTC"`) and `locale` (default `"en"`) props that drive timezone-aware date rendering via `formatInTenantTimezone`.

### Field classification

Fields from `valuesToUse` are automatically classified by type and placed into the card layout:

| Classification | Criteria | Placement |
|---|---|---|
| **Primary field** | First field that is not `quickMenu` or `indexValueName` | Top line, left — semibold, uppercase, truncated |
| **Badge fields** | Fields with `type: "badge"` or `type: "status"` | Top line, right — rendered as colored badges |
| **Metadata fields** | Text fields (not primary, badge, date, or quickMenu) | Bottom line, left — rendered as `label: value` in dim text |
| **Date fields** | Fields with `type: "date"` | Bottom line, right — formatted date in dim text |
| **Quick menu** | Field with `type: "quickMenu"` | Top line, far right — action menu |

### Visual layout

```
┌──────────────────────────────────────────────────────┐
│ PRIMARY FIELD                    [Badge] [Badge] [⋮] │
│ Label: value  ·  Label: value              03/28/26  │
└──────────────────────────────────────────────────────┘
```

- Responsive 3-column grid: `sm:grid-cols-2 xl:grid-cols-3`
- All fields visible on mobile (no hidden fields — the two-line layout fits naturally)
- Bottom line uses `flex-wrap` for graceful wrapping on small screens
- Status left-border stripe, show-more truncation, and `indexOffset` all inherited from the shared `ItemListProps` behavior

---

## groupItems helper

Utility function for grouping flat data arrays into labeled sections. Used by `ArrayList` to implement config-driven grouping.

**Location**: `src/helpers/groupItems.ts`

### Signature

```typescript
function groupItems<T = DataRecord>(
    data: readonly T[] | null | undefined,
    groupByField: string,
    groupOrder?: readonly string[]
): GroupedData<T>[];

type GroupedData<T = DataRecord> = {
    groupKey: string;
    items: T[];
    isEmpty: boolean;
};
```

### Behavior

- Groups items by field value using `getByPath` from `@moix197/helpers` (supports dot-notation, e.g., `"meta.type"`)
- Items with `null` or `undefined` group value are placed in an `"Other"` group
- **Without `groupOrder`**: groups sorted alphabetically, `"Other"` always last
- **With `groupOrder`**: groups appear in the specified order first, remaining groups appended alphabetically. Groups listed in `groupOrder` that have no matching items are included with `isEmpty: true`

### Example

```typescript
import { groupItems } from "@moix197/base-ui/helpers/groupItems";

const groups = groupItems(tasks, "status", ["todo", "in_progress", "done"]);
// → [
//   { groupKey: "todo", items: [...], isEmpty: false },
//   { groupKey: "in_progress", items: [...], isEmpty: false },
//   { groupKey: "done", items: [], isEmpty: true },
//   { groupKey: "Other", items: [...], isEmpty: false },  // if any null status
// ]
```

---

## Path value helpers

`src/utils/pathValue.ts`, exported from the package root. `getByPath` / `getNestedValue` (`@moix197/helpers`) return `unknown`; these narrow such values at the render / Date boundary:

- `isReactNodeValue(value): value is ReactNode`: true for primitives, `null`/`undefined`, React elements and (nested) arrays of those; false for plain objects, Dates, functions.
- `toRenderableNode(value): ReactNode`: renderable values pass through unchanged; anything else renders nothing (instead of React's "Objects are not valid as a React child" crash).
- `toDateValue(value): Date`: `new Date(value)` with the constructor's own coercion (strings / numbers / Dates as-is, booleans and `null`/`undefined` numerically, other values stringified).

Used by `TableHover`, `StackedList`, `TimelineList`, `SelectionGrid`, and by `@moix197/forms` / `@moix197/dashboard` widgets.

---

## DataFilter

The `DataFilter` component (`src/components/filters/DataFilter.tsx`) renders a collapsible filter panel for dashboard category pages. It is a **manual-commit filter UI** — the user types freely into filter inputs and commits all changes at once by clicking the "Search" button or pressing Enter. The URL is updated only on commit, not on every keystroke. The component uses `useDeferredCommit` from `@moix197/dashboard` internally to buffer the in-progress draft.

### Props (`DataFilterProps`)

| Prop | Type | Required | Description |
|------|------|----------|-------------|
| `fields` | `FilterField[]` | Yes | Field definitions for the filter panel |
| `filters` | `Record<string, any>` | Yes | Applied (URL-derived) filter values. The parent owns this state (typically `url.values.filters` from `useUrlState`). Used for the active-filter count badge; inputs read from the internal draft. |
| `onApply` | `(filters: Record<string, any>) => void` | Yes | Called with the full draft when the user clicks "Search" or presses Enter in a text input. Replaces the old per-keystroke `onFilterChange` callback. Pass `(f) => url.applyBulk({ filters: f })` from `useUrlState`. |
| `onClearFilters` | `() => void` | Yes | Called when the user clears all filters. Pass `url.clearFilters` from `useUrlState`. |
| `className` | `string` | No | Additional CSS classes |
| `children` | `ReactNode` | No | Content rendered in the filter toolbar (e.g. view-toggle and date-range dropdowns) |
| `presetManager` | `PresetManagerConfig` | No | When provided, renders a `PresetManager` section inside the filter panel |
| `renderCustomFilters` | `(handleFilterChange, draft) => ReactNode` | No | Render prop for custom filter inputs. Receives the `handleFilterChange` callback and the current **draft** (in-progress, not yet committed). |
| `isApplying` | `boolean` | No | When `true`, the Search button shows a spinner and is disabled. Defaults to `false`. Typically wired to the parent's data-fetch loading flag (e.g. `DashboardDataContext.isLoading`) so the user gets visual feedback while the apply-triggered fetch is in flight. Also prevents double-submission. |

### FilterField

```typescript
interface FilterField {
    name: string;
    label: string;
    type?: "text" | "select" | "date";
    placeholder?: string;
    validation?: string;
}
```

### Usage with `useUrlState`

```tsx
// In the page component (parent):
const url = useUrlState({
    filters: {
        kind: "record",
        reserved: ["view", "dateFilter", "_sort", "_order", "_limit", "_offset"],
        resetOnChange: ["_offset"],
        localStorage: { key: filtersStorageKey },
        // No debounce: 500 — input buffering is now inside DataFilter via useDeferredCommit
    },
    // ... other params
});

<DataFilter
    fields={filterFields}
    filters={url.values.filters}
    onApply={(f) => url.applyBulk({ filters: f })}
    onClearFilters={() => url.clearFilters()}
>
    {/* toolbar children */}
</DataFilter>
```

**Manual-commit UX behavior:**
- Typing into a text input updates the local draft — the URL is NOT updated.
- Clicking **Search** (or pressing **Enter** while focused in any text input) commits the full draft to the URL in one `router.replace` call. `resetOnChange` cascades (e.g. `_offset=0`) are applied.
- The active-filter count badge and preset visual indicators reflect the **applied** (URL) state, not the in-progress draft.
- External resets (preset load, `clearFilters`, deep-link hydration) propagate through the `filters` prop back into the draft automatically — uncommitted typed values are discarded.

### Migration note (from `onFilterChange`)

The previous API had `onFilterChange: (name, value) => void` (per-keystroke callback). The new API uses:
- `onApply: (filters) => void` — called once on Search/Enter with the full draft

The old `onFilterChange` prop no longer exists. Update all call sites to pass `onApply` instead.

---

## SolidButton

The platform's standard button. Always prefer `SolidButton` over a raw `<button>` element in app-level code (CLAUDE.md invariant).

**Colours.** By default the button takes the brand colour (`bg-button`, `hover:bg-button-hover`) with a text colour that can be read on it. With another solid background in `className` (a Tailwind shade, `bg-white`, or `third`, `third-dark`, `primary`, `secondary`, `fourth`, `error`) it picks a text that can be read on it, at rest and under the mouse (`getButtonTextClasses`, `buttonColours.ts`); a text colour in `className` wins. On any other background, such as `bg-success` or a half-transparent one, set the text colour yourself. Give a coloured background a hover colour too, else the brand colour shows under the mouse. A `bg-transparent` button should set its own text colour.

### Composing with Radix `asChild` triggers

`SolidButton` forwards unknown props to its inner `<Button>` (which itself forwards to the shadcn `Button`). This means it can be used as the child of any Radix trigger that injects ARIA / data-state attributes via `asChild`:

```tsx
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  SolidButton,
} from "@moix197/base-ui";

<DropdownMenu>
  <DropdownMenuTrigger asChild>
    <SolidButton size="xs">Open menu</SolidButton>
  </DropdownMenuTrigger>
  <DropdownMenuContent>
    <DropdownMenuItem onClick={...}>Item</DropdownMenuItem>
  </DropdownMenuContent>
</DropdownMenu>
```

Radix injects `aria-expanded`, `aria-controls`, `aria-haspopup`, and `data-state` onto the trigger when it opens/closes. With `asChild`, those props arrive at `SolidButton`, are captured by its `...rest` spread, and flow through to the underlying `<button>` — so screen readers and `data-state="open"` styling work as expected without any wrapper.

This pattern also works for `PopoverTrigger`, `TooltipTrigger`, `DialogTrigger`, and any other Radix trigger that uses `asChild`.

---

## SelectionGridRelatedWrapper

`SelectionGridRelatedWrapper` (`src/components/generic/SelectionGridRelatedWrapper.tsx`) fetches plan options via `useDashboardData` and renders a `SelectionGrid` for subscription plan selection. It is used on the Subscriptions screen of tenant dashboards.

### Currency tab bar

When the parent config opts in via `displayConfig.currencyField` **and** the fetched plans contain two or more distinct currencies, the wrapper renders a currency tab bar (shadcn `Tabs`) above the plan grid.

- USD is pre-selected by default; if USD is not present the first currency in the list is selected.
- Switching tabs is instant — grouping is memoized with `useMemo` and no refetch occurs.
- The free plan (`price === 0`) always appears in every tab regardless of its own `currency` field.
- When only one currency is present, or when `displayConfig.currencyField` is absent, the tab bar is not rendered and all plans are shown as before (full backward compatibility).

### After an approval at PayPal

PayPal activates a subscription with a message of its own, some seconds after the customer approved it. The picker calls `reloadData` every 5 seconds until the active subscription is another one, for at most 3 minutes (`useAwaitActivation`). A grid of your own asks for it with `awaitsActivation: true` in the result it gives to `actionConfig.onSuccess`.

### Backward compatibility

All existing consumers of `SelectionGridRelatedWrapper` that do not set `displayConfig.currencyField` continue to render exactly as before — the currency switcher is an opt-in display enhancement.

---

## i18n / Localization

`@moix197/base-ui` depends on `@moix197/i18n`. Client Components that render user-visible chrome strings use the `useLocale()` hook to obtain the current locale and look up strings via `uiStrings`:

```tsx
import { uiStrings, useLocale } from "@moix197/i18n";

export function MyComponent() {
    const { locale } = useLocale();
    return <span>{uiStrings.common.close[locale]}</span>;
}
```

- `useLocale()` must only be called inside Client Components (`'use client'` directive required).
- All translatable strings are sourced from `uiStrings` — no inline `{ en, es }` literals in component files.
- The locale context is provided by `LocaleProvider` (from `@moix197/i18n`), which is mounted in `apps/base-app/src/components/dashboard/DashboardShell.tsx`.

---

### New exports — `columnDef` and navigation types

| Export | Purpose |
|---|---|
| `columnDef` | Utility for defining table columns (re-exported from table components) |
| `NavItem` type (SideNav) | Navigation item shape: `href?`, `label`, `icon?`, `onClick?`, `navParent?`, `navOrder?`, `categoryKey?`, `routeCategory?`, `actions?` (icon buttons: `href?`, `onClick?`, `icon?`, and `label?`, read out by screen readers, default the label of the item) |
| `NavAction` type (SideNav) | Action button on a nav parent: `icon?` (component accepting `className`), `href?`, `onClick?` |

### Type changes — `useAutoSave` callback

Callbacks passed to `useAutoSave` now resolve with `Promise<AutoSaveResult>` (was previously `Promise<unknown>`). `AutoSaveResult` is imported from `@moix197/helpers`.

### Prop widenings

| Component | Prop | Change |
|---|---|---|
| `CategoryPageHeader` | `title` | Now optional (was required) |
| `CategoryPageHeader` | `icon` | Now accepts `size: number \| string` (was fixed size) |
| `PayPalButton` | `activeTenant` | Now accepts `null` (was required) |
| `FileUploadButton` | `parentFolderId`, `tenantId` | Now accept `undefined` |
| `DocumentFileInput` | `parentId`, `tenantId` | Now accept `undefined` |
| `PDFExtractionModal` | `tenantId` | Now accepts `undefined` |
| `FileListDisplay` | `itemId` | Now accepts `undefined` |
| `FileItem` | `_id`, `name`, `path` | Now optional |
| `CommentRecord` | `_id`, `createdAt` | Now optional |
| `SelectionGridRelatedWrapper` | `relatedItem.componentProps` | Now optional; typed as resolved `RelatedComponentProps` |
| `SelectionGrid` | `displayConfig.titleField`, `actionConfig.endpoint`, `actionConfig.actionLabel`, `requiresExtraSelection.dataKey` | Now optional |
| `DataFilter` | `label` | Now optional (field label); `type` accepts any string |
| `useFileDownload` | `filename` | May be undefined |

## Typing notes

- No explicit `any` in this package. Shared shapes come from `@moix197/helpers` (`CustomActionDef`, `CommandPaletteConfigDef`, `ItemsTableColumnDef`, `DataRecord`, `ConfigIcon`, ...).
- Components that read config texts from the dashboard context receive locale-resolved configs (`resolveConfigLocales` has turned `{ en, es }` into strings): use `ResolvedConfigTexts<T>` from helpers (e.g. `ResolvedCustomAction` in `src/types/customActions.ts`).
- `SolidButton` forwards the standard button attributes (`ButtonProps`) to the inner `Button`; `confirmationData` is `{ titleText?, bodyText?, confirmText?, closeText?, actionColor? }`; missing or `null` texts fall back to `ConfirmationModal`'s defaults. `ConfirmationModal` also takes `otherAction` (`{ text, onClick }`), a second button that Escape or a click outside never runs (the dashboard's dialogs sign out with it).
- `SelectionGridRelatedWrapper` reads `SelectionGridComponentProps` (locale-resolved `componentProps` of the related section).
