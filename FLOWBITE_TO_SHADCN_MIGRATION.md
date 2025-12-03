# Flowbite React → shadcn/ui Migration Plan

## ✅ PROGRESS TRACKER

**Last Updated**: 2025-12-02

### Completed Phases

- ✅ **Phase 0: Initial Setup** - COMPLETE
  - Dependencies installed
  - Manual config created (components.json, utils.ts)
  - Tailwind configs updated
  - CSS variables added
  - Build verified: PASSING

- ✅ **Phase 1.1: LoadingCont (Spinner)** - COMPLETE
  - Migrated from Flowbite Spinner to lucide-react Loader2
  - All size/color variants working
  - Build verified: PASSING
  - File: `packages/base-ui/src/components/loaders/LoadingCont.tsx`

### In Progress

- 🔄 **Phase 1.2: Badge Component** - NEXT
  - Need to install shadcn badge
  - Issue: base-ui needs tsconfig.json for CLI
  - Solution: Create minimal tsconfig.json OR manually copy component

---

## Executive Summary

This plan outlines an **incremental, component-by-component migration** from Flowbite React to shadcn/ui in the `@moix197/base-ui` package. The migration is designed to minimize risk by:

1. **Phase 0**: Initial shadcn/ui setup and infrastructure
2. **Phases 1-9**: Migrate components one at a time, from simplest to most complex
3. **Phase 10**: Final cleanup and Flowbite removal

**Total Components to Migrate**: 50 unique Flowbite components across 23+ custom components

---

## Migration Philosophy

### Core Principles

1. **Incremental Changes**: One component at a time, never batch migrations
2. **Backward Compatibility**: Keep both libraries working during transition
3. **Test After Each**: Verify each component works before moving to next
4. **Simple → Complex**: Start with easy components, build confidence
5. **No Breaking Changes**: Consumers shouldn't notice the migration

### Why This Order?

Components are ordered by:
- **Complexity** (simple wrappers first, complex state management last)
- **Dependencies** (leaf components before parents)
- **Usage frequency** (less critical components first for safe testing)
- **Testing ease** (easily testable components first)

---

## Phase 0: Initial Setup & Infrastructure ✅ COMPLETED

**Goal**: Install shadcn/ui and prepare the codebase without changing any components yet.

**Status**: ✅ All tasks completed - Build passing

### 0.1 Install shadcn/ui Dependencies

**Location**: `packages/base-ui/`

```bash
cd packages/base-ui
npm install @radix-ui/react-slot class-variance-authority clsx tailwind-merge lucide-react
npm install -D tailwindcss-animate
```

**Dependencies Explained**:
- `@radix-ui/react-slot`: Core primitive for component composition
- `class-variance-authority`: Type-safe variant API
- `clsx` + `tailwind-merge`: Smart className merging
- `lucide-react`: Icon library (shadcn standard)
- `tailwindcss-animate`: Animation utilities

### 0.2 Initialize shadcn/ui

```bash
npx shadcn@latest init
```

**Configuration Prompts**:
- TypeScript: Yes
- Style: Default
- Base color: Neutral (or match your brand)
- CSS variables: Yes
- Tailwind config: `packages/base-ui/tailwind.config.ts`
- Components location: `packages/base-ui/src/components/ui`
- Utils location: `packages/base-ui/src/lib/utils.ts`
- React Server Components: No
- Write configuration: Yes

**What This Creates**:
- `components.json` - shadcn config file
- `src/lib/utils.ts` - Utility functions (cn helper)
- `src/components/ui/` - Directory for shadcn components

### 0.3 Update Tailwind Config

**File**: `packages/base-ui/tailwind.config.ts`

Add shadcn's plugin and preserve existing Flowbite config:

```typescript
import type { Config } from "tailwindcss";
import baseConfig from "../../tailwind.config";

const config: Config = {
    content: [
        "./src/**/*.{js,ts,jsx,tsx}",
        // Keep Flowbite content paths during migration
        ".flowbite-react\\class-list.json",
        "node_modules/flowbite-react/**/*.{js,ts,jsx,tsx}",
    ],
    presets: [baseConfig],
    plugins: [
        require("tailwindcss-animate"), // ← Add this
    ],
};

export default config;
```

**Note**: Keep Flowbite paths until Phase 10 (final cleanup).

### 0.4 Update Root Tailwind Config

**File**: `tailwind.config.ts` (project root)

Merge shadcn's CSS variables with existing custom colors:

```typescript
const config: Config = {
    darkMode: "class",
    content: [
        "./packages/**/*.{js,ts,jsx,tsx}",
        // Keep Flowbite during migration
        ".flowbite-react\\class-list.json",
        "node_modules/flowbite-react/**/*.{js,ts,jsx,tsx}",
        "node_modules/flowbite/**/*.{js,ts,jsx,tsx}",
    ],
    theme: {
        extend: {
            // Existing custom colors (KEEP ALL)
            colors: {
                text: "#000",
                primary: "var(--color-primary)",
                secondary: "var(--color-secondary)",
                third: "var(--color-third)",
                // ... all existing colors ...

                // ADD shadcn CSS variables
                border: "hsl(var(--border))",
                input: "hsl(var(--input))",
                ring: "hsl(var(--ring))",
                background: "hsl(var(--background))",
                foreground: "hsl(var(--foreground))",
                destructive: {
                    DEFAULT: "hsl(var(--destructive))",
                    foreground: "hsl(var(--destructive-foreground))",
                },
                muted: {
                    DEFAULT: "hsl(var(--muted))",
                    foreground: "hsl(var(--muted-foreground))",
                },
                accent: {
                    DEFAULT: "hsl(var(--accent))",
                    foreground: "hsl(var(--accent-foreground))",
                },
                popover: {
                    DEFAULT: "hsl(var(--popover))",
                    foreground: "hsl(var(--popover-foreground))",
                },
                card: {
                    DEFAULT: "hsl(var(--card))",
                    foreground: "hsl(var(--card-foreground))",
                },
            },
            // Keep all existing keyframes and animations
            // ...
            borderRadius: {
                lg: "var(--radius)",
                md: "calc(var(--radius) - 2px)",
                sm: "calc(var(--radius) - 4px)",
            },
        },
    },
    plugins: [
        require("tailwindcss-animate"), // ← Add this
        function ({ addVariant }: { addVariant: Function }) {
            addVariant("child", "& > *");
            addVariant("child-hover", "& > *:hover");
        },
    ],
};
```

### 0.5 Add CSS Variables

**File**: `packages/base-ui/src/styles/globals.css` (or wherever global styles are)

Add shadcn CSS variables while keeping existing styles:

```css
/* Existing styles - KEEP */
@tailwind base;
@tailwind components;
@tailwind utilities;

/* ADD shadcn variables */
@layer base {
    :root {
        --background: 0 0% 100%;
        --foreground: 222.2 84% 4.9%;
        --card: 0 0% 100%;
        --card-foreground: 222.2 84% 4.9%;
        --popover: 0 0% 100%;
        --popover-foreground: 222.2 84% 4.9%;
        --primary: 222.2 47.4% 11.2%;
        --primary-foreground: 210 40% 98%;
        --secondary: 210 40% 96.1%;
        --secondary-foreground: 222.2 47.4% 11.2%;
        --muted: 210 40% 96.1%;
        --muted-foreground: 215.4 16.3% 46.9%;
        --accent: 210 40% 96.1%;
        --accent-foreground: 222.2 47.4% 11.2%;
        --destructive: 0 84.2% 60.2%;
        --destructive-foreground: 210 40% 98%;
        --border: 214.3 31.8% 91.4%;
        --input: 214.3 31.8% 91.4%;
        --ring: 222.2 84% 4.9%;
        --radius: 0.5rem;
    }

    .dark {
        --background: 222.2 84% 4.9%;
        --foreground: 210 40% 98%;
        --card: 222.2 84% 4.9%;
        --card-foreground: 210 40% 98%;
        --popover: 222.2 84% 4.9%;
        --popover-foreground: 210 40% 98%;
        --primary: 210 40% 98%;
        --primary-foreground: 222.2 47.4% 11.2%;
        --secondary: 217.2 32.6% 17.5%;
        --secondary-foreground: 210 40% 98%;
        --muted: 217.2 32.6% 17.5%;
        --muted-foreground: 215 20.2% 65.1%;
        --accent: 217.2 32.6% 17.5%;
        --accent-foreground: 210 40% 98%;
        --destructive: 0 62.8% 30.6%;
        --destructive-foreground: 210 40% 98%;
        --border: 217.2 32.6% 17.5%;
        --input: 217.2 32.6% 17.5%;
        --ring: 212.7 26.8% 83.9%;
    }
}
```

