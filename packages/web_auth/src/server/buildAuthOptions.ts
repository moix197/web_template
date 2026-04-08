import type { NextAuthConfig } from "next-auth";
import Google from "next-auth/providers/google";
import Credentials from "next-auth/providers/credentials";

export function buildAuthOptions({
    basicModels,
    findOrCreateDocument,
    env,
}: {
    basicModels: any;
    findOrCreateDocument: any;
    env: {
        GOOGLE_CLIENT_ID: string;
        GOOGLE_CLIENT_SECRET: string;
        SYSTEM_TENANT_NAME?: string;
    };
}): NextAuthConfig {
    return {
        // Required on non-Vercel hosts in Auth.js v5. Without this, any request
        // whose Host header doesn't match a hardcoded allowlist is rejected with
        // an UntrustedHost error, which the user sees as the generic
        // "Server error — There is a problem with the server configuration" page.
        trustHost: true,
        session: { strategy: "jwt" },
        providers: [
            Credentials({
                id: "email-login",
                name: "Email",
                credentials: {
                    email: { label: "Email", type: "email" },
                    token: { label: "Token", type: "text" },
                },
                async authorize(credentials) {
                    // v5 types credentials values as `unknown` — narrow to strings
                    const email =
                        typeof credentials?.email === "string"
                            ? credentials.email
                            : null;
                    const token =
                        typeof credentials?.token === "string"
                            ? credentials.token
                            : null;

                    if (!email || !token) {
                        return null;
                    }

                    // Verify the token is valid
                    const tokenRecord = await basicModels[
                        "verificationTokens"
                    ].findOne({
                        identifier: email,
                        token: token,
                    });

                    if (!tokenRecord) return null;

                    // Check if token is expired (24 hours)
                    const now = new Date();
                    const tokenAge =
                        now.getTime() - tokenRecord.createdAt.getTime();
                    if (tokenAge > 24 * 60 * 60 * 1000) {
                        // Delete expired token
                        await basicModels["verificationTokens"].deleteOne({
                            _id: tokenRecord._id,
                        });
                        return null;
                    }

                    // Token is valid, delete it and return user
                    await basicModels["verificationTokens"].deleteOne({
                        _id: tokenRecord._id,
                    });

                    return {
                        id: email,
                        email: email,
                    };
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
                // relative urls -> allow
                if (url.startsWith("/")) return `${baseUrl}${url}`;

                // allow absolute urls from same origin (compare origins)
                try {
                    if (new URL(url).origin === new URL(baseUrl).origin)
                        return url;
                } catch (e) {
                    // invalid URL will fallthrough to return baseUrl
                }

                // everything else -> default to dashboard
                return `${baseUrl}/dashboard`;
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
                }

                //TODO refactor the user and update calls so that they
                //reuse/have better code, this is messy now but have to move on for now

                return token;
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
                const email = user?.email || profile?.email;

                if (!email) return false;

                // For Google OAuth, check domain restriction
                if (isGoogleProvider) {
                    const emailDomain = email.split("@")[1];
                    if (emailDomain !== "gmail.com") return false;
                }

                // Create or find user in database
                const userData: any = {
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

                return true;
            },
        },
    };
}
