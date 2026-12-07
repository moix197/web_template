/**
 * GET /api/auth/pwa-bridge/complete?loginSessionId=<uuid>
 *
 * Called by the system browser after Google OAuth succeeds. NextAuth has
 * already set the JWT session cookie on this request (it ran in the system
 * browser context). This endpoint:
 *
 *   1. Authenticates the request via `getVerifiedSessionUser()`: valid JWT
 *      session cookie AND the user still exists and is not banned.
 *   2. Reads the raw cookie value from the Cookie header and stores it in the
 *      `pwaLoginSessions` doc via `completeBridgeSession()`.
 *   3. Redirects the system browser to `/auth/pwa-bridge-done` (a minimal
 *      close-tab page).
 *
 * Security notes:
 * - The `loginSessionId` is server-generated (by `pwa-bridge/create`) and
 *   passed here via the `callbackUrl` that NextAuth redirected to after OAuth.
 *   It is NOT a user-supplied value from a form body.
 * - The endpoint requires a valid NextAuth session cookie — an unauthenticated
 *   request cannot complete a bridge session.
 * - This is a redirect-receiving endpoint so it uses `NextResponse.redirect()`
 *   rather than `customApiHandler`.
 */
import { NextResponse } from "next/server";
import { getVerifiedSessionUser } from "@moix197/auth";
import { checkIfItemExistsOnDb, connectToDatabase } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";
import { completeBridgeSession } from "@/lib/pwaBridgeSession";

/**
 * Determine the correct session cookie name by inspecting the Cookie header.
 * In production (HTTPS): `__Secure-authjs.session-token`
 * In dev (HTTP): `authjs.session-token`
 */
function getSessionCookieValue(req: Request): string | null {
    const cookieHeader = req.headers.get("cookie") ?? "";

    // Try secure cookie first (HTTPS / production)
    const secureName = "__Secure-authjs.session-token";
    const plainName = "authjs.session-token";

    for (const name of [secureName, plainName]) {
        // Parse cookie value — handle cookies with = in the value
        const prefix = `${name}=`;
        const cookies = cookieHeader.split(";").map((c) => c.trim());
        for (const cookie of cookies) {
            if (cookie.startsWith(prefix)) {
                return cookie.slice(prefix.length);
            }
        }
    }

    return null;
}

export async function GET(req: Request) {
    const { searchParams } = new URL(req.url);
    const loginSessionId = searchParams.get("loginSessionId");
    const baseUrl = new URL(req.url).origin;

    // If no loginSessionId, redirect to dashboard (normal flow)
    if (!loginSessionId) {
        return NextResponse.redirect(new URL("/dashboard", baseUrl));
    }

    // Validate loginSessionId format (must be a UUID)
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(loginSessionId)) {
        return NextResponse.redirect(
            new URL("/auth/pwa-bridge-done?error=invalid_session", baseUrl),
        );
    }

    try {
        await connectToDatabase();

        // Authenticate: valid session cookie AND an existing, non-banned user.
        const token = await getVerifiedSessionUser({
            req,
            models: basicModels,
            checkIfItemExistsOnDb,
        }).catch(() => null);
        if (!token) {
            console.error("[pwa-bridge/complete] No valid session found");
            return NextResponse.redirect(
                new URL("/auth/pwa-bridge-done?error=auth_failed", baseUrl),
            );
        }

        // Read the raw cookie value to store for the PWA
        const rawCookieValue = getSessionCookieValue(req);
        if (!rawCookieValue) {
            console.error("[pwa-bridge/complete] Session cookie value not found in Cookie header");
            return NextResponse.redirect(
                new URL("/auth/pwa-bridge-done?error=cookie_missing", baseUrl),
            );
        }

        // Store the session token in the bridge doc
        await completeBridgeSession(loginSessionId, rawCookieValue, basicModels);

        return NextResponse.redirect(new URL("/auth/pwa-bridge-done", baseUrl));
    } catch (error) {
        console.error("[pwa-bridge/complete] Error completing bridge session:", error);
        return NextResponse.redirect(
            new URL("/auth/pwa-bridge-done?error=unexpected", baseUrl),
        );
    }
}
