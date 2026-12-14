import { describe, it, expect, vi } from "vitest";
import { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Mention from "@tiptap/extension-mention";
import {
    extractMentionsFromEditor,
    extractMentionIds,
    validateMentions,
    parseMentionsFromHTML,
    htmlToPlainText,
} from "../utils/mentionParser";

// Mirrors the email attribute added by MentionTextarea's CustomMention.
const EmailMention = Mention.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            email: {
                default: null,
                parseHTML: (el: HTMLElement) => el.getAttribute("data-email"),
                renderHTML: (attrs: Record<string, unknown>) =>
                    attrs.email ? { "data-email": attrs.email as string } : {},
            },
        };
    },
});

function makeEditor(content: string) {
    return new Editor({
        extensions: [StarterKit, EmailMention.configure({ HTMLAttributes: { class: "mention" } })],
        content,
    });
}

const ana = `<span data-type="mention" data-id="u1" data-label="Ana" data-email="ana@x.com"></span>`;
const bob = `<span data-type="mention" data-id="u2" data-label="Bob" data-email="bob@x.com"></span>`;

describe("mentionParser round-trip", () => {
    it("single mention survives html -> editor -> extract -> html", () => {
        const editor = makeEditor(`<p>hi ${ana}</p>`);
        expect(extractMentionsFromEditor(editor)).toEqual([
            { subjectId: "u1", display: { name: "Ana", email: "ana@x.com" } },
        ]);
        const html = editor.getHTML();
        expect(html).toContain('data-id="u1"');
        expect(html).toContain('data-email="ana@x.com"');
        expect(parseMentionsFromHTML(html)).toEqual([
            { subjectId: "u1", display: { name: "Ana", email: "ana@x.com" } },
        ]);
        editor.destroy();
    });

    it("text without mentions is unchanged and yields none", () => {
        const editor = makeEditor("<p>no mentions</p>");
        expect(editor.getHTML()).toBe("<p>no mentions</p>");
        expect(extractMentionsFromEditor(editor)).toEqual([]);
        editor.destroy();
    });

    it("two mentions keep both ids in order; duplicates collapse", () => {
        const editor = makeEditor(`<p>${ana} and ${bob} and ${ana}</p>`);
        expect(extractMentionIds(editor)).toEqual(["u1", "u2"]);
        const reparsed = makeEditor(editor.getHTML());
        expect(extractMentionIds(reparsed)).toEqual(["u1", "u2"]);
        editor.destroy();
        reparsed.destroy();
    });

    it("validateMentions drops unknown ids", () => {
        const mentions = [
            { subjectId: "u1", display: { name: "Ana", email: "a" } },
            { subjectId: "u2", display: { name: "Bob", email: "b" } },
        ];
        expect(validateMentions(mentions, ["u2"]).map((m) => m.subjectId)).toEqual(["u2"]);
    });

    it("legacy html helpers", () => {
        vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(parseMentionsFromHTML("")).toEqual([]);
        expect(htmlToPlainText(`<p>hi ${ana}</p>`)).toBe("hi @Ana");
    });
});
