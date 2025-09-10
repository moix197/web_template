// roles/registry.ts
export type Permission = string; // e.g. "plans:read", "plans:update", "tenants.fields:industry:update"
type FieldActions = Partial<{
	read: string[] | ["*"];
	update: string[] | ["*"];
	create: string[] | ["*"]; // for array elements / dynamic fields
	delete: string[] | ["*"]; // for array elements / dynamic fields
}>;
export type FieldPermissions = {
	// category -> per-action whitelists of field names
	[category: string]: FieldActions;
};

export type RoleTemplate = {
	key: string; // stored in DB (userTenants.role)
	label: string; // what you show in UI for this industry
	inherits?: string[]; // optional role inheritance
	permissions: Permission[];
	fieldPermissions?: FieldPermissions;
};

export type IndustryRoles = Record<string, RoleTemplate>; // key -> template

export const industryRoleRegistry: Record<
	"weddings" | "gyms" | string,
	IndustryRoles
> = {
	system: {
		owner: {
			key: "owner",
			label: "owner",
			permissions: ["plans:read", "plans:update"],
			fieldPermissions: {
				plans: {
					read: [
						"name",
						"price",
						"code",
						"currency",
						"interval",
						"features",
						"isActive",
					],
					update: [
						"name",
						"code",
						"price",
						"currency",
						"interval",
						"features",
						"isActive",
					],
				},
			},
		},
	},
	weddings: {
		owner: {
			key: "owner",
			label: "Owner",
			permissions: ["plans:*", "books:*", "paymentMethods:*"],
		},
		admin: {
			key: "admin",
			label: "Admin",
			permissions: ["books:*", "plans:*"],
			fieldPermissions: {
				books: {
					read: ["name", "isActive"],
					update: ["name", "isActive"],
				},
			},
		},
		videographer: {
			key: "videographer",
			label: "Videographer",
			permissions: ["assets:read", "projects:update"],
		},
		editor: {
			key: "editor",
			label: "Editor",
			permissions: ["assets:read", "projects:update"],
		},
		viewer: {
			key: "viewer",
			label: "Viewer",
			permissions: ["tenants:read", "plans:read"],
		},
	},
	gyms: {
		owner: { key: "owner", label: "Owner", permissions: ["*"] },
		admin: {
			key: "admin",
			label: "Admin",
			permissions: ["members:*", "plans:*", "invites:*"],
		},
		trainer: {
			key: "trainer",
			label: "Trainer",
			permissions: ["members:read", "sessions:update"],
		},
		subscriber: {
			key: "subscriber",
			label: "Subscriber",
			permissions: ["plans:read"],
		},
		viewer: {
			key: "viewer",
			label: "Viewer",
			permissions: ["tenants:read", "plans:read"],
		},
	},
};
