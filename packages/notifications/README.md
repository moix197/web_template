# @moix197/notifications

Notification system for the platform. Provides a toast/bell notification stack, dropdown panel, and hooks for triggering notifications from any component.

---

## Overview

- **`useNotificationActions()`** — hook to fire toast notifications (`showNotification`, which returns the id `dismissNotification` takes; dismissing cancels a countdown). Always use this; never call `useNotifications()` or `alert()` directly (CLAUDE.md invariant).
- **`notificationFromResponse(body: unknown): NotificationInput`** — turns an untyped API response body (e.g. from `postCall`/`getCall`) into a `NotificationInput`: `err` (any truthy value becomes `true`), `title`, `message`, `type` (strings), `autoHideDuration`, `countdown` (numbers). Other fields are ignored; `null`/`undefined` throws a `TypeError` (a missing response is never shown as a success), any other non-object body gives `{}`. Usage: `showNotification(notificationFromResponse(result))`.
- **`NotificationDropdown`** — bell icon + dropdown panel with unread count, mark-all-read, and relative timestamps. `canDelete={false}` hides the delete button, for a role without `notifications:delete` (default: shown). `onReadChange(ids, read)` is called with `true` as soon as notifications are marked read, before they are saved, and with `false` when the save failed: change the `notifications` you pass, so list and count are right at once. After a failure some may be saved, so read them again. `onDeleted(id)` is called once a notification is deleted: take it out of the `notifications` you pass. `NotificationCenter` passes them on; the dashboard uses `useOwnNotifications` (`apps/base-app/src/hooks`).
- **`NotificationContainer`** — holds the notifications and mounts the toaster. Toasts appear only if `<Notification />` is rendered once inside it. A notification with `countdown` stays open until the countdown ends (then `onCountdownComplete` runs) or the user closes it, which cancels it. The first two `actions` are shown as buttons. Used on the login page which lives outside `DashboardLayout`.
- **`Notification`** — renders nothing itself: sends the container's notifications to the toaster. Mounted in the dashboard layout and on the login page.

---

## Usage

```tsx
import { useNotificationActions } from "@moix197/notifications";

export function MyButton() {
    const { showNotification } = useNotificationActions();

    return (
        <button onClick={() => showNotification({ err: false, message: "Saved!" })}>
            Save
        </button>
    );
}
```

---

## Mark all read

`NotificationDropdown` marks unread items read through `markAllNotificationsRead({ ids, activeTenantId, fetchFn? })` (`src/utils/markAllNotificationsRead.ts`): it posts to `/api/bulkUpdate` in sequential chunks of `MAX_BULK_UPDATE_IDS` (100, from `@moix197/helpers/src/batchProcessing`, the route's per-request cap) and throws on the first failed chunk. The dropdown shows `uiStrings.notifications.markAllReadFailed` through `useNotificationActions()` on failure and refreshes either way, since earlier chunks stay read.

---

## i18n / Localization

`@moix197/notifications` depends on `@moix197/i18n`. The `NotificationDropdown` component uses the `useLocale()` hook to render chrome strings ("Notifications", "Mark all read", etc.) in the active locale, and uses `Intl.RelativeTimeFormat(locale, { numeric: "auto" })` for relative timestamps — no static per-unit string keys.

```tsx
import { uiStrings, useLocale } from "@moix197/i18n";

const { locale } = useLocale();
// Static chrome:
uiStrings.notifications.notifications[locale]   // "Notifications" / "Notificaciones"
uiStrings.notifications.markAllRead[locale]     // "Mark all read" / "Marcar todo como leído"

// Relative timestamps via Intl (not uiStrings):
new Intl.RelativeTimeFormat(locale, { numeric: "auto" }).format(-5, "minute")
// en → "5 minutes ago", es → "hace 5 minutos"
```

- `useLocale()` must only be called inside Client Components.
- The locale context is provided by `LocaleProvider` from `@moix197/i18n`, mounted in `apps/base-app/src/components/dashboard/DashboardShell.tsx`.