### 0.6 Create Utility Helper

**File**: `packages/base-ui/src/lib/utils.ts`

```typescript
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
    return twMerge(clsx(inputs));
}
```

### 0.7 Update Package Dependencies

**File**: `packages/base-ui/package.json`

```json
{
    "dependencies": {
        "@paypal/react-paypal-js": "^8.9.2",
        "@radix-ui/react-slot": "^1.1.1",
        "class-variance-authority": "^0.7.1",
        "clsx": "^2.1.1",
        "lucide-react": "^0.468.0",
        "tailwind-merge": "^2.6.0",
        "flowbite-react": "*",  // ← Keep during migration
        "react": "*",
        "react-dom": "*"
    },
    "devDependencies": {
        "postcss": "*",
        "tailwindcss": "*",
        "tailwindcss-animate": "^1.0.7"
    }
}
```

### 0.8 Verify Setup

**Test Commands**:
```bash
# From base-ui package
npm run build  # Should succeed with no errors

# From base-app
npm run dev    # Should start without issues
```

**Success Criteria**:
- ✅ No build errors
- ✅ Dev server starts successfully
- ✅ Existing Flowbite components still work
- ✅ shadcn utils available for import

**Deliverables**:
- shadcn/ui installed and configured
- Both Flowbite and shadcn coexist
- No component changes yet
- Build pipeline works

---

## Phase 1: Simple Primitives (Low Risk)

**Goal**: Replace basic components with no complex logic or state.

### 1.1 Spinner → LoadingCont Component

**Priority**: High (used in many components)
**Risk**: Low
**Complexity**: Simple

**Current**: `packages/base-ui/src/components/loaders/LoadingCont.tsx`
- Uses: Flowbite `Spinner`
- Custom theme with 9 color variants
- Size variants: xs, sm, md, lg, xl

**Migration**:

1. Install shadcn spinner or create custom:
   ```bash
   # Option A: Use lucide-react Loader2 icon
   # Already available from Phase 0

   # Option B: Install shadcn skeleton
   npx shadcn@latest add skeleton
   ```

2. Create new `LoadingCont` using Radix primitives:
   ```typescript
   // New implementation using lucide-react
   import { Loader2 } from "lucide-react";
   import { cn } from "../../lib/utils";

   const sizeMap = {
       xs: "h-3 w-3",
       sm: "h-4 w-4",
       md: "h-6 w-6",
       lg: "h-8 w-8",
       xl: "h-12 w-12",
   };

   const colorMap = {
       default: "text-gray-500",
       info: "text-blue-600",
       success: "text-green-600",
       // ... map existing colors to Tailwind
   };

   export function LoadingCont({ isLoading, size = "md", color = "default", className, children }) {
       if (!isLoading) return children;

       return (
           <div className={cn("flex items-center justify-center", className)}>
               <Loader2 className={cn("animate-spin", sizeMap[size], colorMap[color])} />
           </div>
       );
   }
   ```

3. Test in isolation:
   - Create test page showing all size/color variants
   - Verify animations work
   - Check dark mode compatibility

4. Update consumers (if needed):
   - Check `SolidButton`, `ConfirmationModal`, `Basic` still work
   - No API changes expected

**Files to Modify**:
- `packages/base-ui/src/components/loaders/LoadingCont.tsx`

**Testing Checklist**:
- [ ] All size variants render correctly
- [ ] All color variants match existing design
- [ ] Animation is smooth
- [ ] Dark mode works
- [ ] Used in: SolidButton, ConfirmationModal, Basic

---

### 1.2 Badge Component

**Priority**: Medium
**Risk**: Low
**Complexity**: Simple

**Current**: Used in `TableHover.tsx`, `CommentCard.tsx`
- Simple status/tag display
- Color variants for different states

**Migration**:

1. Install shadcn badge:
   ```bash
   npx shadcn@latest add badge
   ```

2. Customize variants in `components/ui/badge.tsx`:
   ```typescript
   const badgeVariants = cva(
       "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold",
       {
           variants: {
               variant: {
                   default: "bg-primary text-primary-foreground",
                   secondary: "bg-secondary text-secondary-foreground",
                   success: "bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300",
                   warning: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300",
                   failure: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300",
                   info: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
                   pink: "bg-pink-100 text-pink-800 dark:bg-pink-900 dark:text-pink-300",
               },
           },
           defaultVariants: {
               variant: "default",
           },
       }
   );
   ```

3. Update consumers:
   - `TableHover.tsx`: Replace Flowbite Badge with shadcn Badge
   - `CommentCard.tsx`: Replace Flowbite Badge with shadcn Badge
   - Map existing color props to new variants

**Files to Modify**:
- Install: `packages/base-ui/src/components/ui/badge.tsx`
- Update: `packages/base-ui/src/components/tables/TableHover.tsx`
- Update: `packages/base-ui/src/components/comments/CommentCard.tsx`

**Testing Checklist**:
- [ ] TableHover badges render correctly
- [ ] CommentCard visibility badges work
- [ ] All color variants match design
- [ ] Dark mode works

---

### 1.3 Avatar Component

**Priority**: Medium
**Risk**: Low
**Complexity**: Simple

**Current**: Used in `SideNav.tsx`, `CommentCard.tsx`, `InlineCommentForm.tsx`
- User profile images
- Fallback to initials

**Migration**:

1. Install shadcn avatar:
   ```bash
   npx shadcn@latest add avatar
   ```

2. Update consumers:
   - `SideNav.tsx`: Replace Flowbite Avatar
   - `CommentCard.tsx`: Replace Flowbite Avatar
   - `InlineCommentForm.tsx`: Replace Flowbite Avatar

3. Ensure initials fallback works:
   ```typescript
   <Avatar>
       <AvatarImage src={user?.image} alt={user?.name} />
       <AvatarFallback>{getInitials(user?.name)}</AvatarFallback>
   </Avatar>
   ```

**Files to Modify**:
- Install: `packages/base-ui/src/components/ui/avatar.tsx`
- Update: `packages/base-ui/src/components/nav/SideNav.tsx`
- Update: `packages/base-ui/src/components/comments/CommentCard.tsx`
- Update: `packages/base-ui/src/components/comments/InlineCommentForm.tsx`

**Testing Checklist**:
- [ ] Avatar images load correctly
- [ ] Fallback initials display
- [ ] Sizing matches design
- [ ] Works in all three locations

---

## Phase 2: Form Components (Medium Risk)

**Goal**: Replace form inputs and controls.

### 2.1 Label, TextInput, Checkbox (PresetManager)

**Priority**: High
**Risk**: Low
**Complexity**: Simple

**Current**: Used in `PresetManager.tsx`
- Basic form controls
- Standard HTML behavior

**Migration**:

1. Install shadcn components:
   ```bash
   npx shadcn@latest add label
   npx shadcn@latest add input
   npx shadcn@latest add checkbox
   ```

2. Update `PresetManager.tsx`:
   - Replace `Label` → `<Label>`
   - Replace `TextInput` → `<Input>`
   - Replace `Checkbox` → `<Checkbox>`

