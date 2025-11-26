# Comments Implementation Plan

## Overview

Implement a reusable commenting system for projects and tasks with user mentions and notifications.

## User Preferences

-   ✅ TipTap editor for mentions
-   ✅ Custom CommentList component
-   ✅ In-app notifications only (no emails)
-   ✅ Phased implementation approach

---

## PHASE 1: Basic Comments (No Mentions Yet)

### 1.1 Complete Comments Config

**File:** `apps/base-app/src/data/config/comments.ts`

**Current Issue:** Config is incomplete - using project template with wrong data fields.

**Actions:**

-   Rewrite config with correct data fields:

    -   `name: "comments"`
    -   `model: "comments"`
    -   `singularName: "Comment"`
    -   `pluralName: "Comments"`
    -   `hideFromNav: true`

-   Add **beforeNew** hooks for auto-population:

    ```typescript
    beforeNew: [
        {
            type: "addValue",
            userValues: {
                createdBy: "userTenant._id",
                "createdByDisplay.name": "userTenant.display.name",
                "createdByDisplay.email": "userTenant.display.email",
                tenantId: "userTenant.tenantId",
            },
            staticValues: {
                visibility: "team", // Default visibility
            },
        },
    ];
    ```

-   Add **afterNew** hook for basic notifications:

    ```typescript
    afterNew: [
        {
            type: "sendNotification",
            recipients: {
                type: "relatedMembers",
                relationField: "scopeId",
                scope: "scope", // Dynamic: "projects" or "tasks"
            },
            notification: {
                title: "New comment on {scope}",
                message: "{createdByDisplay.name} added a comment",
                type: "info",
                priority: "low",
                linkTo: {
                    category: "{scope}",
                    itemId: "scopeId",
                },
            },
        },
    ];
    ```

-   Define **form fields** for new:
    ```typescript
    forms: {
        create:[
            { name: "scope", type: "hidden", validation: "text" },
            { name: "scopeId", type: "hidden", validation: "text" },
            { name: "parentId", type: "hidden", validation: "text" },
            { name: "commentScope", type: "hidden", validation: "text" },
            {
                name: "body",
                label: "Comment",
                type: "textarea",
                validation: "text",
                placeholder: "Write a comment..."
            },
            {
                name: "visibility",
                label: "Visibility",
                type: "select",
                validation: "text",
                defaultValue: "team",
                options: [
                    { value: "internal", name: "Internal Only" },
                    { value: "team", name: "Team" },
                    { value: "assignees", name: "Assignees Only" },
                    { value: "client", name: "Visible to Client" }
                ]
            }
        ],
        update: {
            values: [
                {
                    name: "body",
                    label: "Comment",
                    type: "textarea",
                    validation: "text"
                },
                {
                    name: "visibility",
                    label: "Visibility",
                    type: "select",
                    validation: "text"
                }
            ]
        }
    }
    ```

### 1.2 Create CommentList Component

**File:** `packages/base-ui/src/components/comments/CommentList.tsx`

**Purpose:** Display and manage comment threads

**Features:**

-   Display list of comments with:
    -   Author avatar and name
    -   Timestamp (formatted as "2 hours ago", etc.)
    -   Comment body
    -   Visibility badge
-   "Add Comment" inline form at top
-   Action buttons per comment:
    -   Edit (inline edit mode)
    -   Delete (with confirmation modal)
-   Empty state when no comments
-   Loading state while fetching
-   Real-time updates via useDashboardData
-   Uses Flowbite components (Card, Avatar, Badge, Button)

**Props Interface:**

```typescript
interface CommentListProps {
    comments: any[]; // From useDashboardData
    parentId: string; // Parent item _id
    parentCategory: string; // "projects" or "tasks"
    parentScope: string; // "projects" or "tasks" (for scope field)
    commentScope: string; // "project" or "task"
    onReload: () => void; // Callback to refresh comments
    currentUserTenant: any; // Current user
    activeTenant: any; // Active tenant
}
```

**Component Structure:**

```tsx
<div className="space-y-4">
    {/* Add Comment Form */}
    <CommentForm
        parentId={parentId}
        parentCategory={parentCategory}
        scope={parentScope}
        commentScope={commentScope}
        onSuccess={onReload}
        activeTenant={activeTenant}
    />

    {/* Comments List */}
    <div className="space-y-3">
        {comments.length === 0 ? (
            <EmptyState />
        ) : (
            comments.map((comment) => (
                <CommentCard
                    key={comment._id}
                    comment={comment}
                    currentUserTenant={currentUserTenant}
                    onEdit={handleEdit}
                    onDelete={handleDelete}
                />
            ))
        )}
    </div>
</div>
```

