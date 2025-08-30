import { config } from "../../config";
import { getToken } from "next-auth/jwt";

async function requireUserWithRole({
	req,
	allowedSystemRoles = [],
	allowedTenantRoles = [],
	category,
	models,
	data,
	secret,
	populate,
}: {
	req: Request;
	allowedSystemRoles: string[];
	allowedTenantRoles?: string[];
	category?: string;
	models?: any;
	data?: any;
	secret: string;
	populate?: any;
}) {
	const token: any = await getToken({ req, secret });

	if (!token || !token.role || !allowedSystemRoles.includes(token?.role)) {
		throw new Error(
			"You don't have the required permissions, please contact a system admin"
		);
	}

	let userFromDb = {};
	if (allowedTenantRoles?.length > 0) {
		if (typeof data?.tenantId !== "string") {
			throw new Error("We could not find the workspace related to this user");
		}
		userFromDb = await config.checkIfItemExistsOnDb({
			category,
			models,
			data: { ...data, userId: token?.id },
			populate,
		});
		if (!allowedTenantRoles?.includes(userFromDb?.role)) {
			throw new Error(
				"You don't have the required permissions in this workspace"
			);
		}
	}

	return { userToken: token, userTenant: userFromDb }; // or return token.email, token.id, etc.
}

export { requireUserWithRole };
