import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import React from "react";
import { Calendar } from "../components/ui/calendar";

const JAN_2026 = new Date(2026, 0, 1);

function dayButton(name: string) {
    return screen.getByRole("button", { name: new RegExp(`\\b${name}(st|nd|rd|th)?,`) });
}

describe("Calendar", () => {
    it("renders the month grid with the caption", () => {
        render(<Calendar mode="single" defaultMonth={JAN_2026} />);
        expect(screen.getByText("January 2026")).toBeTruthy();
        expect(screen.getByRole("grid")).toBeTruthy();
    });

    it("next-month button moves the caption to February 2026", () => {
        render(<Calendar mode="single" defaultMonth={JAN_2026} />);
        fireEvent.click(screen.getByRole("button", { name: /next month/i }));
        expect(screen.getByText("February 2026")).toBeTruthy();
    });

    it("clicking 15 calls onSelect with 2026-01-15", () => {
        const onSelect = vi.fn();
        render(
            <Calendar mode="single" defaultMonth={JAN_2026} onSelect={onSelect} />,
        );
        fireEvent.click(dayButton("15"));
        expect(onSelect).toHaveBeenCalledTimes(1);
        const picked = onSelect.mock.calls[0]![0] as Date;
        expect([picked.getFullYear(), picked.getMonth(), picked.getDate()]).toEqual([2026, 0, 15]);
    });

    it("disabled day does not call onSelect", () => {
        const onSelect = vi.fn();
        render(
            <Calendar
                mode="single"
                defaultMonth={JAN_2026}
                onSelect={onSelect}
                disabled={new Date(2026, 0, 15)}
            />,
        );
        fireEvent.click(dayButton("15"));
        expect(onSelect).not.toHaveBeenCalled();
    });

    it("week numbers render as row headers", () => {
        const { container } = render(
            <Calendar mode="single" defaultMonth={JAN_2026} showWeekNumber />,
        );
        const cells = container.querySelectorAll("tbody th[scope='row']");
        expect(cells.length).toBeGreaterThan(0);
    });
});
