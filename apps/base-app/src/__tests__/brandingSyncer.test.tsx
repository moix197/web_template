// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from "vitest";
import { render } from "@testing-library/react";
import React from "react";
import { BrandingSyncer } from "../components/BrandingSyncer";
import { DEFAULT_BRANDING } from "../industries/_core/branding";

const VAR = "--color-third-dark";
const read = () => document.documentElement.style.getPropertyValue(VAR);

describe("BrandingSyncer", () => {
    beforeEach(() => {
        document.title = "Original";
        document.documentElement.style.removeProperty(VAR);
    });

    it("sets title and colour, and restores both on unmount", () => {
        const { unmount } = render(<BrandingSyncer branding={{ appName: "Acme CRM", primaryColor: "#0a7" }} />);
        expect(document.title).toBe("Acme CRM");
        expect(read()).toBe("#0a7");
        unmount();
        expect(document.title).toBe("Original");
        expect(read()).toBe("");
    });

    it("default branding leaves document.title untouched and the variable untouched", () => {
        document.documentElement.style.setProperty(VAR, "#123456");
        render(<BrandingSyncer branding={DEFAULT_BRANDING} />);
        expect(document.title).toBe("Original");
        expect(read()).toBe("#123456");
    });

    it("updates without a reload when the workspace branding changes", () => {
        const { rerender } = render(<BrandingSyncer branding={{ appName: "A", primaryColor: "#111" }} />);
        rerender(<BrandingSyncer branding={{ appName: "B", primaryColor: "#222" }} />);
        expect(document.title).toBe("B");
        expect(read()).toBe("#222");
        rerender(<BrandingSyncer branding={DEFAULT_BRANDING} />);
        expect(document.title).toBe("Original");
        expect(read()).toBe("");
    });

    it("never writes an unsafe colour", () => {
        render(<BrandingSyncer branding={{ appName: "X", primaryColor: "red;}body{x" }} />);
        expect(read()).toBe("");
    });
});
