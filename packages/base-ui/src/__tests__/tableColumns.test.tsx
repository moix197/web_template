import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { columnDef, columnPath, columnsOrEmpty } from "../components/tables/columnDef";
import { TableHover } from "../components/tables/TableHover";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@moix197/next-ui", () => ({ Link: () => null }));
vi.mock("@moix197/base-ui", () => ({ LoadingCont: () => null }));
vi.mock("@moix197/i18n", () => ({
    useLocale: () => ({ locale: "en" }),
    uiStrings: {
        common: {
            noItemToShow: { en: "Nothing" },
            saving: { en: "Saving" },
            item: { en: "Item" },
        },
    },
}));

describe("columnDef", () => {
    it("normalises a bare path to a definition", () => {
        expect(columnDef("a.b")).toEqual({ key: "a.b", value: "a.b" });
        expect(columnPath(columnDef("a.b"))).toBe("a.b");
    });

    it("returns an object column as is", () => {
        const col = { key: "k", value: "a.b", label: "L" };
        expect(columnDef(col)).toBe(col);
    });

    it("columnsOrEmpty gives no columns for undefined", () => {
        expect(columnsOrEmpty(undefined)).toEqual([]);
    });
});

describe("TableHover", () => {
    const data = [{ _id: "1", name: "Ann", owner: { name: "Bob" } }];

    it("does not crash without columns", () => {
        expect(() =>
            render(<TableHover isRelated={false} data={data} valuesToUse={undefined} />),
        ).not.toThrow();
    });

    it("renders each object column once and a bare-path column's value", () => {
        render(
            <TableHover isRelated={false}
                data={data}
                valuesToUse={[{ key: "n", value: "name" }, "owner.name"]}
            />,
        );
        expect(screen.getAllByText("Ann")).toHaveLength(1);
        expect(screen.getAllByText("Bob")).toHaveLength(1);
    });

    it("with indexValueName and no columns renders the index cell", () => {
        render(
            <TableHover isRelated={false} data={data} valuesToUse={undefined} indexValueName="Row" />,
        );
        expect(screen.getByText("Row 1")).toBeTruthy();
    });
});
