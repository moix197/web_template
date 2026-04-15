import { defineWorkspace } from "vitest/config";

export default defineWorkspace([
    "packages/helpers",
    "packages/validation",
    "packages/payments",
    "packages/test-utils",
    "packages/db",
]);
