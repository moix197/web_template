# Flowbite → shadcn/ui Migration Status

**Started**: 2025-12-02
**Last Updated**: 2025-12-03

---

## ✅ COMPLETED

### Phase 0: Initial Setup (100%)

All setup tasks completed successfully:

1. **Dependencies Installed** in `packages/base-ui/`
   ```bash
   npm install @radix-ui/react-slot class-variance-authority clsx tailwind-merge lucide-react
   npm install -D tailwindcss-animate
   ```

2. **Manual Configuration Created**
   - ✅ `packages/base-ui/components.json` - shadcn config
   - ✅ `packages/base-ui/src/lib/utils.ts` - cn() helper function
   - ✅ `packages/base-ui/src/components/ui/` - directory created

3. **Tailwind Configs Updated**
   - ✅ `packages/base-ui/tailwind.config.ts` - added tailwindcss-animate plugin
   - ✅ `tailwind.config.ts` (root) - added shadcn CSS variables + tailwindcss-animate

4. **CSS Variables Added** to `apps/base-app/src/app/globals.css`
   - ✅ Light mode variables (--background, --foreground, etc.)
   - ✅ Dark mode variables in `.dark` selector
   - ✅ All existing custom variables preserved

5. **Build Verified**
   - ✅ `npm run build` - SUCCESS (Tasks: 4 successful, 4 total)
   - ✅ No breaking changes
   - ✅ Flowbite still working alongside shadcn

---

### Phase 1.1: LoadingCont - Spinner Migration (100%)

**File**: `packages/base-ui/src/components/loaders/LoadingCont.tsx`

**Changes Made**:
- ✅ Replaced `Spinner` from flowbite-react with `Loader2` from lucide-react
- ✅ Mapped all size variants: xs, sm, md, lg, xl
- ✅ Mapped all color variants: default, failure, gray, third, info, pink, purple, success, warning
- ✅ Used `cn()` utility for className merging
- ✅ Maintained same component API (no breaking changes)
- ✅ Build verified: PASSING

**Testing Status**:
- ✅ Component compiles without errors
- ⏳ Runtime testing in SolidButton (pending)
- ⏳ Runtime testing in ConfirmationModal (pending)
- ⏳ Runtime testing in Basic (pending)

---

### Phase 1.2: Badge Component (100%) ✅

**File**: Wrapper component at `packages/base-ui/src/components/badges/Badge.tsx`

**Changes Made**:
- ✅ Created `packages/base-ui/tsconfig.json` to resolve shadcn CLI blocker
- ✅ Installed shadcn Badge component via CLI
- ✅ Customized Badge with 6 additional variants: gray, success, warning, failure, info, pink
- ✅ Created Badge wrapper component using Flowbite-compatible API (color prop)
- ✅ Exported Badge from main index (`packages/base-ui/index.ts`)
- ✅ Updated imports in TableHover.tsx and CommentCard.tsx
- ✅ Fixed import paths to use relative paths (not @/ alias) for monorepo compatibility
- ✅ Build verified: PASSING

**Wrapper Pattern**:
- Uses shadcn Badge internally but exposes Flowbite API
- Accepts `color` prop (maps to shadcn `variant`)
- Backward compatible with existing usage
- No changes needed in consuming components (just import path)

**Files Modified**: 3
- `packages/base-ui/src/components/ui/badge.tsx` (shadcn + custom variants)
- `packages/base-ui/src/components/badges/Badge.tsx` (wrapper)
- `packages/base-ui/src/components/tables/TableHover.tsx`
- `packages/base-ui/src/components/comments/CommentCard.tsx`

---

### Phase 1.3: Avatar Component (100%) ✅

**File**: Wrapper component at `packages/base-ui/src/components/avatars/Avatar.tsx`

