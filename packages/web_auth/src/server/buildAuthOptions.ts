import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";

export function buildAuthOptions({
    basicModels,
    findOrCreateDocument,
    env,
}: {
    basicModels: any;
    findOrCreateDocument: any;
    env: { GOOGLE_CLIENT_ID: string; GOOGLE_CLIENT_SECRET: string };
}): NextAuthOptions {
    return {
        providers: [
            GoogleProvider({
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
                console.log("---------------------------------");
                console.log("url", url);
                console.log("baseUrl", baseUrl);
                console.log("---------------------------------");

                if (url.startsWith("/")) return `${baseUrl}${url}`;

                // allow absolute urls from same origin (compare origins)
                try {
                    if (new URL(url).origin === new URL(baseUrl).origin)
                        return url;
                } catch (e) {
                    // invalid URL will fallthrough to return baseUrl
                }

                // everything else -> base
                return baseUrl;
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
                }

                //TODO refactor the user and update calls so that they
                //reuse/have better code, this is messy now but have to move on for now

                return token;
            },
            async session({ session, token }: { session: any; token: any }) {
                const sessionUser = await basicModels["users"].findOne({
                    account: session.user.account,
                });
                session.user.id = sessionUser?._id;
                session.user.role = sessionUser?.role;
                session.user.account = sessionUser?.account;
                return session;
            },
            async signIn(params: any) {
                const { profile } = params;
                const emailDomain = profile?.email?.split("@")[1];
                if (emailDomain !== "gmail.com") return false;

                const userDbData = await findOrCreateDocument(
                    basicModels["users"],
                    { account: profile?.email },
                    {
                        account: profile?.email,
                        name: profile?.name,
                        image: profile?.picture,
                    }
                );

                //return userDbData.role === "owner";
                return true;
            },
        },
    };
}