3. Ensure form validation still works

**Files to Modify**:
- Install: `components/ui/label.tsx`, `components/ui/input.tsx`, `components/ui/checkbox.tsx`
- Update: `packages/base-ui/src/components/filters/PresetManager.tsx`

**Testing Checklist**:
- [ ] Preset manager modal opens
- [ ] Input fields accept text
- [ ] Checkboxes toggle
- [ ] Form submission works
- [ ] Validation messages display

---

### 2.2 Select Component (CommentCard, InlineCommentForm)

**Priority**: High
**Risk**: Medium
**Complexity**: Medium

**Current**: Used for visibility dropdown
- Controlled select element
- Change handlers

**Migration**:

1. Install shadcn select:
   ```bash
   npx shadcn@latest add select
   ```

2. Update consumers:
   - `CommentCard.tsx`: Replace Flowbite Select
   - `InlineCommentForm.tsx`: Replace Flowbite Select

3. Map existing props to shadcn API:
   ```typescript
   // Before (Flowbite)
   <Select value={visibility} onChange={(e) => setVisibility(e.target.value)}>
       <option value="private">Private</option>
   </Select>

   // After (shadcn)
   <Select value={visibility} onValueChange={setVisibility}>
       <SelectTrigger>
           <SelectValue placeholder="Select visibility" />
       </SelectTrigger>
       <SelectContent>
           <SelectItem value="private">Private</SelectItem>
       </SelectContent>
   </Select>
   ```

**Files to Modify**:
- Install: `components/ui/select.tsx`
- Update: `packages/base-ui/src/components/comments/CommentCard.tsx`
- Update: `packages/base-ui/src/components/comments/InlineCommentForm.tsx`

**Testing Checklist**:
- [ ] Select dropdowns open/close
- [ ] Value changes trigger handlers
- [ ] Options display correctly
- [ ] Keyboard navigation works
- [ ] Mobile-friendly

---

## Phase 3: Cards & Layouts (Low Risk)

**Goal**: Replace structural components.

### 3.1 Card Component

**Priority**: High
**Risk**: Low
**Complexity**: Simple

**Current**: Used in `DataFilter.tsx`, `DashboardSkeleton.tsx`, `SinglePriceCard.tsx`
- Container with shadow/border
- No complex logic

**Migration**:

1. Install shadcn card:
   ```bash
   npx shadcn@latest add card
   ```

2. Update consumers:
   - `DataFilter.tsx`: Replace Flowbite Card
   - `DashboardSkeleton.tsx`: Replace Flowbite Card
   - `SinglePriceCard.tsx`: Replace Flowbite Card

3. Use Card composition:
   ```typescript
   <Card>
       <CardHeader>
           <CardTitle>Title</CardTitle>
           <CardDescription>Description</CardDescription>
       </CardHeader>
       <CardContent>Content</CardContent>
       <CardFooter>Footer</CardFooter>
   </Card>
   ```

**Files to Modify**:
- Install: `components/ui/card.tsx`
- Update: `packages/base-ui/src/components/filters/DataFilter.tsx`
- Update: `packages/base-ui/src/components/skeletons/DashboardSkeleton.tsx`
- Update: `packages/base-ui/src/components/sections/SinglePriceCard.tsx`

**Testing Checklist**:
- [ ] Cards render with correct spacing
- [ ] Shadows/borders match design
- [ ] Dark mode works
- [ ] Responsive on mobile

---

## Phase 4: Simple Feedback Components (Low Risk)

**Goal**: Replace tooltips, blockquotes, and ratings.

### 4.1 Tooltip Component

**Priority**: Low
**Risk**: Low
**Complexity**: Simple

**Current**: Used in `SinglePriceCard.tsx`
- Hover hints on features

**Migration**:

1. Install shadcn tooltip:
   ```bash
   npx shadcn@latest add tooltip
   ```

2. Update `SinglePriceCard.tsx`:
   ```typescript
   <TooltipProvider>
       <Tooltip>
           <TooltipTrigger>Feature</TooltipTrigger>
           <TooltipContent>
               <p>Hint text</p>
           </TooltipContent>
       </Tooltip>
   </TooltipProvider>
   ```

**Files to Modify**:
- Install: `components/ui/tooltip.tsx`
- Update: `packages/base-ui/src/components/sections/SinglePriceCard.tsx`

**Testing Checklist**:
- [ ] Tooltip shows on hover
- [ ] Positioning is correct
- [ ] Mobile touch shows tooltip
- [ ] Accessibility (ARIA)

---

### 4.2 Blockquote & Rating (AutoCarousel)

**Priority**: Low
**Risk**: Low
**Complexity**: Simple

**Current**: `AutoCarousel.tsx`
- Testimonial carousel
- Star ratings

**Migration**:

1. Create custom blockquote component:
   ```typescript
   // No shadcn component for blockquote, create custom
   export function Blockquote({ children, className }) {
       return (
           <blockquote className={cn(
               "border-l-4 border-primary pl-4 italic text-muted-foreground",
               className
           )}>
               {children}
           </blockquote>
       );
   }
   ```

2. For rating, use lucide-react icons:
   ```typescript
   import { Star } from "lucide-react";

   export function Rating({ value, max = 5 }) {
       return (
           <div className="flex gap-1">
               {Array.from({ length: max }, (_, i) => (
                   <Star
                       key={i}
                       className={cn(
                           "h-5 w-5",
                           i < value ? "fill-yellow-400 text-yellow-400" : "text-gray-300"
                       )}
                   />
               ))}
           </div>
       );
   }
   ```

**Files to Modify**:
- Create: `components/ui/blockquote.tsx`
- Create: `components/ui/rating.tsx`
- Update: `packages/base-ui/src/components/carousels/AutoCarousel.tsx`

**Testing Checklist**:
- [ ] Blockquote styling matches design
- [ ] Star ratings display correctly
- [ ] Filled/unfilled stars show
- [ ] Carousel rotation still works

---

## Phase 5: Alerts & Notifications (Medium Risk)

**Goal**: Replace alert banners with custom theming.

### 5.1 Alert Component (AlertBanner)

**Priority**: High
**Risk**: Medium
**Complexity**: Medium

**Current**: `packages/base-ui/src/components/alerts/AlertBanner.tsx`
- Custom theme with 60+ lines
- Type mapping (warning, success, info, error)
- Icons per type
- Dismissible

**Migration**:

1. Install shadcn alert:
   ```bash
   npx shadcn@latest add alert
   ```

2. Extend variants for custom types:
   ```typescript
   const alertVariants = cva(
       "relative w-full rounded-lg border p-4",
       {
           variants: {
               variant: {
                   default: "bg-background text-foreground",
                   success: "border-green-500 bg-green-50 text-green-900 dark:bg-green-900/20",
                   warning: "border-yellow-500 bg-yellow-50 text-yellow-900 dark:bg-yellow-900/20",
                   error: "border-red-500 bg-red-50 text-red-900 dark:bg-red-900/20",
                   info: "border-blue-500 bg-blue-50 text-blue-900 dark:bg-blue-900/20",
               },
           },
           defaultVariants: {
               variant: "default",
           },
       }
   );
   ```

3. Add dismiss functionality:
   ```typescript
   import { X } from "lucide-react";

   export function AlertBanner({ variant, title, children, onDismiss, icon: Icon }) {
       return (
           <Alert variant={variant}>
               <div className="flex items-start gap-3">
                   {Icon && <Icon className="h-5 w-5" />}
                   <div className="flex-1">
                       <AlertTitle>{title}</AlertTitle>
                       <AlertDescription>{children}</AlertDescription>
                   </div>
                   {onDismiss && (
                       <button onClick={onDismiss} className="opacity-70 hover:opacity-100">
                           <X className="h-4 w-4" />
                       </button>
                   )}
               </div>
           </Alert>
       );
   }
   ```

