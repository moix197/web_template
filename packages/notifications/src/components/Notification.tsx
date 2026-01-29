"use client";

import { useSonnerNotifications } from "../hooks/useSonnerNotifications";

function Notification() {
    // This hook bridges our custom notification state to Sonner
    useSonnerNotifications();

    // Sonner handles all rendering, so we don't need to return anything
    return null;
}

export { Notification };