### 1.3 Create CommentForm Component

**File:** `packages/base-ui/src/components/comments/CommentForm.tsx`

**Purpose:** Inline form for creating/editing comments

**Features:**

-   Simple textarea (will be replaced with TipTap in Phase 2)
-   Visibility dropdown (optional, default to "team")
-   Submit/Cancel buttons
-   Validation using existing validation system
-   Auto-save state indicator
-   Uses existing InputTextArea component
-   Error handling with notifications

**Props Interface:**

```typescript
interface CommentFormProps {
    parentId: string;
    parentCategory: string;
    scope: string; // "projects" or "tasks"
    commentScope: string; // "project" or "task"
    onSuccess: () => void; // Callback after successful creation
    activeTenant: any;
    editMode?: boolean; // For editing existing comments
    initialData?: any; // Existing comment data if editing
    onCancel?: () => void; // Cancel edit mode
}
```

**Form Submission:**

-   Uses `/api/create` endpoint
-   Includes hidden fields (scope, scopeId, parentId, commentScope)
-   Shows success notification
-   Resets form after submission
-   Calls onSuccess callback to trigger reload

### 1.4 Create CommentCard Component (Helper)

**File:** `packages/base-ui/src/components/comments/CommentCard.tsx`

**Purpose:** Display individual comment with actions

**Features:**

-   Flowbite Card component
-   Avatar with user initials/image
-   Author name and timestamp
-   Comment body (plain text in Phase 1, mentions in Phase 2)
-   Visibility badge
-   Action menu (Edit/Delete) - only show for comment owner
-   Confirmation modal for delete

### 1.5 Export Components

**File:** `packages/base-ui/index.ts`

**Add exports:**

```typescript
export { CommentList } from "./src/components/comments/CommentList";
export { CommentForm } from "./src/components/comments/CommentForm";
export { CommentCard } from "./src/components/comments/CommentCard";
```

### 1.6 Update Projects Config

**File:** `apps/base-app/src/data/config/videography_projects.ts`

**Add to `forms.update.related` array:**

```typescript
{
    name: "comments",
    label: "Comments",
    showAtMain: true,              // Show on main tab
    showAtMainTop: false,          // Position below other content
    customComponent: "CommentList",
    relatedValue: "scopeId",
    passedValue: "_id",
    componentProps: {
        parentScope: "projects",
        commentScope: "project"
    }
}
```

### 1.7 Update Tasks Config

**File:** `apps/base-app/src/data/config/videography_tasks.ts`

**Add to `forms.update.related` array:**

```typescript
{
    name: "comments",
    label: "Comments",
    showAtMain: true,
    showAtMainTop: false,
    customComponent: "CommentList",
    relatedValue: "scopeId",
    passedValue: "_id",
    componentProps: {
        parentScope: "tasks",
        commentScope: "task"
    }
}
```

### 1.8 Register CommentList Component

**Find component mapping location** (likely in `packages/base-dashboard` or form rendering logic)

**Pattern to find:**

-   Search for where `SelectionGrid` is registered
-   Find the component mapping object/function
-   Add `"CommentList": CommentList` to the mapping

**Files to check:**

-   `packages/base-dashboard/src/components/tabs/MainWithTabs.tsx`
-   `packages/base-dashboard/src/components/tabs/GeneralTab.tsx`
-   Look for `customComponent` handling code

---

## PHASE 2: Add Mentions & Notifications

### 2.1 Install TipTap Dependencies

**Run in project root:**

```bash
npm install @tiptap/react @tiptap/starter-kit @tiptap/extension-mention
```

**Package versions:**

-   `@tiptap/react@^2.x`
-   `@tiptap/starter-kit@^2.x`
-   `@tiptap/extension-mention@^2.x`

### 2.2 Create MentionTextarea Component

**File:** `packages/base-ui/src/components/comments/MentionTextarea.tsx`

**Purpose:** Rich text editor with user mention support

**Features:**

-   TipTap editor configured with:
    -   StarterKit (basic formatting)
    -   Mention extension (@ trigger)
-   User search triggered by `@` character
-   Dropdown with user list (fetched via useDashboardData)
-   Search/filter users by name
-   Select user to insert mention
-   Mentions displayed with highlighting/badge
-   Extract mentions array for backend submission
-   Styled with Flowbite/Tailwind theme

**Props Interface:**

```typescript
interface MentionTextareaProps {
    value: string; // Current text content
    onChange: (
        text: string, // Updated text with mention syntax
        mentions: MentionData[] // Extracted mentions array
    ) => void;
    placeholder?: string;
    activeTenantId: string; // For fetching users
    className?: string;
}

interface MentionData {
    subjectId: string; // UserTenant _id
    display: {
        name: string;
        email: string;
    };
}
```