4. Map icon types:
   ```typescript
   import { AlertCircle, CheckCircle, Info, AlertTriangle } from "lucide-react";

   const defaultIcons = {
       error: AlertCircle,
       success: CheckCircle,
       info: Info,
       warning: AlertTriangle,
   };
   ```

**Files to Modify**:
- Install: `components/ui/alert.tsx`
- Update: `packages/base-ui/src/components/alerts/AlertBanner.tsx`

**Testing Checklist**:
- [ ] All alert types (success, warning, error, info) render
- [ ] Icons display correctly
- [ ] Dismiss button works
- [ ] Dark mode colors correct
- [ ] Accessibility (ARIA roles)

---

## Phase 6: Accordion (Low Risk)

**Goal**: Replace simple accordion component.

### 6.1 Accordion Component

**Priority**: Low
**Risk**: Low
**Complexity**: Simple

**Current**: `packages/base-ui/src/components/generic/Accordion.tsx`
- Basic expandable sections
- No custom theming

**Migration**:

1. Install shadcn accordion:
   ```bash
   npx shadcn@latest add accordion
   ```

2. Update component:
   ```typescript
   <Accordion type="single" collapsible>
       {items.map((item, index) => (
           <AccordionItem key={index} value={`item-${index}`}>
               <AccordionTrigger>{item.title}</AccordionTrigger>
               <AccordionContent>{item.content}</AccordionContent>
           </AccordionItem>
       ))}
   </Accordion>
   ```

**Files to Modify**:
- Install: `components/ui/accordion.tsx`
- Update: `packages/base-ui/src/components/generic/Accordion.tsx`

**Testing Checklist**:
- [ ] Accordion expands/collapses
- [ ] Smooth animations
- [ ] Only one section open at a time
- [ ] Keyboard navigation works

---

## Phase 7: Tabs (Medium Risk)

**Goal**: Replace tab components with variant support.

### 7.1 GenericTabs & GenericTabItem

**Priority**: Medium
**Risk**: Medium
**Complexity**: Medium

**Current**:
- `GenericTabs.tsx`: Three variants (default, underline, pills)
- `GenericTabItem.tsx`: Individual tab wrapper
- 60+ lines of custom theming

**Migration**:

1. Install shadcn tabs:
   ```bash
   npx shadcn@latest add tabs
   ```

2. Extend with custom variants:
   ```typescript
   // In components/ui/tabs.tsx
   const tabsListVariants = cva(
       "inline-flex items-center justify-center",
       {
           variants: {
               variant: {
                   default: "rounded-md bg-muted p-1",
                   underline: "border-b border-border",
                   pills: "gap-2",
               },
           },
           defaultVariants: {
               variant: "default",
           },
       }
   );

   const tabsTriggerVariants = cva(
       "inline-flex items-center justify-center whitespace-nowrap",
       {
           variants: {
               variant: {
                   default: "rounded-sm px-3 py-1.5 data-[state=active]:bg-background",
                   underline: "border-b-2 border-transparent data-[state=active]:border-primary",
                   pills: "rounded-full px-4 py-2 data-[state=active]:bg-primary data-[state=active]:text-primary-foreground",
               },
           },
           defaultVariants: {
               variant: "default",
           },
       }
   );
   ```

3. Update GenericTabs:
   ```typescript
   export function GenericTabs({ variant = "default", items, onTabChange }) {
       return (
           <Tabs defaultValue={items[0].value} onValueChange={onTabChange}>
               <TabsList variant={variant}>
                   {items.map((item) => (
                       <TabsTrigger
                           key={item.value}
                           value={item.value}
                           variant={variant}
                           disabled={item.disabled}
                       >
                           {item.icon && <item.icon className="mr-2 h-4 w-4" />}
                           {item.label}
                       </TabsTrigger>
                   ))}
               </TabsList>
               {items.map((item) => (
                   <TabsContent key={item.value} value={item.value}>
                       {item.content}
                   </TabsContent>
               ))}
           </Tabs>
       );
   }
   ```

**Files to Modify**:
- Install: `components/ui/tabs.tsx`
- Update: `packages/base-ui/src/components/tabs/GenericTabs.tsx`
- Remove: `packages/base-ui/src/components/tabs/GenericTabItem.tsx` (no longer needed)

**Testing Checklist**:
- [ ] All three variants render correctly
- [ ] Tab switching works
- [ ] Icons display in tabs
- [ ] Disabled state works
- [ ] Keyboard navigation (arrow keys)
- [ ] onTabChange callback fires

---

## Phase 8: Buttons (HIGH RISK - CRITICAL)

**Goal**: Replace button components while preserving complex logic.

### 8.1 Basic Button Component

**Priority**: High
**Risk**: Medium
**Complexity**: Simple

**Current**: `packages/base-ui/src/components/buttons/Basic.tsx`
- Simple button with loading spinner
- CSS-based styling

**Migration**:

1. Install shadcn button:
   ```bash
   npx shadcn@latest add button
   ```

2. Update Basic.tsx:
   ```typescript
   import { Button } from "../ui/button";
   import { LoadingCont } from "../loaders/LoadingCont"; // Already migrated in Phase 1

   export function Basic({ isLoading, children, ...props }) {
       return (
           <Button {...props} disabled={isLoading || props.disabled}>
               {isLoading ? <LoadingCont isLoading={isLoading} /> : children}
           </Button>
       );
   }
   ```

**Files to Modify**:
- Install: `components/ui/button.tsx`
- Update: `packages/base-ui/src/components/buttons/Basic.tsx`

**Testing Checklist**:
- [ ] Button renders with correct styles
- [ ] Loading spinner shows
- [ ] Disabled state works
- [ ] Click handlers fire

---

### 8.2 SolidButton (MOST CRITICAL)

**Priority**: CRITICAL
**Risk**: HIGH
**Complexity**: Very High

**Current**: `packages/base-ui/src/components/buttons/GeneralButtons.tsx`
- Touch/device detection
- Route prefetching
- Confirmation modals
- Long-press popover tooltips
- Loading states
- Link wrapping
- Dependencies: ConfirmationModal, CustomPopover, LoadingCont

**Migration Strategy**:

This is the **most complex component** - requires careful refactoring.

1. **DO NOT** migrate Flowbite Button yet - keep it temporarily
2. Refactor internal logic first:
   - Move route prefetch logic to custom hook
   - Move touch detection to utility
   - Keep ConfirmationModal integration (migrate later)

3. Create wrapper around shadcn Button:
   ```typescript
   import { Button } from "../ui/button";
   import { cn } from "../../lib/utils";

   export function SolidButton({
       children,
       href,
       className,
       spinner,
       onClick,
       disabled,
       isLoading,
       checkConfirmation,
       confirmationData,
       popoverText,
       ...props
   }) {
       // Keep ALL existing logic intact
       const [isLocalLoading, setIsLocalLoading] = useState(false);
       const [isConfirmationModalOpen, setIsConfirmationModalOpen] = useState(false);
       // ... all existing state and handlers ...

       // Replace Flowbite Button with shadcn Button
       const buttonProps = {
           className: cn(
               "w-full uppercase",
               className
           ),
           onClick: handleClick,
           disabled: disabled || isLoading,
           ...props,
       };

       const content = (
           <div className="relative group" {...touchHandlers}>
               <Button {...buttonProps}>
                   {isLoading || isLocalLoading ? (
                       <LoadingCont
                           isLoading={isLoading || isLocalLoading}
                           size={spinner?.size || "sm"}
                           color={spinner?.color}
                           className={spinner?.className}
                       />
                   ) : (
                       children
                   )}
               </Button>
               {popoverText && (
                   <CustomPopover
                       position={popoverPosition}
                       content={popoverText}
                       show={showPopover}
                   />
               )}
           </div>
       );

       // Keep link wrapper logic
       return (
           <>
               {checkConfirmation && (
                   <ConfirmationModal
                       isOpen={isConfirmationModalOpen}
                       // ... existing props ...
                   />
               )}
               {href ? (
                   <Link href={href}>
                       <div onMouseEnter={handleRoutePrefetch}>
                           {content}
                       </div>
                   </Link>
               ) : (
                   <div>{content}</div>
               )}
           </>
       );
   }
   ```

