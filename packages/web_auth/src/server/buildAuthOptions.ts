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
			async jwt({ token, user, trigger, session }) {
				// When user logs in
				if (user) {
					const tokenUser = await basicModels["users"].findOne({
						email: user.email,
					});
					token.id = tokenUser?.id;
					token.role = tokenUser?.role;
				}

				//TODO refactor the user and update calls so that they
				//reuse/have better code, this is messy now but have to move on for now

				return token;
			},
			async session({ session, token }: { session: any; token: any }) {
				const sessionUser = await basicModels["users"].findOne({
					email: session.user.email,
				});
				session.user.id = sessionUser?._id;
				session.user.role = sessionUser?.role;
				return session;
			},
			async signIn({ profile }: { profile: any }) {
				const emailDomain = profile?.email?.split("@")[1];
				if (emailDomain !== "gmail.com") return false;

				const userDbData = await findOrCreateDocument(
					basicModels["users"],
					{ email: profile?.email },
					{
						email: profile?.email,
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
