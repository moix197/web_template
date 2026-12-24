import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SolidButton } from "../components/buttons/GeneralButtons";

vi.mock("@moix197/next-ui", () => ({ Link: () => null }));
vi.mock("@moix197/base-ui", () => ({ LoadingCont: () => null }));
vi.mock("@moix197/helpers", () => ({ useNavigationPrefetch: () => () => {}, isTouchDevice: () => false }));

function classesOf(className?: string): string[] {
    render(<SolidButton className={className}>Save</SolidButton>);
    return screen.getByRole("button").className.split(/\s+/);
}

describe("SolidButton text colours", () => {
    it("uses the text made for the brand colour, also under the mouse", () => {
        const classes = classesOf();
        expect(classes).toEqual(
            expect.arrayContaining(["bg-button", "text-button-text", "hover:bg-button-hover", "hover:text-button-hover-text"]),
        );
        expect(classes).not.toContain("hover:text-secondary");
    });

    it.each([
        ["!bg-red-600 hover:!bg-red-700", "text-white", "hover:text-white"],
        ["!bg-red-600", "text-white", "hover:text-white"],
        ["bg-blue-700 hover:bg-blue-800", "text-white", "hover:text-white"],
        ["bg-gray-500", "text-white", "hover:text-button-hover-text"],
        ["bg-primary", "text-secondary", "hover:text-button-hover-text"],
        ["bg-primary bg-gray-700", "text-white", "hover:text-button-hover-text"],
        ["!bg-gray-200 hover:!bg-gray-300", "text-secondary", "hover:text-secondary"],
        ["!bg-third-dark hover:!bg-third-darker", "text-button-text", "hover:text-secondary"],
        ["!bg-secondary", "text-primary", "hover:text-primary"],
        ["!bg-transparent hover:!bg-red-600", "text-white", "hover:text-white"],
    ])("%s gets %s and %s", (className, text, hoverText) => {
        expect(classesOf(className)).toEqual(expect.arrayContaining([text, hoverText]));
    });

    it("leaves a see-through button as it was: what is behind it is not known", () => {
        expect(classesOf("bg-transparent hover:bg-transparent")).toEqual(
            expect.arrayContaining(["text-white", "hover:text-secondary", "dark:hover:text-primary"]),
        );
    });

    it("lets the caller's own text colour win", () => {
        const classes = classesOf("bg-gray-500 text-red-600 hover:text-red-600");
        expect(classes).toEqual(expect.arrayContaining(["text-red-600", "hover:text-red-600"]));
        expect(classes).not.toContain("text-white");
    });
});
