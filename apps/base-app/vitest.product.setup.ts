/**
 * Core's tests check core, so they run with the small example app of
 * `src/__tests__/exampleApp/` in place of what this app put in its product
 * folder: an app that adds, changes or removes an industry keeps them green.
 *
 * Use the example's names (`workshop`, `repairs`, `technician`) in a core test,
 * never the app's own. The app's tests go in `src/__tests__/product/`, and a
 * test that needs other settings mocks them itself.
 */
import { vi } from "vitest";

vi.mock("@moix197/product", async (importActual) => ({
    ...(await importActual<object>()),
    settings: (await import("./src/__tests__/exampleApp/settings")).settings,
}));
vi.mock("@moix197/product/server", async () => ({ serverSettings: (await import("./src/__tests__/exampleApp/server")).serverSettings }));
