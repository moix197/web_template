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

					if (tokenUser?.lastSelectedTenantId) {
						let userTenant = await basicModels["userTenants"].findOne({
							userId: tokenUser.id,
							tenantId: tokenUser.lastSelectedTenantId,
							status: "active",
						});
						if (userTenant) {
							token.tenantRole = userTenant.role;
							token.activeTenantId = userTenant.tenantId;
						} else {
							userTenant = await basicModels["userTenants"].findOne({
								userId: tokenUser.id,
								status: "active",
							});

							if (userTenant) {
								token.tenantRole = userTenant.role;
								token.activeTenantId = userTenant.tenantId;
							}
						}
						if (userTenant) {
							const tenant = await basicModels["tenants"].findOne({
								_id: userTenant?.tenantId,
								status: "active",
							});

							if (tenant) {
								token.activeTenantIndustry = tenant?.industry;
							}
						}
					}
				}

				//TODO refactor the user and update calls so that they
				//reuse/have better code, this is messy now but have to move on for now
				if (trigger === "update") {
					// Recompute from DB using the freshly updated user record
					const userId = token.id;
					if (userId) {
						const user = await basicModels["users"].findOne({ _id: userId });
						const lastId = user?.lastSelectedTenantId;

						if (lastId) {
							const userTenant = await basicModels["userTenants"].findOne({
								userId,
								tenantId: lastId,
								status: "active",
							});

							if (userTenant) {
								token.activeTenantId = userTenant.tenantId;
								token.tenantRole = userTenant.role;

								const tenant = await basicModels["tenants"].findOne({
									_id: userTenant.tenantId,
									status: "active",
								});
								token.activeTenantIndustry = tenant?.industry;
							}
						}
					}
				}
				return token;
			},
			async session({ session, token }: { session: any; token: any }) {
				const sessionUser = await basicModels["users"].findOne({
					email: session.user.email,
				});
				session.user.id = sessionUser?._id;
				session.user.role = sessionUser?.role;
				session.user.activeTenantIndustry = token.activeTenantIndustry;
				session.user.tenantRole = token.tenantRole;
				session.user.activeTenantId = token.activeTenantId;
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
