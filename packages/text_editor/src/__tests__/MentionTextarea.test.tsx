import { describe, it, expect, vi } from "vitest";
import { useState } from "react";
import { render, screen, act, fireEvent, waitFor } from "@testing-library/react";
import { MentionTextarea } from "../components/MentionTextarea";

const users = [
    { _id: "u1", display: { name: "Ana", email: "ana@x.com" } },
    { _id: "u2", display: { name: "Bob", email: "bob@x.com" } },
];

function Harness({ onChange }: { onChange: (html: string, m: unknown) => void }) {
    const [value, setValue] = useState("");
    return (
        <MentionTextarea
            value={value}
            usersForMentions={users}
            onChange={(html, mentions) => {
                setValue(html);
                onChange(html, mentions);
            }}
        />
    );
}

describe("MentionTextarea (tiptap 3)", () => {
    it("opens the suggestion list on @ and inserts a mention on click", async () => {
        const onChange = vi.fn();
        const { container } = render(<Harness onChange={onChange} />);
        const dom = await waitFor(() => {
            const el = container.querySelector(".tiptap-editor");
            expect(el).not.toBeNull();
            return el as HTMLElement;
        });
        // ProseMirror view hangs off the DOM node.
        const view = (dom as unknown as { editor: { commands: { insertContent: (c: string) => boolean } } }).editor;
        act(() => {
            view.commands.insertContent("hi @An");
        });
        await waitFor(() => expect(screen.getByText("ana@x.com")).toBeTruthy());
        expect(screen.queryByText("bob@x.com")).toBeNull();

        fireEvent.click(screen.getByText("ana@x.com"));
        await waitFor(() => {
            const last = onChange.mock.calls.at(-1);
            expect(last?.[0]).toContain('data-type="mention"');
        });
        const [html, mentions] = onChange.mock.calls.at(-1)!;
        expect(html).toContain('data-id="u1"');
        expect(html).not.toContain("ana@x.com");
        expect(mentions).toEqual([
            { subjectId: "u1", display: { name: "Ana", email: "ana@x.com" } },
        ]);
        expect(screen.queryByText("ana@x.com")).toBeNull();
    });

    it("keyboard Enter selects the highlighted suggestion", async () => {
        const onChange = vi.fn();
        const { container } = render(<Harness onChange={onChange} />);
        const dom = await waitFor(() => {
            const el = container.querySelector(".tiptap-editor");
            expect(el).not.toBeNull();
            return el as HTMLElement;
        });
        // ProseMirror view hangs off the DOM node.
        const view = (dom as unknown as { editor: { commands: { insertContent: (c: string) => boolean } } }).editor;
        act(() => {
            view.commands.insertContent("hi @An");
        });
        await waitFor(() => expect(screen.getByText("ana@x.com")).toBeTruthy());
        expect(screen.queryByText("bob@x.com")).toBeNull();

        act(() => {
            fireEvent.keyDown(dom, { key: "Enter" });
        });
        await waitFor(() => {
            const last = onChange.mock.calls.at(-1);
            expect(last?.[0]).toContain('data-type="mention"');
        });
        const [html, mentions] = onChange.mock.calls.at(-1)!;
        expect(html).toContain('data-id="u1"');
        expect(mentions).toEqual([
            { subjectId: "u1", display: { name: "Ana", email: "ana@x.com" } },
        ]);
        expect(screen.queryByText("ana@x.com")).toBeNull();
    });

    it("suggests users from the current usersForMentions prop after it changes", async () => {
        const noop = vi.fn();
        const { container, rerender } = render(
            <MentionTextarea value="" usersForMentions={[]} onChange={noop} />,
        );
        const dom = await waitFor(() => {
            const el = container.querySelector(".tiptap-editor");
            expect(el).not.toBeNull();
            return el as HTMLElement;
        });
        rerender(<MentionTextarea value="" usersForMentions={users} onChange={noop} />);
        const view = (dom as unknown as { editor: { commands: { insertContent: (c: string) => boolean } } }).editor;
        act(() => {
            view.commands.insertContent("hi @An");
        });
        await waitFor(() => expect(screen.getByText("ana@x.com")).toBeTruthy());
    });

    it("re-editing a sanitized comment keeps its mention, with the email from usersForMentions", async () => {
        const onChange = vi.fn();
        const stored = '<p>hi <span class="mention" data-type="mention" data-id="u1" data-label="Ana">@Ana</span></p>';
        const { container } = render(
            <MentionTextarea value={stored} usersForMentions={users} onChange={onChange} />,
        );
        const dom = await waitFor(() => {
            const el = container.querySelector(".tiptap-editor");
            expect(el).not.toBeNull();
            return el as HTMLElement;
        });
        const view = (dom as unknown as { editor: { commands: { insertContent: (c: string) => boolean } } }).editor;
        act(() => {
            view.commands.insertContent(" again");
        });
        await waitFor(() => expect(onChange).toHaveBeenCalled());
        const [html, mentions] = onChange.mock.calls.at(-1)!;
        expect(html).not.toContain("data-email");
        expect(mentions).toEqual([{ subjectId: "u1", display: { name: "Ana", email: "ana@x.com" } }]);
    });

    it("calls the current onChange after the prop changes", async () => {
        const first = vi.fn();
        const second = vi.fn();
        const { container, rerender } = render(
            <MentionTextarea value="" usersForMentions={users} onChange={first} />,
        );
        const dom = await waitFor(() => {
            const el = container.querySelector(".tiptap-editor");
            expect(el).not.toBeNull();
            return el as HTMLElement;
        });
        rerender(<MentionTextarea value="" usersForMentions={users} onChange={second} />);
        const view = (dom as unknown as { editor: { commands: { insertContent: (c: string) => boolean } } }).editor;
        act(() => {
            view.commands.insertContent("hello");
        });
        await waitFor(() => expect(second).toHaveBeenCalled());
        expect(first).not.toHaveBeenCalled();
    });
});