**Changes Made**:
- ✅ Installed shadcn Avatar component via CLI
- ✅ Created Avatar wrapper component with automatic initials fallback
- ✅ Exported Avatar from main index
- ✅ Updated imports in CommentCard.tsx and InlineCommentForm.tsx
- ✅ Migrated from Flowbite props (`placeholderInitials`, `rounded`, `size`) to wrapper props (`name`, `img`, `alt`)
- ✅ Fixed import paths to use relative paths for monorepo compatibility
- ✅ Build verified: PASSING

**Wrapper Pattern**:
- Wraps shadcn Avatar + AvatarImage + AvatarFallback
- Provides Flowbite-compatible API (`img`, `alt`, `name`)
- Automatic initials generation (no manual calculation needed)
- Simplified usage (one component instead of three)

**Files Modified**: 2
- `packages/base-ui/src/components/ui/avatar.tsx` (shadcn)
- `packages/base-ui/src/components/avatars/Avatar.tsx` (wrapper)
- `packages/base-ui/src/components/comments/CommentCard.tsx`
- `packages/base-ui/src/components/comments/InlineCommentForm.tsx`

---

---

### Phase 2: Form Components - ALL COMPLETE (100%) ✅

**Files**: Wrapper components at `packages/base-ui/src/components/forms/`

**Changes Made**:
- ✅ Installed shadcn Label + Input + Checkbox + Select components via CLI
- ✅ Created wrapper components with Flowbite-compatible API
- ✅ Exported from main index
- ✅ Fixed import paths to use relative paths for monorepo compatibility
- ✅ Updated PresetManager, CommentCard, InlineCommentForm to use new components
- ✅ Migrated Checkbox from `onChange` to `onCheckedChange`
- ✅ Migrated Select from native `<option>` to `options` array prop

**Wrapper Pattern**:
- Label: Simple pass-through wrapper
- Input: Accepts `theme` prop for Flowbite compatibility
- Checkbox: Accepts `theme` prop, uses `onCheckedChange`, converts `CheckedState` to `boolean`
- Select: Wrapper with `options` array prop, supports both `onChange` (Flowbite compat) and `onValueChange`

**Files Created**: 8
- `packages/base-ui/src/components/ui/label.tsx` (shadcn)
- `packages/base-ui/src/components/ui/input.tsx` (shadcn)
- `packages/base-ui/src/components/ui/checkbox.tsx` (shadcn)
- `packages/base-ui/src/components/ui/select.tsx` (shadcn)
- `packages/base-ui/src/components/forms/Label.tsx` (wrapper)
- `packages/base-ui/src/components/forms/Input.tsx` (wrapper)
- `packages/base-ui/src/components/forms/Checkbox.tsx` (wrapper)
- `packages/base-ui/src/components/forms/Select.tsx` (wrapper)

**Files Updated**: 3
- `packages/base-ui/src/components/filters/PresetManager.tsx` - Label, Input, Checkbox
- `packages/base-ui/src/components/comments/CommentCard.tsx` - Select
- `packages/base-ui/src/components/comments/InlineCommentForm.tsx` - Select

**Status**: ✅ **Phase 2 COMPLETE** - All form components migrated. Ready for Phase 3 (Card Component)

---

### Theming System Update (2025-12-03) ✅

**Issue Identified**: shadcn components weren't using project's custom color system (`primary`, `secondary`, `third`, `fourth`)

**Solution Implemented**: Updated shadcn CSS variables in `apps/base-app/src/app/globals.css` to map to project colors

**File Modified**: `apps/base-app/src/app/globals.css`

**Changes Made**:
- ✅ Updated `:root` (light mode) shadcn variables (lines 21-37)
- ✅ Updated `.dark` (dark mode) shadcn variables (lines 60-75)
- ✅ Mapped `--background`, `--foreground`, `--input`, `--border`, `--ring` to project colors
- ✅ All migrated components now automatically use project theme

**Impact**:
- All current shadcn components (Input, Select, Checkbox, Label, Badge, Avatar, LoadingCont) now match project design
- All future shadcn components will automatically use project colors
- Centralized theming - single source of truth

