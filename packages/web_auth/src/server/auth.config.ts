import type { NextAuthConfig } from "next-auth";

/**
 * Edge-safe auth config used by middleware.
 *
 * Why no providers here? The `authorized` callback only checks `!!auth?.user` —
 * it doesn't need Google credentials or provider definitions. Including providers
 * would create a dependency on GOOGLE_CLIENT_ID/GOOGLE_CLIENT_SECRET env vars in
 * Edge Runtime, which may not be inlined correctly by Next.js's static analysis
 * for code inside shared packages. Providers belong only in the full config
 * (buildAuthOptions) used by the route handler.
 */
export const authConfig: NextAuthConfig = {
    // Required on non-Vercel hosts in Auth.js v5 — the edge middleware runs the
    // same host check as the route handler, so both configs need this.
    trustHost: true,
    providers: [], // providers live in buildAuthOptions (route handler only)
    pages: {
        signIn: "/login",
        signOut: "/",
    },
    callbacks: {
        authorized({ auth }) {
            return !!auth?.user;
        },
        redirect({ url, baseUrl }) {
            if (url.startsWith("/")) return `${baseUrl}${url}`;
            try {
                if (new URL(url).origin === new URL(baseUrl).origin) return url;
            } catch {
                // invalid URL -> fall through
            }
            return `${baseUrl}/dashboard`;
        },
    },
};
