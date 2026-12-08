import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

// The generic item write routes carry whole items (a book with all its page
// HTML) and get the raised body cap; everything else keeps the 1 MiB default.
// Read from source: importing the routes pulls the whole model registry.

const API_DIR = path.resolve(__dirname, "../app/api");

describe("item write routes body cap", () => {
    it.each(["create", "update", "bulkCreate", "bulkUpdate"])("%s allows ITEM_WRITE_JSON_MAX_BYTES", (route) => {
        const source = readFileSync(path.join(API_DIR, route, "route.ts"), "utf8");
        expect(source).toMatch(/bodyParse:\s*\{\s*maxBytes:\s*ITEM_WRITE_JSON_MAX_BYTES\s*\}/);
    });

    // Multipart is capped by bodyParse everywhere except on an opted-in route;
    // /api/upload is the only multipart consumer (it caps its own stream).
    it("only /api/upload opts out of the multipart cap", () => {
        const optIns = ["upload", "create", "update", "bulkCreate", "bulkUpdate"].filter((route) =>
            /multipart:\s*true/.test(readFileSync(path.join(API_DIR, route, "route.ts"), "utf8")),
        );
        expect(optIns).toEqual(["upload"]);
    });
});