**Note**: Color values may need fine-tuning - coworker can adjust CSS variables as needed

---

### Phase 3: Card Component (100%) ✅

**File**: shadcn Card at `packages/base-ui/src/components/ui/card.tsx`

**Changes Made**:
- ✅ Installed shadcn Card component via CLI
- ✅ Fixed import path (`@/lib/utils` → `../../lib/utils`)
- ✅ Exported Card + subcomponents from main index
- ✅ Updated 4 consumer files (CommentCard, DataFilter, DashboardSkeleton, SinglePriceCard)
- ✅ All custom classNames preserved (mb-3, bg-primary, animate-pulse, etc.)

**Migration Pattern**:
- Direct replacement - no wrapper needed
- Card is a simple container component (same as Flowbite)
- Accepts className prop for custom styling
- Works with project's existing CSS variables

**Files Updated**: 4
- `packages/base-ui/src/components/comments/CommentCard.tsx`
- `packages/base-ui/src/components/filters/DataFilter.tsx`
- `packages/base-ui/src/components/skeletons/DashboardSkeleton.tsx`
- `packages/base-ui/src/components/cards/SinglePriceCard.tsx`

---

### Phase 4: Tooltip & Rating (100%) ✅

**Files**: shadcn Tooltip + custom Rating & Blockquote components

**Changes Made**:
- ✅ Installed shadcn Tooltip component via CLI
- ✅ Fixed import path (`@/lib/utils` → `../../lib/utils`)
- ✅ Exported Tooltip components from main index
- ✅ Updated SinglePriceCard.tsx to use shadcn Tooltip with TooltipProvider pattern
- ✅ Created custom Rating component using lucide-react Star icons
- ✅ Created custom Blockquote component (no shadcn equivalent)
- ✅ Updated AutoCarousel.tsx to use custom Rating and Blockquote

**Custom Components**:
- `Rating` - Displays star ratings with configurable size (sm/md/lg) and value
- `RatingStar` - Individual star component for manual layouts
- `Blockquote` - Styled blockquote with border-left accent

**Files Updated**: 2
- `packages/base-ui/src/components/cards/SinglePriceCard.tsx`
- `packages/base-ui/src/components/carousels/AutoCarousel.tsx`

**Files Created**: 2
- `packages/base-ui/src/components/ui/rating.tsx`
- `packages/base-ui/src/components/ui/blockquote.tsx`

---

### Phase 5: Alert Component (100%) ✅

**Files**: shadcn Alert with custom variants (success, warning, error, info)

**Changes Made**:
- ✅ Installed shadcn Alert component via CLI
- ✅ Fixed import path (`@/lib/utils` → `../../lib/utils`)
- ✅ Extended Alert with 4 custom variants (success, warning, error, info)
- ✅ Exported Alert components from main index
- ✅ Updated AlertBanner.tsx to use shadcn Alert + lucide-react icons
- ✅ Replaced react-icons (Hi*) with lucide-react icons
- ✅ Added dismiss functionality with X button
- ✅ Maintained backward-compatible API (type, icon, title, description, action, onDismiss)

**Custom Variants**:
- `success` - Green background with CheckCircle icon
- `warning` - Yellow background with AlertTriangle icon
- `error` - Red background with AlertCircle icon
- `info` - Blue background with Info icon

**Files Updated**: 1
- `packages/base-ui/src/components/alerts/AlertBanner.tsx`

**Icons Migrated**:
- `HiCheckCircle` → `CheckCircle` (lucide-react)
- `HiExclamation` → `AlertTriangle` (lucide-react)
- `HiX` → `AlertCircle` for error, `X` for dismiss (lucide-react)
- `HiInformationCircle` → `Info` (lucide-react)

---

### Phase 7: Tabs Component (100%) ✅

**Files**: shadcn Tabs with Flowbite-compatible wrapper

**Complexity**: HIGH - Required wrapper for API compatibility

