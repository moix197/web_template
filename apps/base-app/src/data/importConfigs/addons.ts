import type { ImportConfig } from "@moix197/data-importer";

export const addonsImportConfig: ImportConfig = {
    key: "addons",
    steps: [
        {
            name: "addon",
            category: "addons",
            action: "findOrCreate",
            dataPath: "$",
            matchField: "name",
            storeAs: "addonId",
            fieldMapping: [
                { from: "Addon Name", to: "name" },
                { from: "Description", to: "description" },
                { from: "Base Price", to: "basePrice" },
                { from: "Price", to: "basePrice" },
                { from: "Total Price", to: "totalPrice" },
            ],
            defaultValues: [
                { field: "status", value: "active" },
                { field: "currency", value: "usd" },
                { field: "applicableScopes", value: ["projects"] },
            ],
        },
    ],
};
