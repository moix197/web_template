import type { ImportConfig } from "@moix197/data-importer";

export const weddingVideographyImportConfig: ImportConfig = {
  industry: "wedding_videography",
  steps: [
    {
      name: "contact",
      category: "contacts",
      action: "findOrCreate",
      dataPath: "contact",
      matchField: "email",
      storeAs: "contactId",
    },
    {
      name: "plan",
      category: "plans",
      action: "findOrCreate",
      dataPath: "plan",
      matchField: "code",
      storeAs: "planId",
      condition: { storedKey: "planId", exists: false },
    },
    {
      name: "addon",
      category: "addons",
      action: "findOrCreate",
      dataPath: "addon",
      matchField: "title",
      storeAs: "addonId",
      // Only run if addon data was provided (addonId not yet stored means we haven't processed it)
      condition: { storedKey: "addonId", exists: false },
    },
    {
      name: "project",
      category: "projects",
      action: "create",
      dataPath: "project",
      injectValues: [
        { field: "client", fromStored: "contactId" },
        { field: "industry", value: "wedding_videography" },
      ],
      storeAs: "projectId",
      // afterNew hook auto-creates Wedding — no separate step needed here
    },
    {
      name: "wedding",
      category: "weddings",
      action: "findAndUpdate",
      dataPath: "wedding",
      findFilter: { scopeId: "$$projectId" },
      storeAs: "weddingId",
    },
    {
      name: "applied_plan",
      category: "applied_plans",
      action: "create",
      dataPath: null,
      injectValues: [
        { field: "planId", fromStored: "planId" },
        { field: "scopeId", fromStored: "projectId" },
        { field: "scope", value: "projects" },
      ],
      condition: { storedKey: "planId", exists: true },
    },
    {
      name: "applied_addon",
      category: "applied_addons",
      action: "create",
      dataPath: null,
      injectValues: [
        { field: "addonId", fromStored: "addonId" },
        { field: "scopeId", fromStored: "projectId" },
        { field: "scope", value: "projects" },
      ],
      condition: { storedKey: "addonId", exists: true },
    },
    {
      name: "tasks",
      category: "tasks",
      action: "createMany",
      dataPath: "array:tasks",
      injectValues: [
        { field: "scopeId", fromStored: "projectId" },
        { field: "scope", value: "projects" },
      ],
    },
  ],
};
