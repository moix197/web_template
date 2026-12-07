import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { ConfirmationModal } from "../components/modals/ConfirmationModal";
import { toConfirmationModalTexts } from "../components/buttons/GeneralButtons";

vi.mock("@moix197/next-ui", () => ({ Link: () => null }));
vi.mock("@moix197/base-ui", () => ({ LoadingCont: () => null }));

describe("SolidButton confirmation defaults", () => {
    it("maps null and missing texts to undefined", () => {
        const nulls = toConfirmationModalTexts({
            titleText: null,
            bodyText: null,
            confirmText: null,
            closeText: null,
            actionColor: null,
        });
        expect(Object.values(nulls).every((v) => v === undefined)).toBe(true);
        expect(toConfirmationModalTexts(undefined).titleText).toBeUndefined();
    });

    it("keeps provided texts", () => {
        expect(toConfirmationModalTexts({ titleText: "Delete?" }).titleText).toBe(
            "Delete?",
        );
    });

    it("lets the modal default texts render for null confirmation data", () => {
        render(
            <ConfirmationModal
                isOpen
                onConfirm={() => {}}
                {...toConfirmationModalTexts({ titleText: null, confirmText: null })}
            />,
        );
        expect(
            screen.getByText("Are you sure you want to delete this item?"),
        ).toBeTruthy();
        expect(screen.getByText("Yes, I'm sure")).toBeTruthy();
    });
});
