import { describe, it, expect } from "vitest";
import {
    buildRowLink,
    interpolateLinkPattern,
    linkPrefixFromPattern,
} from "../components/widgets/widgetLinks";

const pattern = "/dashboard/{tenantSlug}/transactions/{_id}";

describe("widget link patterns", () => {
    it("keeps {_id} through the config-level pass", () => {
        expect(interpolateLinkPattern(pattern, { tenantSlug: "acme" })).toBe(
            "/dashboard/acme/transactions/{_id}",
        );
    });

    it("fills the row's fields per row", () => {
        expect(buildRowLink("/dashboard/acme/transactions/{_id}", { _id: "abc" })).toBe(
            "/dashboard/acme/transactions/abc",
        );
        expect(buildRowLink("/x/{seqId}", { seqId: 7 })).toBe("/x/7");
        expect(buildRowLink("/x/{_id}", {})).toBe("/x/");
    });

    it("derives the table's id-less prefix", () => {
        expect(linkPrefixFromPattern("/dashboard/acme/transactions/{_id}")).toBe(
            "/dashboard/acme/transactions/",
        );
        expect(linkPrefixFromPattern(undefined)).toBeUndefined();
    });
});
