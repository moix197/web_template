const invites = {
	data: {
		name: "invites",
		singularName: "Invite",
		pluralName: "Invites",
		hideFromNav: true,
	},
	endpoints: {
		new: "/api/generateWorkspaceInvite",
	},
	itemsTable: {
		values: ["email", "role", "status", "expiresAt"],
	},
	beforeNew: [
		{
			type: "addValue",
			modifiedValues: [
				{
					name: "expiresAt",
					rule: "futureDate",
					days: 14,
				},
			],
			userValues: {
				createdBy: "userTenant._id",
			},
			staticValues: {
				status: "pending",
			},
		},
	],
	forms: {
		new: [
			{
				name: "email",
				label: "Invitee Email",
				placeholder: "Enter your email here",
				type: "text",
				validation: "email",
			},
			{
				name: "role",
				label: "Role",
				type: "select",
				validation: "text",
				defaultValue: "user",
				options: [
					{ value: "visitor", name: "Visitor" },
					{ value: "user", name: "User" },
					{ value: "admin", name: "Admin" },
				],
			},
		],
		update: {},
	},
};

export default invites;
