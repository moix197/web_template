"use client";

import { useEffect } from "react";
import { useSession } from "next-auth/react";
import type { SessionUser } from "../types";

const LAST_USER_KEY = "auth_last_user_id";

/**
 * Tells other open tabs to read the session again when this page opened with
 * another user than the browser had before. next-auth does that itself only
 * when the browser fetches the session, which a page that came with one never
 * does; without it, another tab keeps showing the previous user's workspace.
 *
 * Renders nothing. Mount inside `SessionProvider`: this effect then runs before
 * the provider listens on the channel, so this tab does not hear itself.
 */
export function SignedInUserAnnouncer({ hasServerSession }: { hasServerSession: boolean }) {
    const { data, status } = useSession();
    // Unchecked: `user` is what the session callback writes (see `ClientSession`).
    const userId = (data?.user as SessionUser | undefined)?.id;

    useEffect(() => {
        if (status === "loading") return;
        try {
            if (!userId) {
                localStorage.removeItem(LAST_USER_KEY);
                return;
            }
            if (localStorage.getItem(LAST_USER_KEY) === userId) return;
            localStorage.setItem(LAST_USER_KEY, userId);
        } catch {
            // Storage is blocked: announce every time rather than never.
        }
        if (!hasServerSession || !userId || typeof BroadcastChannel === "undefined") return;
        const channel = new BroadcastChannel("next-auth");
        channel.postMessage({ event: "session", data: { trigger: "getSession" } });
        channel.close();
    }, [hasServerSession, status, userId]);

    return null;
}