**Implementation Pattern:**

```typescript
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Mention from "@tiptap/extension-mention";

// Configure mention extension
const MentionExtension = Mention.configure({
    HTMLAttributes: {
        class: "mention",
    },
    suggestion: {
        items: async ({ query }) => {
            // Fetch users via useDashboardData
            // Filter by query
            // Return user list
        },
        render: () => {
            // Render mention dropdown
        },
    },
});

const editor = useEditor({
    extensions: [StarterKit, MentionExtension],
    content: value,
    onUpdate: ({ editor }) => {
        const html = editor.getHTML();
        const mentions = extractMentions(html);
        onChange(html, mentions);
    },
});
```

**Mention Syntax:**

-   Store as: `@[User Name](userId)`
-   Display as: Badge with user name
-   Extract userId for mentions array

### 2.3 Update CommentForm to Use MentionTextarea

**File:** `packages/base-ui/src/components/comments/CommentForm.tsx`

**Changes:**

-   Replace `InputTextArea` with `MentionTextarea`
-   Add state for mentions array: `const [mentions, setMentions] = useState<MentionData[]>([])`
-   Update onChange handler to receive both text and mentions
-   Include mentions in form submission data
-   Pass activeTenantId to MentionTextarea

**Updated submission:**

```typescript
const handleSubmit = async () => {
    const data = {
        scope,
        scopeId: parentId,
        parentId,
        commentScope,
        body: commentText,
        mentions: mentions, // Include mentions array
        visibility: selectedVisibility,
    };

    const result = await postCall("/api/create", {
        category: "comments",
        data,
        activeTenant,
    });

    showNotification(result);
    if (!result.err) {
        onSuccess();
        setCommentText("");
        setMentions([]);
    }
};
```

### 2.4 Create Mention Parser Helper

**File:** `packages/helpers/src/mentionParser.ts`

**Purpose:** Utilities for parsing and rendering mentions

**Functions:**

1. **parseMentionsFromText**

```typescript
/**
 * Extract mention data from TipTap HTML output
 * @param html - HTML string from TipTap editor
 * @returns Array of mention objects
 */
export function parseMentionsFromText(html: string): MentionData[] {
    const mentionRegex = /@\[([^\]]+)\]\(([^)]+)\)/g;
    const mentions: MentionData[] = [];
    let match;

    while ((match = mentionRegex.exec(html)) !== null) {
        const [_, name, userId] = match;
        mentions.push({
            subjectId: userId,
            display: { name, email: "" }, // Email resolved on backend if needed
        });
    }

    return mentions;
}
```

2. **validateMentions**

```typescript
/**
 * Filter mentions to only include valid users
 * @param mentions - Mention array from form
 * @param validUserIds - Array of valid UserTenant IDs
 * @returns Filtered mention array
 */
export function validateMentions(
    mentions: MentionData[],
    validUserIds: string[]
): MentionData[] {
    return mentions.filter((m) => validUserIds.includes(m.subjectId));
}
```

3. **highlightMentions**

```typescript
/**
 * Render comment body with highlighted mentions
 * @param text - Comment body text
 * @param mentions - Array of mention objects
 * @returns JSX with highlighted mentions
 */
export function highlightMentions(
    text: string,
    mentions: MentionData[]
): JSX.Element {
    // Parse mention syntax and replace with Badge components
    // Return JSX with highlighted mentions
}
```

**Export from:** `packages/helpers/index.ts`

```typescript
export {
    parseMentionsFromText,
    validateMentions,
    highlightMentions,
} from "./src/mentionParser";
```

### 2.5 Update CommentList to Display Mentions

**File:** `packages/base-ui/src/components/comments/CommentList.tsx`

**Changes:**

-   Import `highlightMentions` from helpers
-   Update CommentCard to use `highlightMentions` for body display
-   Pass mentions array to highlightMentions
-   Style mentions with Flowbite Badge component
-   Optional: Make mentions clickable (link to user profile)

**Example:**

```tsx
<div className="prose prose-sm">
    {highlightMentions(comment.body, comment.mentions || [])}
</div>
```

### 2.6 Update Comments Config - Add Mention Notification Hook

**File:** `apps/base-app/src/data/config/comments.ts`

**Add to `afterNew` array:**