4. **IMPORTANT**: Test extensively before proceeding:
   - All existing SolidButton instances must work
   - Route prefetch must still function
   - Confirmation modals must open
   - Long-press tooltips must show on mobile
   - Loading states must work

**Files to Modify**:
- Update: `packages/base-ui/src/components/buttons/GeneralButtons.tsx`

**Testing Checklist**:
- [ ] Basic button clicks work
- [ ] Loading spinner displays
- [ ] Confirmation modal opens
- [ ] Route prefetch fires on hover
- [ ] Touch long-press shows popover
- [ ] Link wrapper navigates correctly
- [ ] Disabled state prevents clicks
- [ ] All consuming components still work:
  - [ ] ConfirmationModal uses SolidButton
  - [ ] DataFilter uses SolidButton
  - [ ] PresetManager uses SolidButton
  - [ ] CommentCard uses SolidButton
  - [ ] Any other components

**Risk Mitigation**:
- Keep Flowbite Button import as fallback initially
- Add feature flag to toggle between implementations
- Test on multiple devices (desktop, mobile, tablet)
- Monitor for regression bugs

---

## Phase 9: Modals & Overlays (HIGH RISK)

**Goal**: Replace modal components with custom theming.

### 9.1 GenericModal (Foundation)

**Priority**: High
**Risk**: High
**Complexity**: High

**Current**: `packages/base-ui/src/components/modals/GenericModal.tsx`
- Custom theme (27 lines)
- Size variants (sm through 7xl, full)
- Dismissible option
- z-index: 30

**Migration**:

1. Install shadcn dialog (modal):
   ```bash
   npx shadcn@latest add dialog
   ```

2. Extend with custom sizes:
   ```typescript
   const dialogContentVariants = cva(
       "fixed left-[50%] top-[50%] z-50 grid w-full translate-x-[-50%] translate-y-[-50%] gap-4 border bg-background p-6 shadow-lg duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out sm:rounded-lg",
       {
           variants: {
               size: {
                   sm: "max-w-sm",
                   md: "max-w-md",
                   lg: "max-w-lg",
                   xl: "max-w-xl",
                   "2xl": "max-w-2xl",
                   "3xl": "max-w-3xl",
                   "4xl": "max-w-4xl",
                   "5xl": "max-w-5xl",
                   "6xl": "max-w-6xl",
                   "7xl": "max-w-7xl",
                   full: "w-full h-full max-w-full max-h-full m-0",
               },
           },
           defaultVariants: {
               size: "md",
           },
       }
   );
   ```

3. Create GenericModal wrapper:
   ```typescript
   import { Dialog, DialogContent, DialogHeader, DialogTitle } from "../ui/dialog";

   export function GenericModal({ isOpen, onClose, title, children, size = "md", dismissible = true }) {
       return (
           <Dialog open={isOpen} onOpenChange={dismissible ? onClose : undefined}>
               <DialogContent size={size} className="z-30">
                   {title && (
                       <DialogHeader>
                           <DialogTitle>{title}</DialogTitle>
                       </DialogHeader>
                   )}
                   {children}
               </DialogContent>
           </Dialog>
       );
   }
   ```

**Files to Modify**:
- Install: `components/ui/dialog.tsx`
- Update: `packages/base-ui/src/components/modals/GenericModal.tsx`

**Testing Checklist**:
- [ ] Modal opens/closes
- [ ] All size variants work
- [ ] Dismissible controls work
- [ ] Overlay click closes (if dismissible)
- [ ] Escape key closes (if dismissible)
- [ ] z-index stacking correct
- [ ] Animations smooth
- [ ] Focus trap works

---

### 9.2 ConfirmationModal (Complex Dependencies)

**Priority**: High
**Risk**: Very High
**Complexity**: Very High

**Current**: `packages/base-ui/src/components/modals/ConfirmationModal.tsx`
- Uses: GenericModal (now migrated), SolidButton (migrated), Flowbite Button, Spinner
- Custom theming (52 lines)
- Icon support
- Loading states

**Migration**:

**CRITICAL**: This has circular dependency with SolidButton!

1. Update to use shadcn components:
   ```typescript
   import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "../ui/dialog";
   import { Button } from "../ui/button";
   import { SolidButton } from "../buttons/GeneralButtons";
   import { AlertCircle } from "lucide-react";

   export function ConfirmationModal({
       isOpen,
       onClose,
       onConfirm,
       titleText,
       bodyText,
       confirmText,
       closeText,
       actionColor,
       isLoading,
   }) {
       return (
           <Dialog open={isOpen} onOpenChange={onClose}>
               <DialogContent className="z-40 sm:max-w-md">
                   <DialogHeader>
                       <div className="flex items-center gap-3">
                           <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/20">
                               <AlertCircle className="h-6 w-6 text-red-600 dark:text-red-400" />
                           </div>
                           <DialogTitle className="text-xl font-semibold">
                               {titleText || "Are you sure?"}
                           </DialogTitle>
                       </div>
                   </DialogHeader>
                   <div className="py-4">
                       <p className="text-sm text-muted-foreground">
                           {bodyText || "This action cannot be undone."}
                       </p>
                   </div>
                   <DialogFooter className="gap-2 sm:gap-0">
                       <Button variant="outline" onClick={onClose} disabled={isLoading}>
                           {closeText || "Cancel"}
                       </Button>
                       <SolidButton
                           onClick={onConfirm}
                           isLoading={isLoading}
                           className={cn("min-w-[100px]", actionColor)}
                       >
                           {confirmText || "Confirm"}
                       </SolidButton>
                   </DialogFooter>
               </DialogContent>
           </Dialog>
       );
   }
   ```

2. **IMPORTANT**: Test circular dependency resolution
   - SolidButton uses ConfirmationModal
   - ConfirmationModal uses SolidButton
   - Ensure no import loops

**Files to Modify**:
- Update: `packages/base-ui/src/components/modals/ConfirmationModal.tsx`

**Testing Checklist**:
- [ ] Modal opens from SolidButton confirmation
- [ ] Icon displays correctly
- [ ] Cancel button closes modal
- [ ] Confirm button triggers action
- [ ] Loading state disables buttons
- [ ] Escape key closes modal
- [ ] No circular import errors
- [ ] All consumers work:
  - [ ] SolidButton
  - [ ] DropdownButton
  - [ ] TableHover custom actions
  - [ ] RelatedListInput

---

### 9.3 Drawer Component

**Priority**: Medium
**Risk**: Medium
**Complexity**: Medium

**Current**: `packages/base-ui/src/components/generic/DrawerBasic.tsx`
- Position support (right, top, bottom, left)
- Confirmation before close
- 40+ lines custom theme

**Migration**:

1. Install shadcn drawer/sheet:
   ```bash
   npx shadcn@latest add sheet
   ```

2. Create DrawerBasic wrapper:
   ```typescript
   import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../ui/sheet";

   export function DrawerBasic({
       isOpen,
       onClose,
       title,
       children,
       position = "right",
       requireConfirmation = false,
   }) {
       const handleClose = () => {
           if (requireConfirmation) {
               // Show confirmation modal
               // (Keep existing confirmation logic)
           } else {
               onClose();
           }
       };

       return (
           <Sheet open={isOpen} onOpenChange={handleClose}>
               <SheetContent side={position}>
                   {title && (
                       <SheetHeader>
                           <SheetTitle>{title}</SheetTitle>
                       </SheetHeader>
                   )}
                   {children}
               </SheetContent>
           </Sheet>
       );
   }
   ```

