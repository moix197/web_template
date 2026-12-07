import type { NextAuthConfig, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { authorizeMagicLink, type MagicLinkTokenModel } from "./magicLinkToken";
import type {} from "../nextAuthAugmentation";
import { resolveAuthRedirect } from "./redirect";
import {
    refreshTokenRole,
    resolveRoleRefreshSeconds,
    resolveSessionMaxAgeSeconds,
} from "./sessionPolicy";
import { isBannedSystemRole } from "./sessionUser";

/** `users` fields the sign-in callbacks read (a Mongoose doc: `id` virtual). */
export type AuthUserRecord = {
    _id?: unknown;
    id?: string;
    role?: string | null;
    account?: string;
    name?: string | null;
    image?: string | null;
};

/** Values `signIn` writes for a new `users` record. */
export type NewAuthUserData = {
    account: string;
    accountType: "email" | "google";
    name?: unknown;
    image?: unknown;
};

/** `users` model slice (Mongoose queries are thenable). */
export type AuthUsersModel = {
    findOne(filter: Record<string, unknown>): PromiseLike<AuthUserRecord | null>;
};

/** Models auth's NextAuth callbacks use. */
export type AuthModels = {
    users: AuthUsersModel;
    verificationTokens: MagicLinkTokenModel;
};

/** `@moix197/db` `findOrCreateDocument`, as the sign-in callback calls it. */
export type FindOrCreateUser = (
    model: AuthUsersModel,
    query: { account: string },
    values: NewAuthUserData,
) => Promise<AuthUserRecord | null | undefined>;

export type BuildAuthOptionsParams = {
    basicModels: AuthModels;
    findOrCreateDocument: FindOrCreateUser;
    env: {
        GOOGLE_CLIENT_ID: string;
        GOOGLE_CLIENT_SECRET: string;
        SYSTEM_TENANT_NAME?: string;
        /** Raw `AUTH_SESSION_MAX_AGE_SECONDS`; default 7 days. */
        AUTH_SESSION_MAX_AGE_SECONDS?: string;
        /** Raw `AUTH_ROLE_REFRESH_SECONDS`; default 5 minutes. */
        AUTH_ROLE_REFRESH_SECONDS?: string;
    };
};

export function buildAuthOptions({
    basicModels,
    findOrCreateDocument,
    env,
}: BuildAuthOptionsParams): NextAuthConfig {
    const roleRefreshSeconds = resolveRoleRefreshSeconds(
        env.AUTH_ROLE_REFRESH_SECONDS,
    );
    return {
        // Required on non-Vercel hosts in Auth.js v5. Without this, any request
        // whose Host header doesn't match a hardcoded allowlist is rejected with
        // an UntrustedHost error, which the user sees as the generic
        // "Server error — There is a problem with the server configuration" page.
        trustHost: true,
        session: {
            strategy: "jwt",
            maxAge: resolveSessionMaxAgeSeconds(env.AUTH_SESSION_MAX_AGE_SECONDS),
        },
        providers: [
            Credentials({
                id: "email-login",
                name: "Email",
                credentials: {
                    email: { label: "Email", type: "email" },
                    token: { label: "Token", type: "text" },
                },
                async authorize(credentials) {
                    // Rejects non-string/malformed credentials, matches the
                    // stored SHA-256 hash and consumes the token (single use).
                    return authorizeMagicLink(
                        credentials,
                        basicModels["verificationTokens"],
                    );
                },
            }),
            Google({
                clientId: env.GOOGLE_CLIENT_ID,
                clientSecret: env.GOOGLE_CLIENT_SECRET,
                authorization: {
                    params: {
                        prompt: "consent",
                        access_type: "offline",
                        response_type: "code",
                    },
                },
            }),
        ],
        pages: {
            signIn: "/login",
            signOut: "/",
        },
        callbacks: {
            async redirect({ url, baseUrl }) {
                return resolveAuthRedirect(url, baseUrl);
            },
            async jwt({ token, user, trigger, session }) {
                // When user logs in
                if (user) {
                    const tokenUser = await basicModels["users"].findOne({
                        account: user.email,
                    });
                    token.id = tokenUser?.id;
                    token.role = tokenUser?.role;
                    token.account = tokenUser?.account;
                    token.email = user.email;
                    token.name = tokenUser?.name || user.name;
                    token.image = tokenUser?.image || user.image;
                    token.roleCheckedAt = Date.now();
                    return token;
                }

                // Bans/demotions reach the cookie within roleRefreshSeconds.
                return refreshTokenRole(
                    token,
                    basicModels["users"],
                    roleRefreshSeconds,
                );
            },
            // JWT strategy: the jwt-variant params (session.user always set by Auth.js).
            async session({ session, token }: { session: Session; token: JWT }) {
                const user = requireSessionUser(session);
                // Use token data directly (already populated in jwt callback)
                user.id = token.id;
                user.role = token.role;
                user.account = token.account;
                user.email = token.email || token.account;
                user.name = token.name;
                user.image = token.image;
                return session;
            },
            async signIn(params) {
                const { user, account, profile } = params;

                // Determine provider type and email
                const isEmailProvider =
                    account?.provider === "email-login" ||
                    account?.type === "credentials";
                const isGoogleProvider = account?.provider === "google";
                const email = user?.email || profile?.email;

                if (!email) return false;

                // For Google OAuth, check domain restriction
                if (isGoogleProvider) {
                    const emailDomain = email.split("@")[1];
                    if (emailDomain !== "gmail.com") return false;
                }

                // Create or find user in database
                const userData: NewAuthUserData = {
                    account: email,
                    accountType: isEmailProvider
                        ? "email"
                        : isGoogleProvider
                        ? "google"
                        : "email",
                };

                // Set user data based on provider
                if (isGoogleProvider) {
                    // Google OAuth - must have profile
                    if (!profile) {
                        console.error("Google provider missing profile data");
                        return false;
                    }
                    userData.name = profile.name;
                    userData.image = profile.picture;
                } else if (isEmailProvider) {
                    // Email/magic link - set defaults
                    userData.name = email.split("@")[0];
                    userData.image = "";
                } else {
                    // Unexpected provider - reject
                    console.error("Unexpected provider:", account?.provider);
                    return false;
                }

                const userDbData = await findOrCreateDocument(
                    basicModels["users"],
                    { account: email },
                    userData
                );

                // Check if user creation/lookup succeeded
                if (!userDbData || !userDbData._id) {
                    console.error(
                        "Failed to create or find user:",
                        email,
                        userDbData
                    );
                    return false; // Block login if user doesn't exist in DB
                }

                // A banned user gets no new session (existing ones are
                // rejected per request by the guard).
                return !isBannedSystemRole(userDbData.role);
            },
        },
    };
}

/**
 * `session.user`; when absent, throws the TypeError the direct
 * `session.user.id = ...` write did.
 */
function requireSessionUser(session: Session): NonNullable<Session["user"]> {
    if (!session.user) {
        throw new TypeError("Cannot set properties of undefined (setting 'id')");
    }
    return session.user;
}
