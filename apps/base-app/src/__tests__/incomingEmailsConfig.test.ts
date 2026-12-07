/** incomingEmails related sections use the keys ArrayList reads. */
import { describe, it, expect } from "vitest";
import incomingEmails from "@/data/config/incomingEmails";

describe("incomingEmails related aiEmailDrafts section", () => {
    it("uses sectionTitleSingular (the key ArrayList reads), not the sectionTItleSingular typo", () => {
        const section = incomingEmails.forms.update.related.find((entry) => entry.name === "aiEmailDrafts");
        expect(section).toEqual(
            expect.objectContaining({ sectionTitleSingular: { en: "AI Draft", es: "Borrador de IA" } }),
        );
        expect(section).not.toHaveProperty("sectionTItleSingular");
    });
});