```typescript
{
    type: "sendNotification",
    recipients: {
        type: "specificUsers",
        fields: ["mentions.*.subjectId"]  // All mentioned users (array flattening)
    },
    notification: {
        title: "You were mentioned in a comment",
        message: "{createdByDisplay.name} mentioned you in a comment on {scope}",
        type: "info",
        priority: "normal",
        linkTo: {
            category: "{scope}",
            itemId: "scopeId"
        }
    }
}
```

**Note:** If `mentions.*.subjectId` array flattening doesn't work automatically, may need to create a custom notification hook or modify backend to handle mention notifications.

### 2.7 Backend Validation (If Needed)

**Check:** `/api/create/route.ts`

**Verify:**

-   Mentions array is being saved to database
-   UserTenant IDs in mentions are valid
-   No SQL injection or XSS vulnerabilities in mention data

**If needed, add validation:**

-   Validate mention format
-   Verify mentioned users exist in tenant
-   Sanitize user display names
-   Limit number of mentions per comment

---

## FILES TO CREATE

### Phase 1:

1. ✅ `packages/base-ui/src/components/comments/CommentList.tsx`
2. ✅ `packages/base-ui/src/components/comments/CommentForm.tsx`
3. ✅ `packages/base-ui/src/components/comments/CommentCard.tsx`

### Phase 2:

4. ✅ `packages/base-ui/src/components/comments/MentionTextarea.tsx`
5. ✅ `packages/helpers/src/mentionParser.ts`

---

## FILES TO MODIFY

### Phase 1:

1. ✅ `apps/base-app/src/data/config/comments.ts` - Complete rewrite
2. ✅ `apps/base-app/src/data/config/videography_projects.ts` - Add comments to related
3. ✅ `apps/base-app/src/data/config/videography_tasks.ts` - Add comments to related
4. ✅ `packages/base-ui/index.ts` - Export CommentList, CommentForm, CommentCard
5. ✅ Component registry file - Register CommentList (find where SelectionGrid is mapped)

### Phase 2:

6. ✅ `packages/base-ui/src/components/comments/CommentForm.tsx` - Replace textarea with MentionTextarea
7. ✅ `packages/base-ui/src/components/comments/CommentList.tsx` - Add mention highlighting
8. ✅ `apps/base-app/src/data/config/comments.ts` - Add mention notification hook
9. ✅ `packages/base-ui/index.ts` - Export MentionTextarea
10. ✅ `packages/helpers/index.ts` - Export mention helpers
11. ⚠️ `/api/create/route.ts` - Add validation if needed

---

## TESTING CHECKPOINTS

### Phase 1 Testing:

-   [ ] Navigate to project detail page
-   [ ] See "Comments" section on main tab
-   [ ] Add a comment with text and visibility
-   [ ] Comment appears in list with author, timestamp
-   [ ] Visibility badge displays correctly
-   [ ] Edit own comment (inline edit)
-   [ ] Delete own comment (with confirmation)
-   [ ] Cannot edit/delete other users' comments
-   [ ] Comment notifications sent to project members
-   [ ] Repeat tests for task detail page
-   [ ] Test visibility filtering (internal vs team vs client)
-   [ ] Test empty state when no comments

### Phase 2 Testing:

-   [ ] Type `@` in comment input
-   [ ] User search dropdown appears
-   [ ] Filter users by typing name
-   [ ] Select user from dropdown
-   [ ] Mention appears highlighted in input
-   [ ] Submit comment with mention
-   [ ] Mention saved to `mentions` array in database
-   [ ] Mentioned user receives in-app notification
-   [ ] Click notification navigates to correct item
-   [ ] Mention displays highlighted in comment list
-   [ ] Multiple mentions in one comment work
-   [ ] Mention non-existent user shows error or filters out
-   [ ] Edit comment preserves mentions
-   [ ] Delete mention from text removes from mentions array

### Edge Cases:

-   [ ] Mention user who loses access to parent item (should still see notification?)
-   [ ] Very long comment (100+ lines)
-   [ ] Comment with only mentions, no other text
-   [ ] Special characters in comment body
-   [ ] Concurrent comments from multiple users
-   [ ] Comment on item, then item is deleted
-   [ ] User mentioned is deleted/deactivated

---

## REUSABILITY PRINCIPLES

### ✅ Using Existing Patterns:

1. **Notification hooks** - Following `sendNotification` pattern from interests config
2. **useDashboardData** - For fetching comments and users
3. **Config-driven approach** - Generic via `scope`, `scopeId`, `componentProps`
4. **Flowbite components** - Card, Avatar, Badge, Button, Textarea, Modal
5. **Helper functions** - Mention parser in `@moix197/helpers` package
6. **Validation system** - Existing text validation
7. **Auto-save** - Using existing auto-save hooks
8. **Notification system** - Using `useNotificationActions()` hook

