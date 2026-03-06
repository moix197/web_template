import type { ImportConfig } from "@moix197/data-importer";

export const contactsImportConfig: ImportConfig = {
  key: "contacts",
  steps: [
    {
      name: "contact",
      category: "contacts",
      action: "findOrCreate",
      dataPath: "$",
      matchField: "email",
      storeAs: "contactId",
      fieldMapping: [
        { from: "name", to: "displayName" },
        { from: "email", to: "email" },
      ],
      defaultValues: [
        { field: "kind", value: "person" },
        { field: "status", value: "active" },
        { field: "roles", value: ["customer"] },
      ],
    },
  ],
};