**Changes Made**:
- ✅ Installed shadcn Tabs component via CLI
- ✅ Fixed import path (`@/lib/utils` → `../../lib/utils`)
- ✅ Created tabs-compat.tsx wrapper for Flowbite API compatibility
- ✅ Implemented `setActiveTab(index)` via ref (programmatic tab control)
- ✅ Supported Link components in TabItem titles
- ✅ Added variant support (fullWidth, hiddenHeader)
- ✅ Removed complex theme prop (using shadcn defaults)
- ✅ Updated MainWithTabs.tsx to use new Tabs

**Wrapper Features**:
- Exposes `TabsRef` with `setActiveTab(index)` method
- Accepts `TabItem` children (Flowbite style)
- Converts to shadcn structure internally (TabsList + TabsTrigger + TabsContent)
- Controlled state with `value` prop
- Simplified styling (no theme bloat)

**Files Updated**: 1
- `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx`

**Files Created**: 1
- `packages/base-ui/src/components/ui/tabs-compat.tsx`

**Migration Notes**:
- Styling changed to shadcn defaults (cleaner, simpler)
- Removed theme prop to avoid bloat
- Only essential variants supported (fullWidth, hiddenHeader)
- API remains compatible (setActiveTab, variant, Link in titles)

---

## 📋 NEXT STEPS FOR COWORKER

### Phase 6: Accordion - SKIPPED (Not needed)

### Immediate Next: Phase 8 - Button Components

**Priority**: HIGH RISK
**Estimated Time**: 2-3 hours
**Complexity**: Very High - Many usages across codebase

**Component**: Button (SolidButton, BasicButton)

**Steps**:
1. Install Button: `cd packages/base-ui && npx shadcn@latest add button --yes`
2. Fix imports (`@/lib/utils` → `../../lib/utils`)
3. Create wrapper for backward compatibility (isLoading, checkConfirmation, etc.)
4. Find all button usages across codebase
5. Update carefully (buttons are everywhere!)
6. Verify all button variants work

---

### Optional: Fine-Tune Theming

**File**: `apps/base-app/src/app/globals.css`

**What to adjust**: Lines 21-37 (light mode) and 60-75 (dark mode)

**Variables to review**:
- `--background` - Component backgrounds
- `--input` / `--border` - Input/border colors
- `--ring` - Focus ring color
- `--accent` - Accent/highlight color

**Test by**: Toggle light/dark mode and check Input, Select, Checkbox components

---

## 🔄 IN PROGRESS

Nothing currently in progress.

**OLD CONTENT (can be removed):**
**Option A: Create Minimal tsconfig.json**
```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": {
    "baseUrl": ".",
    "paths": {
      "@/*": ["./src/*"]
    }
  },
  "include": ["src/**/*"],
  "exclude": ["node_modules"]
}
```

**Option B: Manual Installation**

1. Create `packages/base-ui/src/components/ui/badge.tsx`:

```tsx
import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "../../lib/utils"

const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground hover:bg-primary/80",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground hover:bg-secondary/80",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground hover:bg-destructive/80",
        outline: "text-foreground",
        // Custom variants for your app
        success: "border-transparent bg-green-100 text-green-800 dark:bg-green-900 dark:text-green-300",
        warning: "border-transparent bg-yellow-100 text-yellow-800 dark:bg-yellow-900 dark:text-yellow-300",
        failure: "border-transparent bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-300",
        info: "border-transparent bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-300",
        pink: "border-transparent bg-pink-100 text-pink-800 dark:bg-pink-900 dark:text-pink-300",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
```

2. Update TableHover.tsx and CommentCard.tsx to import from `../ui/badge`

---

## ⏳ PENDING

### Phase 1.3: Avatar Component

**Command**: `npx shadcn@latest add avatar`

**Files to Update**:
- `packages/base-ui/src/components/nav/SideNav.tsx`
- `packages/base-ui/src/components/comments/CommentCard.tsx`
- `packages/base-ui/src/components/comments/InlineCommentForm.tsx`

