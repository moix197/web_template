import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SolidButton } from "../components/buttons/GeneralButtons";
import { Combobox } from "../components/forms/Combobox";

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
        ["!bg-gray-200 hover:!bg-gray-300", "text-gray-900", "hover:text-gray-900"],
        ["bg-white", "text-gray-900", "hover:text-button-hover-text"],
        ["!bg-yellow-500 hover:!bg-green-600", "text-gray-900", "hover:text-gray-900"],
        ["!bg-third hover:!bg-third-dark", "text-third-text", "hover:text-third-dark-text"],
        ["!bg-third-dark hover:!bg-third-darker", "text-third-dark-text", "hover:text-secondary"],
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

    it("keeps the text of a searchable select readable on its own hover background", () => {
        render(<Combobox options={[]} />);
        const classes = screen.getByRole("combobox").className.split(/\s+/);
        expect(classes).toEqual(expect.arrayContaining(["hover:bg-fourth", "hover:text-secondary"]));
        expect(classes).not.toContain("hover:text-accent-text");
    });

    it("lets the caller's own text colour win", () => {
        const classes = classesOf("bg-gray-500 text-red-600 hover:text-red-600");
        expect(classes).toEqual(expect.arrayContaining(["text-red-600", "hover:text-red-600"]));
        expect(classes).not.toContain("text-white");
    });
});
