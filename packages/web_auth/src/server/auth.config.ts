import type { NextAuthConfig } from "next-auth";
import { NextResponse } from "next/server";
import { REQUEST_PATH_HEADER } from "../requestPath";
import { resolveAuthRedirect } from "./redirect";
import { resolveSessionMaxAgeSeconds } from "./sessionPolicy";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";

const LOGIN_PATH = "/login";

/**
 * Auth config used by middleware (the Next proxy, Node.js runtime: the
 * session secret derivation needs `node:crypto`).
 *
 * Why no providers here? The `authorized` callback only checks `!!auth?.user` —
 * it doesn't need Google credentials or provider definitions. Including providers
 * would create a dependency on GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET env vars in
 * the proxy bundle, where they may not be inlined correctly by Next.js's static analysis
 * for code inside shared packages. Providers belong only in the full config
 * (buildAuthOptions) used by the route handler.
 *
 * Not an authorization boundary: the proxy does not query Mongo, so `authorized`
 * only proves the cookie decodes. A banned/deleted user still passes this
 * redirect gate until the cookie expires; the per-request DB check lives in
 * `requireUserWithRole` / `getVerifiedSessionUser` on every data route.
 */
export const authConfig: NextAuthConfig = {
    // Required on non-Vercel hosts in Auth.js v5 — the proxy middleware runs the
    // same host check as the route handler, so both configs need this.
    trustHost: true,
    // Same resolution as every other session site (AUTH_SECRET →
    // NEXTAUTH_SECRET → derived from APP_SECRET); undefined keeps Auth.js's
    // own missing-secret error.
    secret: getSessionSecret(),
    // Must match buildAuthOptions: middleware re-issues the session cookie.
    session: {
        strategy: "jwt",
        maxAge: resolveSessionMaxAgeSeconds(
            process.env.AUTH_SESSION_MAX_AGE_SECONDS,
        ),
    },
    providers: [], // providers live in buildAuthOptions (route handler only)
    pages: {
        signIn: LOGIN_PATH,
        signOut: "/",
    },
    callbacks: {
        authorized({ auth, request }) {
            const { pathname, search } = request.nextUrl;
            const path = `${pathname}${search}`;
            if (!auth?.user) {
                // Auth.js's own redirect carries a full address, which the
                // login page refuses: it returns to paths of this site only
                const login = new URL(LOGIN_PATH, request.nextUrl.origin);
                login.searchParams.set("callbackUrl", path);
                return NextResponse.redirect(login);
            }
            const headers = new Headers(request.headers);
            headers.set(REQUEST_PATH_HEADER, path);
            return NextResponse.next({ request: { headers } });
        },
        redirect({ url, baseUrl }) {
            return resolveAuthRedirect(url, baseUrl);
        },
    },
};
