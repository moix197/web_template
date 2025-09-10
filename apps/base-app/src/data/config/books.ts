import { GiWhiteBook } from "@react-icons/all-files/gi/GiWhiteBook";

const books = {
	data: {
		name: "books",
		singularName: "book",
		pluralName: "books",
		menuPosition: 1,
		icon: GiWhiteBook,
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
			read: ["owner", "admin", "user"],
			update: ["owner", "admin"],
			delete: ["owner"],
		},
	},
	itemsTable: {
		values: ["name", "isActive"],
		indexValueName: "",
	},
	forms: {
		defaultValues: {
			isActive: false,
		},
		new: [
			{
				name: "name",
				label: "Book Name",
				placeholder: "Enter the book name here",
				type: "text",
				validation: "name",
			},
		],
		read: {
			values: [{ name: "name" }, { name: "pages" }, { name: "isActive" }],
		},
		update: {
			hasSepareteActivationToggle: true,
			related: [
				/*{
					name: "payments",
					relatedValue: "parent_id",
					passedValue: "_id",
				},*/
			],
			arrayList: [
				{
					name: "pages",
					sectionTitle: "Pages",
					sectionTitleSingular: "Page",
					useDrawerToUpdate: true,
					itemsTable: {
						values: ["title", "type", "quickMenu"],
						indexValueName: "page",
						quickMenu: ["delete"],
					},
					/*newItem: {
						title: "My Title",
						type: "page",
						content: "New Page content",
					},*/
					values: [
						{
							name: "title",
							label: "Page Title",
							placeholder: "Add a title here",
							type: "text",
							validation: "textAllowEmptyString",
						},
						{
							name: "type",
							label: "Page type",
							defaultValue: "page",
							type: "select",
							validation: "text",
							options: [
								{ value: "page", name: "Page" },
								{ value: "front", name: "Front Cover" },
								{ value: "frontInner", name: "Front Inner Cover" },
								{ value: "back", name: "Back Cover" },
							],
						},
						{
							name: "content",
							label: "Page Content",
							type: "texteditor",
							validation: "title",
							imageCategory: "books",
							useItemIdAsImageParent: true,
						},
					],
				},
			],
			values: [
				{
					name: "name",
					label: "Book Name",
					placeholder: "Enter the book name here",
					type: "text",
					validation: "name",
				},
				{
					name: "editors",
					label: "Editors",
					placeholder: "Enter the editor email here",
					type: "multiValue",
					validation: "textAllowEmptyString",
					multiValueValidation: "email",
				},
			],
		},
	},
};

export default books;