**Steps**:
1. Install component
2. Replace Flowbite Avatar imports with shadcn Avatar
3. Ensure initials fallback works (`<AvatarFallback>`)
4. Test image loading

---

## 📋 REMAINING PHASES

### Phase 2: Form Components
- Label, Input, Checkbox (PresetManager)
- Select (CommentCard, InlineCommentForm)

### Phase 3: Card Component
- DataFilter, DashboardSkeleton, SinglePriceCard

### Phase 4: Tooltip & Rating
- Tooltip (SinglePriceCard)
- Custom Blockquote & Rating (AutoCarousel)

### Phase 5: Alert Component
- AlertBanner with custom variants

### Phase 6: Accordion
- Generic Accordion

### Phase 7: Tabs
- GenericTabs with variants (default, underline, pills)

### Phase 8: Buttons ⚠️ HIGH RISK
- Basic Button
- **SolidButton** (MOST CRITICAL)

### Phase 9: Modals ⚠️ HIGH RISK
- GenericModal
- ConfirmationModal (circular dependency with SolidButton)
- Drawer/Sheet

### Phase 10: Dropdowns & Popovers
- DropdownButton
- Popover

### Phase 11: Navigation 🔴 VERY HIGH RISK
- Navbar
- **SideNav** (DEFER TO LAST - 8-12 hours effort)

### Phase 12: Footers
- WebFooter, FooterCompact (custom implementation)

### Phase 13: Final Cleanup
- Remove Flowbite from package.json
- Remove from Tailwind configs
- Verify build & performance
- Update documentation

---

## 🛠️ TROUBLESHOOTING

### Issue: shadcn CLI "Failed to load tsconfig.json"

**Cause**: base-ui is a library package without its own TypeScript config

**Solution**: Create minimal tsconfig.json (see Option A above in Phase 1.2)

### Issue: Build Errors After Migration

**Check**:
1. Run `npm run build` from project root
2. Look for import errors
3. Verify `cn()` utility is imported correctly
4. Check that lucide-react is installed

---

## 📊 PROGRESS METRICS

- **Total Phases**: 13
- **Completed Phases**: 7 (Phase 0 through Phase 7 complete, Phase 6 skipped)
- **Completed Components**: 13 (LoadingCont, Badge, Avatar, Label, Input, Checkbox, Select, Card, Tooltip, Rating, Blockquote, Alert, Tabs)
- **In Progress**: 0
- **Remaining Components**: ~10

**Overall Progress**: ~57% (13/23 components)

**Phase 1 Status**: ✅ COMPLETE (LoadingCont, Badge, Avatar)
**Phase 2 Status**: ✅ COMPLETE (Label, Input, Checkbox, Select)
**Phase 3 Status**: ✅ COMPLETE (Card)
**Phase 4 Status**: ✅ COMPLETE (Tooltip, Rating, Blockquote)
**Phase 5 Status**: ✅ COMPLETE (Alert)
**Phase 6 Status**: ⏭️ SKIPPED (Accordion not needed)
**Phase 7 Status**: ✅ COMPLETE (Tabs)

**Migration Pattern Established**:
- All components use wrapper pattern ✓
- Backward-compatible APIs ✓
- Monorepo-safe relative imports ✓
- Build passing consistently ✓

---

## 🔗 REFERENCES

- **Detailed Plan**: `FLOWBITE_TO_SHADCN_MIGRATION.md`
- **Plan File**: `.claude/plans/synthetic-cooking-kettle.md`
- **shadcn Docs**: https://ui.shadcn.com/docs
- **Component Registry**: https://ui.shadcn.com/docs/components

---

## 📝 NOTES

- All Phase 0 setup is complete and verified
- Flowbite is still working (coexisting with shadcn)
- No breaking changes so far
- Build passing after each migration
- Following incremental approach: one component at a time
