import { describe, it, expect } from "vitest";
import { convertStringDatesToDateObjects } from "../utils/validations";

// ─── Fixtures ────────────────────────────────────────────────────────
// Field definitions mirror config form `values` entries. A date-with-time
// field is marked with `type: "date"` (and `includeTime: true` in real
// configs, which is irrelevant to this conversion — only `type`/`validation`
// drive the date branch).

type FieldDef = {
    name: string;
    validation: string;
    type?: string;
    required?: boolean;
};

function makeDateFieldDefs(overrides: Partial<FieldDef> = {}): FieldDef[] {
    return [
        { name: "eventDate", validation: "date", type: "date", ...overrides },
    ];
}

// Values always carry tenantId — a payload without it could not exist in prod.
function makeValues(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        tenantId: "tenant-123",
        ...overrides,
    };
}

// ─── datetime branch: re-anchor to tenant timezone ───────────────────

describe("convertStringDatesToDateObjects — datetime + tenant tz", () => {
    it("re-anchors a browser-local ISO datetime to the tenant timezone (UTC-3)", () => {
        // InputDate (includeTime) emits a browser-local ISO string whose UTC
        // fields reflect the user's typed wall-clock (03:00). We re-interpret
        // those fields as wall-clock in the tenant tz (Buenos Aires, UTC-3),
        // so 03:00 local → 06:00Z.
        const values = makeValues({ eventDate: "2024-06-15T03:00:00.000Z" });

        const result = convertStringDatesToDateObjects(
            values,
            makeDateFieldDefs(),
            "America/Argentina/Buenos_Aires",
        );

        expect(result.eventDate).toBeInstanceOf(Date);
        expect((result.eventDate as Date).toISOString()).toBe(
            "2024-06-15T06:00:00.000Z",
        );
    });

    it("re-anchors using America/New_York (EDT, UTC-4)", () => {
        const values = makeValues({ eventDate: "2024-06-15T03:00:00.000Z" });

        const result = convertStringDatesToDateObjects(
            values,
            makeDateFieldDefs(),
            "America/New_York",
        );

        // 03:00 wall-clock in EDT (UTC-4) → 07:00Z
        expect((result.eventDate as Date).toISOString()).toBe(
            "2024-06-15T07:00:00.000Z",
        );
    });
});

// ─── date-only branch: UTC-noon, tenant-tz NOT applied ───────────────

describe("convertStringDatesToDateObjects — date-only string unchanged", () => {
    it("stores a YYYY-MM-DD string as UTC-noon regardless of tenant tz", () => {
        const values = makeValues({ eventDate: "2024-06-15" });

        const result = convertStringDatesToDateObjects(
            values,
            makeDateFieldDefs(),
            "America/Argentina/Buenos_Aires",
        );

        // date-only path ignores tenantTimezone entirely → 12:00:00Z
        expect((result.eventDate as Date).toISOString()).toBe(
            "2024-06-15T12:00:00.000Z",
        );
    });

    it("date-only result is identical whether or not a tenant tz is given", () => {
        const values = makeValues({ eventDate: "2024-06-15" });

        const withTz = convertStringDatesToDateObjects(
            values,
            makeDateFieldDefs(),
            "America/New_York",
        );
        const withoutTz = convertStringDatesToDateObjects(
            values,
            makeDateFieldDefs(),
        );

        expect((withTz.eventDate as Date).toISOString()).toBe(
            (withoutTz.eventDate as Date).toISOString(),
        );
    });
});

// ─── missing tenantTimezone → falls back to UTC ──────────────────────

describe("convertStringDatesToDateObjects — missing tenantTimezone falls back to UTC", () => {
    it("parses a datetime ISO as UTC when no tenant tz is supplied", () => {
        const values = makeValues({ eventDate: "2024-06-15T03:00:00.000Z" });

        const result = convertStringDatesToDateObjects(
            values,
            makeDateFieldDefs(),
        );

        // tenantTimezone omitted → "UTC" fallback → no offset shift
        expect((result.eventDate as Date).toISOString()).toBe(
            "2024-06-15T03:00:00.000Z",
        );
    });

    it("treats an explicit 'UTC' tenant tz as a passthrough", () => {
        const values = makeValues({ eventDate: "2024-06-15T03:00:00.000Z" });

        const result = convertStringDatesToDateObjects(
            values,
            makeDateFieldDefs(),
            "UTC",
        );

        expect((result.eventDate as Date).toISOString()).toBe(
            "2024-06-15T03:00:00.000Z",
        );
    });
});

// ─── non-date and empty values are untouched ─────────────────────────

describe("convertStringDatesToDateObjects — non-date fields untouched", () => {
    it("leaves non-date fields and empty date strings as-is", () => {
        const values = makeValues({ title: "Smith Wedding", eventDate: "" });

        const result = convertStringDatesToDateObjects(
            values,
            [
                { name: "title", validation: "text" },
                { name: "eventDate", validation: "date", type: "date" },
            ],
            "America/Argentina/Buenos_Aires",
        );

        expect(result.title).toBe("Smith Wedding");
        // empty string is not converted to a Date
        expect(result.eventDate).toBe("");
        // tenantId preserved
        expect(result.tenantId).toBe("tenant-123");
    });
});
