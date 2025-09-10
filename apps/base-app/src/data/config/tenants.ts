const tenants = {
	data: {
		name: "tenants",
		singularName: "workspace",
		pluralName: "workspaces",
		hideFromNav: true,
	},
	access: {
		system: {
			create: [],
			read: [],
			update: ["user"],
			delete: [],
		},
		tenant: {
			create: [],
			read: [],
			update: ["user"],
			delete: [],
		},
	},
	itemsTable: {
		values: ["name", "industry", "isActive"],
		indexValueName: "",
	},
	beforeNew: [
		{
			type: "addValue",
			modifiedValues: [
				{
					name: "slug",
					rule: "slug",
					valueToUse: "name",
				},
			],
		},
	],
	afterNew: [
		{
			type: "newItem",
			category: "userTenants",
			insertedItemValues: {
				tenantId: "id",
			},
			userValues: {
				userId: "id",
			},
			staticValues: {
				role: "owner",
				status: "active",
			},
		},
		{
			type: "newItem",
			category: "subscriptions",
			insertedItemValues: {
				parent_id: "_id",
			},
			userValues: {
				billingAccountUserId: "id",
			},
			staticValues: {
				status: "active",
				tenantId: "68a662c86ce9aca92a31a7f0",
				parentModel: "tenants",
				planId: "68a7b3f107704b0037cd489c", // Replace with actual FREE TIER plan ID
			},
		},
	],
	forms: {
		defaultValues: {
			isActive: false,
			isSystem: false,
		},
		new: [
			{
				name: "name",
				label: "Workspace name",
				placeholder: "Enter your workspace name here",
				type: "text",
				validation: "name",
			},
			{
				name: "industry",
				label: "Industry",
				type: "select",
				validation: "text",
				defaultValue: "weddings",
				options: [
					{ value: "weddings", name: "Weddings" },
					{ value: "gyms", name: "Gyms" },
				],
			},
		],
		update: {
			hasSepareteActivationToggle: true,
			related: [
				{
					name: "userTenants",
					relatedValue: "tenantId",
					passedValue: "_id",
					showAsArrayList: true,

					useDrawerToUpdate: true,
					itemsTable: {
						values: ["role", "status"],
					},
					//TODO ADD REST OF THE DATA HERE
				},
				{
					name: "invites",
					relatedValue: "tenantId",
					passedValue: "_id",
					showAsArrayList: true,
					itemsTable: {
						values: ["email", "role", "status"],
					},
				},
				{
					name: "subscriptions",
					relatedValue: "parent_id",
					showAsArrayList: true,
					passedValue: "_id",
				},
			],
			values: [
				/*{
					name: "plan",
					label: "Active Plan",
					type: "select",
					validation: "text",
					options: [
						{ value: "starter", name: "Starter" },
						{ value: "Premium", name: "Premium" },
					],
				},*/
			],
		},
	},
};

export default tenants;