### ✅ Generic Implementation:

1. **CommentList works for ANY parent** - Not hardcoded to projects/tasks

    - Uses `scope` (category) and `scopeId` (parent ID)
    - `componentProps` make it reusable
    - Can add to weddings, assets, bookings, etc.

2. **MentionTextarea reusable** - Can use in other contexts

    - Task descriptions
    - Notes fields
    - Messages/chat

3. **Mention parser generic** - Works for any text field with mention syntax

4. **Notification hook follows pattern** - Uses existing `sendNotification` type

### ✅ DRY Principles:

1. **Shared CommentForm** - Used for both create and edit
2. **Mention parser helpers** - Extract, validate, highlight functions
3. **TipTap config** - Reusable editor configuration
4. **Component exports** - Centralized in index.ts
5. **No duplication** - Projects and tasks use same CommentList component

### 🚫 NOT Hardcoded:

-   No hardcoded "projects" or "tasks" strings in components
-   No hardcoded user lists
-   No hardcoded visibility options (from config)
-   No hardcoded notification messages (from config)
-   No direct API calls (use existing helpers)

---

## DEPENDENCIES

### Phase 1:

-   No new dependencies (uses existing packages)

### Phase 2:

```bash
npm install @tiptap/react @tiptap/starter-kit @tiptap/extension-mention
```

**Versions:**

-   `@tiptap/react@^2.1.0`
-   `@tiptap/starter-kit@^2.1.0`
-   `@tiptap/extension-mention@^2.1.0`

---

## ADDITIONAL NOTES

### Comment Model Fields Already Present:

-   ✅ `mentions` array with `subjectId` and `display` fields
-   ✅ `scope` and `scopeId` for dynamic parent references
-   ✅ `commentScope` for classification
-   ✅ `visibility` for access control
-   ✅ `attachments` (not implemented in Phase 1/2, future enhancement)
-   ✅ Indexes optimized for queries

### Notification System:

-   ✅ Supports `type: "specificUsers"` with field paths
-   ✅ Supports string interpolation `{field}` in messages
-   ✅ Supports dynamic category linking `{scope}`
-   ⚠️ May need to verify `mentions.*.subjectId` array flattening works

### Existing Components to Leverage:

-   ✅ InputTextArea (Phase 1)
-   ✅ SolidButton
-   ✅ GenericModal (for delete confirmation)
-   ✅ Flowbite components (Card, Avatar, Badge, etc.)
-   ✅ useNotificationActions hook

### Phase 1 Can Be Tested Independently:

-   Basic commenting without mentions
-   All CRUD operations work
-   Notifications sent to item members
-   Can deploy to production if needed
-   Phase 2 enhances without breaking changes

### Future Enhancements (Not in Plan):

-   File attachments support (model already has field)
-   Nested replies/threading
-   Reactions/emoji support
-   Comment editing history
-   Comment search/filter
-   Markdown rendering (TipTap can support)
-   Real-time typing indicators
-   Read receipts
-   Comment templates

---

## SUCCESS CRITERIA

### Phase 1:

✅ Users can add comments to projects and tasks
✅ Comments display with author, timestamp, visibility
✅ Users can edit/delete their own comments
✅ Notifications sent when new comments added
✅ Comments work for both projects and tasks without code duplication

### Phase 2:

✅ Users can mention other users with @ syntax
✅ Mentioned users receive in-app notifications
✅ Mentions display highlighted in comment threads
✅ Mention picker shows filtered user list
✅ Invalid mentions are filtered out or show errors

### Overall:

✅ Implementation follows existing codebase patterns
✅ Reusable and generic (not hardcoded)
✅ DRY and KISS principles followed
✅ Uses helpers package for shared logic
✅ Uses Flowbite React components
✅ No unnecessary complexity

---

## IMPLEMENTATION ORDER

1. **Phase 1.1** - Fix comments config
2. **Phase 1.2-1.4** - Build CommentList, CommentForm, CommentCard components
3. **Phase 1.5** - Export components
4. **Phase 1.6-1.7** - Add to projects/tasks configs
5. **Phase 1.8** - Register component mapping
6. **Test Phase 1** ✅
7. **Phase 2.1** - Install TipTap
8. **Phase 2.2** - Build MentionTextarea
9. **Phase 2.4** - Build mention parser helpers
10. **Phase 2.3** - Integrate MentionTextarea into CommentForm
11. **Phase 2.5** - Add mention highlighting to CommentList
12. **Phase 2.6** - Add mention notification hook
13. **Phase 2.7** - Backend validation if needed
14. **Test Phase 2** ✅

---

**END OF PLAN**
