import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";
import { authorizeMagicLink } from "./magicLinkToken";
import { resolveAuthRedirect } from "./redirect";
import {
    refreshTokenRole,
    resolveRoleRefreshSeconds,
    resolveSessionMaxAgeSeconds,
} from "./sessionPolicy";
import { isBannedSystemRole } from "./sessionUser";
import { normalizeEmail } from "@moix197/helpers/src/normalizeEmail";

export interface AuthUserRecord {
    _id?: unknown;
    id?: string;
    role?: string;
    account?: unknown;
    name?: string;
    image?: string;
}

/**
 * How sign-in finds users by email (the app's shared resolver: normalised
 * exact match, then a single case-insensitive legacy match; throws when
 * several rows match).
 */
export interface UserAccountResolver {
    findByEmail(email: string): Promise<AuthUserRecord | null>;
    findOrCreateByEmail(
        email: string,
        defaults: { accountType: "email" | "google"; name: string; image: string },
    ): Promise<AuthUserRecord | null>;
}

function userIdString(user: AuthUserRecord | null): string | undefined {
    if (user?._id != null) return String(user._id);
    return user?.id;
}

export function buildAuthOptions({
    basicModels,
    userAccounts,
    env,
}: {
    basicModels: any;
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
}): NextAuthConfig {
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
                    const tokenUser = user.email
                        ? await userAccounts.findByEmail(user.email)
                        : null;
                    token.id = userIdString(tokenUser);
                    token.role = tokenUser?.role;
                    token.account = tokenUser?.account;
                    token.email = user.email ? normalizeEmail(user.email) : user.email;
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
            async session({ session, token }: { session: any; token: any }) {
                // Use token data directly (already populated in jwt callback)
                session.user.id = token.id;
                session.user.role = token.role;
                session.user.account = token.account;
                session.user.email = token.email || token.account;
                session.user.name = token.name;
                session.user.image = token.image;
                return session;
            },
            async signIn(params: any) {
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
                const userData: any = {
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
                    console.error("[auth] sign-in refused: user account lookup failed:", (error as Error)?.name);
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