**Files to Modify**:
- Install: `components/ui/sheet.tsx`
- Update: `packages/base-ui/src/components/generic/DrawerBasic.tsx`

**Testing Checklist**:
- [ ] Drawer slides from all positions
- [ ] Overlay click closes
- [ ] Confirmation prompt shows (if enabled)
- [ ] Animations smooth
- [ ] Mobile-friendly

---

## Phase 10: Dropdowns & Popovers (HIGH RISK)

**Goal**: Replace dropdown components with custom actions.

### 10.1 DropdownButton (Complex)

**Priority**: High
**Risk**: Very High
**Complexity**: Very High

**Current**: `packages/base-ui/src/components/dropdowns/DropdownButton.tsx`
- Custom render trigger
- Confirmation modal per action
- Loading states per item
- Icon support
- Hover tooltips
- 42 lines custom theme

**Migration**:

1. Install shadcn dropdown:
   ```bash
   npx shadcn@latest add dropdown-menu
   ```

2. Refactor DropdownButton:
   ```typescript
   import {
       DropdownMenu,
       DropdownMenuContent,
       DropdownMenuItem,
       DropdownMenuTrigger,
   } from "../ui/dropdown-menu";
   import { Loader2 } from "lucide-react";
   import { ConfirmationModal } from "../modals/ConfirmationModal";

   export function DropdownButton({ actions, renderTrigger, ...props }) {
       const [loadingActionId, setLoadingActionId] = useState(null);
       const [confirmAction, setConfirmAction] = useState(null);

       const handleAction = async (action) => {
           if (action.confirmModal?.active) {
               setConfirmAction(action);
               return;
           }

           if (action.onClick) {
               setLoadingActionId(action.id);
               await action.onClick();
               setLoadingActionId(null);
           }
       };

       return (
           <>
               <DropdownMenu>
                   <DropdownMenuTrigger asChild>
                       {renderTrigger ? renderTrigger() : <Button>Actions</Button>}
                   </DropdownMenuTrigger>
                   <DropdownMenuContent>
                       {actions.map((action) => (
                           <DropdownMenuItem
                               key={action.id}
                               onClick={() => handleAction(action)}
                               disabled={action.disabled || loadingActionId === action.id}
                               className={action.className}
                           >
                               {loadingActionId === action.id ? (
                                   <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                               ) : (
                                   action.icon && <action.icon className="mr-2 h-4 w-4" />
                               )}
                               {action.label}
                           </DropdownMenuItem>
                       ))}
                   </DropdownMenuContent>
               </DropdownMenu>

               {confirmAction && (
                   <ConfirmationModal
                       isOpen={!!confirmAction}
                       onClose={() => setConfirmAction(null)}
                       onConfirm={async () => {
                           await confirmAction.onClick();
                           setConfirmAction(null);
                       }}
                       titleText={confirmAction.confirmModal.titleText}
                       bodyText={confirmAction.confirmModal.bodyText}
                       confirmText={confirmAction.confirmModal.confirmText}
                   />
               )}
           </>
       );
   }
   ```

**Files to Modify**:
- Install: `components/ui/dropdown-menu.tsx`
- Update: `packages/base-ui/src/components/dropdowns/DropdownButton.tsx`

**Testing Checklist**:
- [ ] Dropdown opens on trigger click
- [ ] Actions execute correctly
- [ ] Loading spinners show
- [ ] Confirmation modals work
- [ ] Icons display
- [ ] Disabled actions don't click
- [ ] Custom trigger renders
- [ ] Keyboard navigation works

---

### 10.2 Popover Component (CustomPopover)

**Priority**: Low
**Risk**: Medium
**Complexity**: Medium

**Current**: Used in `SolidButton` for long-press tooltips

**Migration**:

1. Install shadcn popover:
   ```bash
   npx shadcn@latest add popover
   ```

2. Update CustomPopover:
   ```typescript
   import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

   export function CustomPopover({ content, show, position = "top", children }) {
       return (
           <Popover open={show}>
               <PopoverTrigger asChild>{children}</PopoverTrigger>
               <PopoverContent side={position} className="w-auto">
                   {content}
               </PopoverContent>
           </Popover>
       );
   }
   ```

**Files to Modify**:
- Install: `components/ui/popover.tsx`
- Update: `packages/base-ui/src/components/popovers/CustomPopover.tsx`

**Testing Checklist**:
- [ ] Popover shows on trigger
- [ ] Position is correct
- [ ] Long-press in SolidButton works
- [ ] Dismisses after timeout

---

## Phase 11: Navigation Components (VERY HIGH RISK)

**Goal**: Replace complex navigation components.

**WARNING**: These are the most complex components with extensive theming and logic. Proceed with extreme caution.

### 11.1 Navbar Component

**Priority**: Medium
**Risk**: High
**Complexity**: Medium

**Current**: `packages/base-ui/src/components/navigation/Navbar.tsx`
- Responsive toggle
- Link navigation
- Active state detection
- Fixed positioning

**Migration**:

**Note**: shadcn doesn't have a Navbar component. Options:
1. Build custom using shadcn primitives
2. Use shadcn Navigation Menu component
3. Keep Flowbite temporarily and migrate later

**Recommended**: Use shadcn Navigation Menu:

```bash
npx shadcn@latest add navigation-menu
```

```typescript
import {
    NavigationMenu,
    NavigationMenuList,
    NavigationMenuItem,
    NavigationMenuLink,
} from "../ui/navigation-menu";

export function Navbar({ links, className }) {
    return (
        <NavigationMenu className={cn("fixed top-0 z-30", className)}>
            <NavigationMenuList>
                {links.map((link) => (
                    <NavigationMenuItem key={link.href}>
                        <NavigationMenuLink
                            href={link.href}
                            active={link.active}
                        >
                            {link.label}
                        </NavigationMenuLink>
                    </NavigationMenuItem>
                ))}
            </NavigationMenuList>
        </NavigationMenu>
    );
}
```

**Files to Modify**:
- Install: `components/ui/navigation-menu.tsx`
- Update: `packages/base-ui/src/components/navigation/Navbar.tsx`

**Testing Checklist**:
- [ ] Links navigate correctly
- [ ] Active state highlights
- [ ] Mobile toggle works
- [ ] Fixed positioning correct
- [ ] Responsive on mobile

---

### 11.2 SideNav (MOST COMPLEX COMPONENT)

**Priority**: CRITICAL
**Risk**: EXTREMELY HIGH
**Complexity**: VERY HIGH

**Current**: `packages/base-ui/src/components/nav/SideNav.tsx`
- 75+ lines custom theming
- Recursive item grouping
- Collapsible sections
- Mobile responsiveness
- User profile section
- Workspace switcher
- Active state highlighting
- Hover prefetch
- Touch device detection

**Migration Strategy**:

**EXTREME CAUTION**: This is the **most complex component** in the entire package.

**Options**:

1. **Option A (Recommended)**: Keep Flowbite Sidebar, migrate LAST
   - Lowest risk
   - Allows testing all other components first
   - Can be standalone migration effort

2. **Option B**: Build custom using shadcn primitives
   - High effort
   - Custom implementation needed
   - No direct shadcn equivalent

3. **Option C**: Use third-party sidebar library
   - Evaluate: `react-pro-sidebar`, `@tremor/react`, etc.
   - May require extensive customization

**If Migrating (Option B)**:

Components needed:
```bash
npx shadcn@latest add collapsible
npx shadcn@latest add scroll-area
npx shadcn@latest add separator
# + Avatar (already installed)
# + Button (already installed)
```

Create custom Sidebar using Radix primitives:
- Use Collapsible for expandable sections
- Use ScrollArea for overflow
- Build recursive navigation structure
- Preserve ALL existing functionality

**Estimated Complexity**: 8-12 hours of development + testing

**Files to Modify**:
- Create: Custom sidebar components (multiple files)
- Update: `packages/base-ui/src/components/nav/SideNav.tsx`

