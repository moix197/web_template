import type { NextAuthConfig } from "next-auth";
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
import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";
import { readProperty } from "@moix197/helpers/src/propertyAccess";
import { getSessionSecret } from "@moix197/helpers/src/server/appSecrets";

export interface AuthUserRecord {
    _id?: unknown;
    id?: string;
    role?: string;
    account?: unknown;
    name?: string;
    image?: string;
}

/** Defaults `signIn` passes for a new user (name/image come from the provider profile). */
export interface NewAuthUserDefaults {
    accountType: "email" | "google";
    name?: string | null;
    image?: unknown;
}

/** `users` model slice the jwt role refresh reads (Mongoose queries are thenable). */
export type AuthUsersModel = {
    findOne(filter: Record<string, unknown>): PromiseLike<{ role?: string | null } | null>;
};

/** Models auth's NextAuth callbacks use. */
export type AuthModels = {
    users: AuthUsersModel;
    verificationTokens: MagicLinkTokenModel;
};

/** `session.user` fields the session callback writes (copied from the JWT). */
type SessionUserFields = {
    id?: unknown;
    role?: unknown;
    account?: unknown;
    email?: unknown;
    name?: unknown;
    image?: unknown;
};

/**
 * How sign-in finds users by email (the app's shared resolver: normalised
 * exact match, then a single case-insensitive legacy match; throws when
 * several rows match).
 */
export interface UserAccountResolver {
    /** `checkDuplicates: false` skips the case-insensitive duplicate check (already done by signIn). */
    findByEmail(email: string, options?: { checkDuplicates?: boolean }): Promise<AuthUserRecord | null>;
    findOrCreateByEmail(
        email: string,
        defaults: NewAuthUserDefaults,
    ): Promise<AuthUserRecord | null>;
}

export type BuildAuthOptionsParams = {
    basicModels: AuthModels;
    userAccounts: UserAccountResolver;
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

function userIdString(user: AuthUserRecord | null): string | undefined {
    if (user?._id != null) return String(user._id);
    return user?.id;
}

export function buildAuthOptions({
    basicModels,
    userAccounts,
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
        // AUTH_SECRET → NEXTAUTH_SECRET → derived from APP_SECRET (same order
        // as every session read site); undefined keeps Auth.js's missing-secret error.
        secret: getSessionSecret(),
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
            async jwt({ token, user, trigger }) {
                // When user logs in
                if (user) {
                    // Runs only at sign-in, right after `signIn` resolved this
                    // email and refused ambiguous accounts: no second check.
                    const tokenUser = user.email
                        ? await userAccounts.findByEmail(user.email, { checkDuplicates: false })
                        : null;
                    token.id = userIdString(tokenUser);
                    token.role = tokenUser?.role;
                    token.account = tokenUser?.account;
                    token.email = user.email ? normalizeEmail(user.email) : user.email;
                    token.name = tokenUser?.name || user.name;
                    token.image = tokenUser?.image || user.image;
                    token.roleCheckedAt = Date.now();
                    // Interactive sign-in time (never refreshed, unlike iat)
                    token.authTime = token.roleCheckedAt;
                    return token;
                }

                // Bans/demotions reach the cookie within roleRefreshSeconds.
                return refreshTokenRole(
                    token,
                    basicModels["users"],
                    roleRefreshSeconds,
                );
            },
            // Generic: returns the very session object Auth.js passed in (JWT
            // strategy: session.user is always set by Auth.js).
            async session<S extends { user?: SessionUserFields | null }>({
                session,
                token,
            }: {
                session: S;
                token: JWT;
            }): Promise<S> {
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
                const rawEmail = user?.email || profile?.email;

                if (!rawEmail || typeof rawEmail !== "string") return false;
                const email = normalizeEmail(rawEmail);

                // For Google OAuth, check domain restriction
                if (isGoogleProvider) {
                    const emailDomain = email.split("@")[1];
                    if (emailDomain !== "gmail.com") return false;
                }

                // Defaults for a new user (an existing one is matched by email)
                const userData: NewAuthUserDefaults = {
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

                let userDbData: AuthUserRecord | null;
                try {
                    userDbData = await userAccounts.findOrCreateByEmail(email, userData);
                } catch (error) {
                    // e.g. several legacy accounts match: refuse, never guess
                    console.error("[auth] sign-in refused: user account lookup failed:", readProperty(error, "name"));
                    return false;
                }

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
function requireSessionUser(session: { user?: SessionUserFields | null }): SessionUserFields {
    if (!session.user) {
        throw new TypeError(`Cannot set properties of ${session.user} (setting 'id')`);
    }
    return session.user;
}
