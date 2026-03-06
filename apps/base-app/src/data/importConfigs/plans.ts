import type { ImportConfig } from "@moix197/data-importer";

export const plansImportConfig: ImportConfig = {
  key: "plans",
  steps: [
    {
      name: "plan",
      category: "plans",
      action: "findOrCreate",
      dataPath: "$",
      matchField: "code",
      storeAs: "planId",
      fieldMapping: [
        { from: "name", to: "name" },
        { from: "code", to: "code" },
        { from: "price", to: "price" },
      ],
      defaultValues: [
        { field: "status", value: "active" },
        { field: "currency", value: "usd" },
        { field: "discount", value: 0 },
      ],
    },
  ],
};
