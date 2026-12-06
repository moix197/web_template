import { describe, it, expect, vi, beforeEach } from "vitest";

const sdkOptions = vi.hoisted(() => [] as any[]);
vi.mock("mercadopago", () => ({
    default: class {
        constructor(opts: any) {
            sdkOptions.push(opts);
        }
    },
    Preference: class {},
}));

import { getMercadoPagoAccessToken } from "../helpers/mercadopagoCredentials";
import { validateMercadoPagoCredentials } from "../helpers";
import { MercadoPagoProvider } from "../providers/mercadopago";

describe("getMercadoPagoAccessToken", () => {
    it("reads the form key mp_access_token", () => {
        expect(getMercadoPagoAccessToken({ mp_access_token: "APP_USR-form" })).toBe("APP_USR-form");
    });

    it("falls back to the legacy access_token key", () => {
        expect(getMercadoPagoAccessToken({ access_token: "APP_USR-legacy" })).toBe("APP_USR-legacy");
    });

    it("prefers mp_access_token when both are present", () => {
        expect(getMercadoPagoAccessToken({ mp_access_token: "new", access_token: "old" })).toBe("new");
    });

    it("returns null for missing, empty or blank tokens", () => {
        expect(getMercadoPagoAccessToken(undefined)).toBeNull();
        expect(getMercadoPagoAccessToken({})).toBeNull();
        expect(getMercadoPagoAccessToken({ mp_access_token: "   " })).toBeNull();
    });
});

describe("validateMercadoPagoCredentials", () => {
    it("accepts form-saved credentials (previously rejected)", () => {
        expect(validateMercadoPagoCredentials({ mp_user_id: "1", mp_access_token: "APP_USR-form" })).toBe(true);
    });

    it("accepts legacy credentials", () => {
        expect(validateMercadoPagoCredentials({ access_token: "APP_USR-legacy" })).toBe(true);
    });

    it("rejects credentials without a token", () => {
        expect(validateMercadoPagoCredentials({ mp_user_id: "1" })).toBe(false);
    });
});

describe("MercadoPagoProvider", () => {
    beforeEach(() => {
        sdkOptions.length = 0;
    });

    it("passes the form-saved token to the SDK client", () => {
        new MercadoPagoProvider({ mp_access_token: "APP_USR-form" }, "tenant1");
        expect(sdkOptions).toEqual([expect.objectContaining({ accessToken: "APP_USR-form" })]);
    });

    it("passes the legacy token to the SDK client", () => {
        new MercadoPagoProvider({ access_token: "APP_USR-legacy" }, "tenant1");
        expect(sdkOptions).toEqual([expect.objectContaining({ accessToken: "APP_USR-legacy" })]);
    });
});
