import { FaArchive } from "react-icons/fa";

const plans = {
	data: {
		name: "plans",
		singularName: "Plan",
		pluralName: "Plans",
		icon: FaArchive,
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
