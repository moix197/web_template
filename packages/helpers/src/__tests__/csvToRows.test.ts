import { describe, it, expect } from "vitest";
import { csvToRows } from "../csvToRows";

const knownFields = new Set(["displayName", "email", "kind"]);

// ---------------------------------------------------------------------------
// Helper to simulate PapaParse meta
// ---------------------------------------------------------------------------
function makeMeta(fields: string[]): { fields: string[] } {
    return { fields };
}

describe("csvToRows", () => {
    describe("valid CSV maps to row objects", () => {
        it("returns rows keyed by header names from a well-formed CSV", () => {
            const data = [
                { displayName: "Alice", email: "alice@example.com", kind: "person" },
                { displayName: "Bob", email: "bob@example.com", kind: "org" },
            ];
            const meta = makeMeta(["displayName", "email", "kind"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.rows).toHaveLength(2);
            expect(result.rows[0]).toEqual({
                displayName: "Alice",
                email: "alice@example.com",
                kind: "person",
            });
            expect(result.rows[1]).toEqual({
                displayName: "Bob",
                email: "bob@example.com",
                kind: "org",
            });
        });

        it("returns no unrecognizedHeaders when all headers are known", () => {
            const data = [{ displayName: "Alice", email: "a@b.com", kind: "x" }];
            const meta = makeMeta(["displayName", "email", "kind"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.unrecognizedHeaders).toEqual([]);
        });
    });

    describe("unrecognized header flagged", () => {
        it("reports headers absent from the known field keys set", () => {
            const data = [
                { displayName: "Alice", email: "a@b.com", unknownCol: "oops" },
            ];
            const meta = makeMeta(["displayName", "email", "unknownCol"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.unrecognizedHeaders).toEqual(["unknownCol"]);
        });

        it("reports multiple unrecognized headers", () => {
            const data = [
                {
                    displayName: "Alice",
                    badCol1: "x",
                    badCol2: "y",
                    email: "a@b.com",
                },
            ];
            const meta = makeMeta(["displayName", "badCol1", "badCol2", "email"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.unrecognizedHeaders).toContain("badCol1");
            expect(result.unrecognizedHeaders).toContain("badCol2");
            expect(result.unrecognizedHeaders).toHaveLength(2);
        });

        it("still returns data rows alongside unrecognized header report", () => {
            const data = [{ displayName: "Alice", email: "a@b.com", extra: "x" }];
            const meta = makeMeta(["displayName", "email", "extra"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.rows).toHaveLength(1);
            expect(result.unrecognizedHeaders).toEqual(["extra"]);
        });
    });

    describe("empty CSV returns empty array", () => {
        it("returns empty rows and no unrecognizedHeaders when data is empty and no meta fields", () => {
            const result = csvToRows([], {}, knownFields);

            expect(result.rows).toEqual([]);
            expect(result.unrecognizedHeaders).toEqual([]);
        });

        it("returns empty rows and reports unrecognized headers from meta.fields even when data is empty", () => {
            const result = csvToRows(
                [],
                makeMeta(["displayName", "unknownHeader"]),
                knownFields,
            );

            expect(result.rows).toEqual([]);
            expect(result.unrecognizedHeaders).toEqual(["unknownHeader"]);
        });
    });

    describe("rows with all-empty values skipped", () => {
        it("skips a row where every field is an empty string", () => {
            const data = [
                { displayName: "Alice", email: "a@b.com", kind: "x" },
                { displayName: "", email: "", kind: "" },
            ];
            const meta = makeMeta(["displayName", "email", "kind"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.rows).toHaveLength(1);
            expect(result.rows[0]!.displayName).toBe("Alice");
        });

        it("skips a row where every field is whitespace-only", () => {
            const data = [
                { displayName: "Bob", email: "b@c.com", kind: "y" },
                { displayName: "   ", email: "\t", kind: "  " },
            ];
            const meta = makeMeta(["displayName", "email", "kind"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.rows).toHaveLength(1);
            expect(result.rows[0]!.displayName).toBe("Bob");
        });

        it("does NOT skip a row where at least one field has a non-empty value", () => {
            const data = [{ displayName: "Carol", email: "", kind: "" }];
            const meta = makeMeta(["displayName", "email", "kind"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.rows).toHaveLength(1);
        });

        it("returns empty rows when all rows are empty", () => {
            const data = [
                { displayName: "", email: "", kind: "" },
                { displayName: "   ", email: "", kind: "" },
            ];
            const meta = makeMeta(["displayName", "email", "kind"]);

            const result = csvToRows(data, meta, knownFields);

            expect(result.rows).toEqual([]);
        });
    });
});