**Testing Checklist** (if migrating):
- [ ] Sidebar renders on desktop
- [ ] Sidebar slides on mobile
- [ ] Navigation items clickable
- [ ] Collapsible sections expand/collapse
- [ ] Active state highlights
- [ ] Hover prefetch works
- [ ] User profile displays
- [ ] Workspace switcher works
- [ ] Icons render correctly
- [ ] Nested items indent properly
- [ ] Touch detection works
- [ ] Scroll overflow handled
- [ ] Dark mode works
- [ ] Animations smooth
- [ ] No performance regressions

**Recommendation**: **Defer to Phase 12** or later. Migrate all other components first.

---

## Phase 12: Footer Components (Low Risk)

**Goal**: Replace footer components.

### 12.1 WebFooter & FooterCompact

**Priority**: Low
**Risk**: Low
**Complexity**: Medium

**Current**:
- `WebFooter.tsx`: Multi-column footer
- `FooterCompact.tsx`: Single-row footer

**Migration**:

shadcn doesn't have Footer components. Options:
1. Build custom using basic HTML
2. Keep Flowbite (minimal impact)
3. Use custom implementation

**Recommended**: Custom implementation (simple enough):

```typescript
// WebFooter.tsx
export function WebFooter({ brand, linkColumns, social }) {
    return (
        <footer className="border-t bg-background">
            <div className="container mx-auto px-4 py-8">
                <div className="grid gap-8 md:grid-cols-4">
                    {/* Brand column */}
                    <div>
                        <a href="/" className="flex items-center gap-2">
                            {brand.logo && <img src={brand.logo} alt={brand.name} className="h-8" />}
                            <span className="text-xl font-bold">{brand.name}</span>
                        </a>
                    </div>

                    {/* Link columns */}
                    {linkColumns.map((column) => (
                        <div key={column.title}>
                            <h3 className="mb-4 font-semibold">{column.title}</h3>
                            <ul className="space-y-2">
                                {column.links.map((link) => (
                                    <li key={link.href}>
                                        <a
                                            href={link.href}
                                            className="text-muted-foreground hover:text-foreground"
                                        >
                                            {link.label}
                                        </a>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ))}
                </div>

                {/* Social icons */}
                <div className="mt-8 flex gap-4 border-t pt-8">
                    {social.map((item) => (
                        <a
                            key={item.name}
                            href={item.href}
                            className="text-muted-foreground hover:text-foreground"
                        >
                            <item.icon className="h-5 w-5" />
                        </a>
                    ))}
                </div>

                {/* Copyright */}
                <div className="mt-4 text-center text-sm text-muted-foreground">
                    © {new Date().getFullYear()} {brand.name}. All rights reserved.
                </div>
            </div>
        </footer>
    );
}
```

**Files to Modify**:
- Update: `packages/base-ui/src/components/sections/WebFooter.tsx`
- Update: `packages/base-ui/src/components/sections/FooterCompact.tsx`

**Testing Checklist**:
- [ ] Footer renders correctly
- [ ] Links navigate
- [ ] Social icons work
- [ ] Responsive on mobile
- [ ] Copyright displays

---

## Phase 13: Final Cleanup & Removal

**Goal**: Remove Flowbite completely and verify everything works.

### 13.1 Remove Flowbite Dependencies

**Steps**:

1. **Remove from package.json**:
   ```json
   // Remove these lines:
   "flowbite-react": "*",
   ```

2. **Update Tailwind configs**:
   ```typescript
   // Remove Flowbite content paths
   content: [
       "./src/**/*.{js,ts,jsx,tsx}",
       // DELETE these lines:
       // ".flowbite-react\\class-list.json",
       // "node_modules/flowbite-react/**/*.{js,ts,jsx,tsx}",
       // "node_modules/flowbite/**/*.{js,ts,jsx,tsx}",
   ],
   ```

3. **Search for remaining Flowbite imports**:
   ```bash
   # From base-ui package
   grep -r "from 'flowbite-react'" src/
   grep -r "from \"flowbite-react\"" src/
   ```

4. **Uninstall packages**:
   ```bash
   npm uninstall flowbite-react flowbite
   ```

### 13.2 Verification Tests

**Critical Tests**:
- [ ] All pages load without errors
- [ ] No console errors about missing modules
- [ ] All buttons work
- [ ] All modals open/close
- [ ] All forms submit
- [ ] All navigation works
- [ ] Mobile responsive
- [ ] Dark mode toggles
- [ ] No visual regressions

**Automated Tests** (if available):
```bash
npm run test
npm run build
npm run lint
```

### 13.3 Update Documentation

**Files to Update**:
- `README.md`: Remove Flowbite references, add shadcn info
- `CLAUDE.md`: Update component library references
- `package.json`: Verify all dependencies correct

### 13.4 Performance Check

**Metrics to Verify**:
- [ ] Bundle size (should be similar or smaller)
- [ ] Initial page load time
- [ ] Time to interactive
- [ ] Lighthouse scores

**Tools**:
```bash
# Analyze bundle
npm run build
npx next-bundle-analyzer
```

---

## Migration Priority Order (Quick Reference)

### Immediate (Low Risk, High Value)
1. ✅ Phase 0: Setup (Required first)
2. ✅ Phase 1.1: LoadingCont/Spinner
3. ✅ Phase 1.2: Badge
4. ✅ Phase 1.3: Avatar

### Early (Low-Medium Risk)
5. ✅ Phase 2.1: Label, TextInput, Checkbox
6. ✅ Phase 2.2: Select
7. ✅ Phase 3.1: Card
8. ✅ Phase 4.1: Tooltip
9. ✅ Phase 4.2: Blockquote & Rating
10. ✅ Phase 6.1: Accordion

### Mid-Stage (Medium Risk)
11. ✅ Phase 5.1: Alert
12. ✅ Phase 7.1: Tabs
13. ✅ Phase 8.1: Basic Button

### High Risk (Requires Careful Testing)
14. ⚠️ Phase 8.2: SolidButton (CRITICAL)
15. ⚠️ Phase 9.1: GenericModal
16. ⚠️ Phase 9.2: ConfirmationModal
17. ⚠️ Phase 9.3: Drawer
18. ⚠️ Phase 10.1: DropdownButton
19. ⚠️ Phase 10.2: Popover

### Very High Risk (Consider Deferring)
20. 🔴 Phase 11.1: Navbar
21. 🔴 Phase 11.2: SideNav (DEFER to last)
22. ✅ Phase 12.1: Footer components

### Final
23. ✅ Phase 13: Cleanup & Verification

---

## Risk Mitigation Strategies

### 1. Feature Flags

Add toggle to switch between Flowbite and shadcn:

```typescript
// config.ts
export const UI_CONFIG = {
    useShadcn: {
        button: true,      // Migrated
        modal: false,      // Not yet migrated
        sidebar: false,    // Keep Flowbite
    },
};

// In component
import { UI_CONFIG } from "../config";

export function SolidButton(props) {
    if (UI_CONFIG.useShadcn.button) {
        return <ShadcnButton {...props} />;
    }
    return <FlowbiteButton {...props} />;
}
```

### 2. Parallel Implementations

Keep both implementations during transition:

```
components/
  buttons/
    GeneralButtons.tsx          (main export)
    GeneralButtons.flowbite.tsx (old)
    GeneralButtons.shadcn.tsx   (new)
```

### 3. Component Aliases

Use aliases to swap implementations:

```typescript
// index.ts
export { SolidButton } from "./GeneralButtons.shadcn"; // Toggle here
// export { SolidButton } from "./GeneralButtons.flowbite";
```

### 4. Gradual Rollout

Deploy to environments incrementally:
1. Local development
2. Staging environment
3. Beta users (if applicable)
4. Production (percentage rollout)

### 5. Rollback Plan

**If issues arise**:
1. Revert to Flowbite implementation
2. Keep shadcn dependencies (no harm)
3. Fix issues before retry

