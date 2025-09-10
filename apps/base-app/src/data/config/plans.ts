import { FaArchive } from "@react-icons/all-files/fa/FaArchive";

const plans = {
	data: {
		name: "plans",
		singularName: "Plan",
		pluralName: "Plans",
		icon: FaArchive,
	},
	access: {
		system: {
			create: ["owner", "user"],
			read: ["owner", "user"],
			update: ["owner", "user"],
			delete: ["owner"],
		},
		tenant: {
			create: ["owner", "admin"],
			read: ["admin", "user"],
			update: ["owner", "admin"],
			delete: ["owner"],
		},
	},
	itemsTable: {
		values: ["name", "price", "isActive"],
		indexValueName: "",
	},
	/*beforeNew: [
		{
			type: "addValue",
			userValues: {
				ownerId: "activeTenantId",
			},
		},
	],*/
	forms: {
		defaultValues: {
			isActive: false,
			discount: 0,
			paymentMethods: [],
			features: [],
		},
		new: [
			{
				name: "name",
				label: "Plan name",
				placeholder: "Enter the plan	 name here",
				type: "text",
				validation: "name",
			},
			{
				name: "code",
				label: "Plan one word code",
				placeholder: "Enter the plan code here",
				type: "text",
				validation: "name",
			},
			{
				name: "price",
				label: "Plan price",
				placeholder: "Enter the plan price here",
				type: "number",
				validation: "price",
			},
			{
				name: "currency",
				label: "Currency",
				placeholder: "Select the pla currency",
				defaultValue: "usd",
				type: "select",
				validation: "text",
				options: [
					{ value: "usd", name: "USD" },
					{ value: "eur", name: "EUR" },
					{ value: "ars", name: "ARS" },
				],
			},
			{
				name: "interval",
				label: "Interval",
				placeholder: "Select the interval of your plan",
				type: "select",
				validation: "text",
				options: [
					{ value: "day", name: "Day" },
					{ value: "week", name: "Week" },
					{ value: "month", name: "Month" },
					{ value: "year", name: "Year" },
				],
			},

			/*{
				name: "discount",
				label: "Discount percentage",
				placeholder: "Enter your discount percentage here",
				type: "number",
				validation: "price",
			},*/
			/*{
				name: "features",
				label: "Package features",
				placeholder: "Enter a single feature here",
				type: "multiValue",
				defaultValue: "",
				validation: "text",
			},*/
		],
		read: {
			//TODO fix that this is required even if the vlaues is passed in the registry
			//this should be only a backup in case there's no registry data
			values: [
				{ name: "name" },
				{ name: "code" },
				{ name: "price" },
				{ name: "currency" },
				{ name: "interval" },
				{ name: "features" },
				{ name: "isActive" },
			],
		},
		update: {
			hasSepareteActivationToggle: true,
			//activationLists: ["paymentMethods"],
			arrayList: [
				{
					name: "features",
					sectionTitle: "Features",
					sectionTitleSingular: "Feature",
					hasSepareteActivationToggle: true,
					useDrawerToUpdate: true,
					itemsTable: {
						values: ["description", "status", "isActive", "quickMenu"],
						quickMenu: ["delete"],
					},
					/*newItem: {
						isActive: false,
						description: "My description",
						status: "Regular",
					},*/
					values: [
						{
							name: "description",
							label: "Description",
							placeholder: "Add a description here",
							type: "text",
							validation: "name",
						},
						{
							name: "status",
							label: "Select a status",
							defaultValue: "regular",
							type: "select",
							validation: "text",
							options: [
								{ value: "highlight", name: "Highlight" },
								{ value: "regular", name: "Regular" },
								{ value: "deEmphasize", name: "De emphasize" },
							],
						},
					],
				},
			],
			values: [
				{
					name: "name",
					label: "Plan name",
					placeholder: "Enter the plan	 name here",
					type: "text",
					validation: "name",
					access: {
						update: ["user", "owner"],
					},
				},
				{
					name: "code",
					label: "Plan one word code",
					placeholder: "Enter the plan code here",
					type: "text",
					validation: "name",
				},
				{
					name: "price",
					label: "Plan price",
					placeholder: "Enter the plan price here",
					type: "number",
					validation: "price",
				},
				{
					name: "currency",
					label: "Currency",
					placeholder: "Select the pla currency",
					type: "select",
					validation: "text",
					options: [
						{ value: "usd", name: "USD" },
						{ value: "eur", name: "EUR" },
						{ value: "ars", name: "ARS" },
					],
				},
				{
					name: "interval",
					label: "Interval",
					placeholder: "Select the interval of your plan",
					type: "select",
					validation: "text",
					options: [
						{ value: "day", name: "Day" },
						{ value: "week", name: "Week" },
						{ value: "month", name: "Month" },
						{ value: "year", name: "Year" },
						{ value: "unlimited", name: "unlimited" },
					],
				},
				/*{
					name: "paymentMethods",
					label: "Payment Method",
					Placeholder: "Select your payment method",
					type: "multiValue",
					validation: "paymentMethods",
					getOptions: "paymentMethods",
					options: "paymentMethods" [
						{ _id: 0, name: "" },
						{ _id: 1, name: "paypal" },
						{ _id: 22, name: "skrill" },
					]
				},*/

				/*{
					name: "features",
					label: "Package features",
					placeholder: "Enter a single feature here",
					type: "multiValue",
					validation: "paymentMethods",
				},*/
			],
		},
	},
};

export default plans;
