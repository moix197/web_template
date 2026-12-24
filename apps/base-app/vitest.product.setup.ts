/**
 * Core's tests check core, so they run as if the app had set nothing in its
 * product folder: an app that adds an industry or a job keeps them green.
 * `src/__tests__/productSettings.test.ts` checks what the app really set, and a
 * test that needs settings mocks them itself.
 */
import { vi } from "vitest";

vi.mock("@moix197/product", async (importActual) => ({ ...(await importActual<object>()), settings: {} }));
vi.mock("@moix197/product/server", () => ({ serverSettings: {} }));