**Git Strategy**:
- One component per commit
- Tag stable versions
- Easy to revert individual components

---

## Testing Strategy

### Unit Tests

For each migrated component:
```typescript
import { render, screen } from "@testing-library/react";
import { SolidButton } from "./GeneralButtons";

describe("SolidButton (shadcn)", () => {
    it("renders children", () => {
        render(<SolidButton>Click me</SolidButton>);
        expect(screen.getByText("Click me")).toBeInTheDocument();
    });

    it("shows loading spinner", () => {
        render(<SolidButton isLoading>Click me</SolidButton>);
        expect(screen.getByRole("status")).toBeInTheDocument(); // Spinner has role="status"
    });

    it("disables when loading", () => {
        render(<SolidButton isLoading>Click me</SolidButton>);
        expect(screen.getByRole("button")).toBeDisabled();
    });
});
```

### Visual Regression Tests

Use tools like:
- Chromatic
- Percy
- BackstopJS

Compare screenshots before/after migration.

### Integration Tests

Test component interactions:
```typescript
it("opens confirmation modal on checkConfirmation", async () => {
    const handleClick = jest.fn();
    render(
        <SolidButton checkConfirmation confirmationData={{ titleText: "Confirm?" }} onClick={handleClick}>
            Delete
        </SolidButton>
    );

    await userEvent.click(screen.getByText("Delete"));
    expect(screen.getByText("Confirm?")).toBeInTheDocument();
    expect(handleClick).not.toHaveBeenCalled(); // Modal blocks action
});
```

### E2E Tests

Use Playwright or Cypress:
```typescript
test("user can submit form with shadcn button", async ({ page }) => {
    await page.goto("/dashboard");
    await page.click('button:has-text("Save")');
    await expect(page.locator(".success-message")).toBeVisible();
});
```

---

## Documentation Updates

### For Developers

**File**: `packages/base-ui/README.md`

```markdown
# Base UI Package

## Migration Status

We are migrating from Flowbite React to shadcn/ui.

### Migrated Components

- [x] Button
- [x] Modal
- [x] Badge
- [x] Avatar
- [ ] Sidebar (in progress)

### Using Components

All components maintain backward-compatible APIs:

\`\`\`typescript
import { SolidButton } from "@moix197/base-ui";

<SolidButton onClick={handleSave}>Save</SolidButton>
\`\`\`

### Customization

Components use shadcn's class-variance-authority for variants:

\`\`\`typescript
<Button variant="destructive" size="lg">Delete</Button>
\`\`\`

See `src/components/ui/` for available variants.
```

### For Designers

**File**: `DESIGN_SYSTEM.md`

Document new design tokens:
- Color variables
- Spacing scale
- Typography
- Border radius
- Shadows
- Animations

---

## Estimated Timeline

**Total Effort**: 40-60 hours (for one developer)

| Phase | Complexity | Estimated Time | Priority |
|-------|-----------|----------------|----------|
| Phase 0: Setup | Medium | 2-3 hours | Immediate |
| Phase 1: Primitives | Low | 3-4 hours | Immediate |
| Phase 2: Forms | Low | 2-3 hours | Early |
| Phase 3: Cards | Low | 1-2 hours | Early |
| Phase 4: Feedback | Low | 2-3 hours | Early |
| Phase 5: Alerts | Medium | 2-3 hours | Mid |
| Phase 6: Accordion | Low | 1-2 hours | Mid |
| Phase 7: Tabs | Medium | 2-3 hours | Mid |
| Phase 8.1: Basic Button | Medium | 1-2 hours | High |
| Phase 8.2: SolidButton | Very High | 4-6 hours | Critical |
| Phase 9: Modals | High | 4-6 hours | High |
| Phase 10: Dropdowns | High | 3-4 hours | High |
| Phase 11.1: Navbar | High | 3-4 hours | Medium |
| Phase 11.2: SideNav | Very High | 8-12 hours | Defer |
| Phase 12: Footers | Low | 2-3 hours | Low |
| Phase 13: Cleanup | Medium | 2-3 hours | Final |

**Note**: Times are estimates. Actual time may vary based on:
- Developer familiarity with shadcn
- Testing thoroughness
- Issues encountered
- Design changes required

---

## Success Criteria

### Functional Requirements
- [ ] All existing features work identically
- [ ] No regressions in functionality
- [ ] All tests pass
- [ ] No console errors or warnings

### Non-Functional Requirements
- [ ] Bundle size ≤ Flowbite implementation
- [ ] Performance metrics maintained or improved
- [ ] Accessibility (WCAG 2.1 AA)
- [ ] Dark mode works throughout
- [ ] Mobile responsive

### Developer Experience
- [ ] Component APIs remain consistent
- [ ] Documentation updated
- [ ] Type safety maintained
- [ ] Easy to customize/extend

---

## Notes & Considerations

### Why shadcn/ui?

**Advantages over Flowbite**:
1. **Unstyled primitives**: Full design control without fighting framework
2. **Copy-paste approach**: Own the code, no hidden dependencies
3. **Radix UI foundation**: Battle-tested accessibility and behavior
4. **TypeScript-first**: Better DX with autocomplete and type safety
5. **Tailwind-native**: Direct integration, no theme object complexity
6. **Modern**: Active development, Next.js 15 compatible
7. **Composable**: Build custom components easily
8. **Smaller bundle**: Tree-shakeable, only ship what you use

**Trade-offs**:
- More initial setup (Phase 0)
- Some components require custom implementation
- Less opinionated (more decisions needed)

### Alternatives Considered

1. **Keep Flowbite**: Lowest effort, but limits design flexibility
2. **Headless UI**: Similar to shadcn, but less Tailwind integration
3. **Radix UI directly**: More low-level, more work
4. **Material UI**: Different design language, heavy
5. **Chakra UI**: Runtime CSS-in-JS, performance concerns

**Decision**: shadcn/ui best fits the project's needs for customization and performance.

### Custom Theme Preservation

The project has extensive custom Tailwind configuration (colors, animations, etc.). These will be **preserved** and work alongside shadcn:

```typescript
// Existing custom colors KEPT
colors: {
    primary: "var(--color-primary)",
    third: "var(--color-third)",
    // ...
}

// shadcn colors ADDED
colors: {
    // ... existing ...
    border: "hsl(var(--border))",
    input: "hsl(var(--input))",
    // ...
}
```

Both color systems coexist. Use:
- Custom colors: For brand-specific styling
- shadcn colors: For semantic UI components

---

## Questions for User

Before starting migration, clarify:

1. **Timeline**: What's the urgency? Can we migrate incrementally over weeks?
2. **Breaking changes**: Are breaking API changes acceptable (with migration guide)?
3. **Testing**: What level of testing is required before deploying each phase?
4. **Staging environment**: Is there a staging environment for gradual rollout?
5. **User impact**: Are there active users who might notice changes?
6. **Design review**: Should design team review before/after?
7. **Performance budget**: Any specific bundle size or performance targets?

---

## Conclusion

This plan provides a **safe, incremental migration path** from Flowbite React to shadcn/ui. By migrating one component at a time and maintaining backward compatibility, we minimize risk while modernizing the UI foundation.

**Key Success Factors**:
1. Start with simple components to build confidence
2. Test thoroughly after each migration
3. Keep Flowbite working until all components migrated
4. Use feature flags for gradual rollout
5. Defer complex components (SideNav) until experience gained

**Recommended First Steps**:
1. Complete Phase 0 (Setup)
2. Migrate Phases 1-4 (simple components)
3. Evaluate progress and adjust plan
4. Continue with medium-risk components
5. Tackle high-risk components last

This approach balances speed with safety, allowing for learning and adjustment throughout the migration process.

---

**Document Version**: 1.0
**Last Updated**: 2025-12-02
**Status**: Planning Phase - Awaiting Approval
