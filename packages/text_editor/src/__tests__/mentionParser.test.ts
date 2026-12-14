import { describe, it, expect, vi } from "vitest";
import { Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { sanitizeRichTextHtml } from "@moix197/helpers/src/sanitizeHtml";
import { CustomMention, STARTER_KIT_OPTIONS } from "../utils/mentionExtensions";
import {
    attachMentionEmails,
    extractMentionsFromEditor,
    extractMentionIds,
    validateMentions,
    parseMentionsFromHTML,
    htmlToPlainText,
} from "../utils/mentionParser";

function makeEditor(content: string) {
    return new Editor({
        extensions: [
            StarterKit.configure(STARTER_KIT_OPTIONS),
            CustomMention.configure({ HTMLAttributes: { class: "mention" } }),
        ],
        content,
    });
}

const ana = `<span data-type="mention" data-id="u1" data-label="Ana" data-email="ana@x.com"></span>`;
const bob = `<span data-type="mention" data-id="u2" data-label="Bob" data-email="bob@x.com"></span>`;

describe("mentionParser round-trip", () => {
    it("single mention survives html -> editor -> extract -> html, without its email", () => {
        const editor = makeEditor(`<p>hi ${ana}</p>`);
        expect(extractMentionsFromEditor(editor)).toEqual([{ subjectId: "u1", display: { name: "Ana" } }]);
        const html = editor.getHTML();
        expect(html).toContain('data-id="u1"');
        expect(html).not.toContain("data-email");
        expect(html).not.toContain("ana@x.com");
        vi.spyOn(console, "warn").mockImplementation(() => {});
        expect(parseMentionsFromHTML(html)).toEqual([{ subjectId: "u1", display: { name: "Ana", email: "" } }]);
        editor.destroy();
    });

    it("a mention re-edited after sanitizing keeps its id, and its email comes from the user list", () => {
        const stored = sanitizeRichTextHtml(makeEditor(`<p>hi ${ana}</p>`).getHTML());
        const reEdited = makeEditor(stored);
        reEdited.commands.insertContent(" more");
        const users = [
            { _id: "u1", display: { email: "ana@x.com" } },
            { _id: "u2", display: { email: "bob@x.com" } },
        ];
        expect(attachMentionEmails(extractMentionsFromEditor(reEdited), users)).toEqual([
            { subjectId: "u1", display: { name: "Ana", email: "ana@x.com" } },
        ]);
        reEdited.destroy();
    });

    it("attachMentionEmails drops mentions of users not in the list", () => {
        const mentions = [{ subjectId: "u9", display: { name: "Gone" } }];
        expect(attachMentionEmails(mentions, [{ _id: "u1", display: { email: "a@x.com" } }])).toEqual([]);
        expect(attachMentionEmails(mentions, [{ _id: "u9", display: {} }])).toEqual([]);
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

    it("sanitizeRichTextHtml keeps the mention span, data-id and data-label", () => {
        const editor = makeEditor(`<p>hi ${ana}</p>`);
        const clean = sanitizeRichTextHtml(editor.getHTML());
        const doc = new DOMParser().parseFromString(clean, "text/html");
        const span = doc.querySelector('[data-type="mention"]');
        expect(span).not.toBeNull();
        expect(span?.getAttribute("data-id")).toBe("u1");
        expect(span?.getAttribute("data-label")).toBe("Ana");
        editor.destroy();
    });

    it("does not autolink URLs or enable underline (Link/Underline off)", () => {
        const editor = makeEditor("<p>see https://example.com now</p>");
        expect(editor.getHTML()).not.toContain("<a");
        expect(editor.extensionManager.extensions.map((e) => e.name)).not.toEqual(
            expect.arrayContaining(["link"]),
        );
        expect(editor.extensionManager.extensions.map((e) => e.name)).not.toContain("underline");
        editor.destroy();
    });

    // The Invariant's "hi @[Ana](u1)" notation does not exist in this package:
    // mentions are HTML spans (data-id/data-label) and render as "@Ana" text.
    // This is the same lossless check on the real formats.
    it("'hi @Ana' (id u1) is lossless: html -> editor -> html -> editor", () => {
        const first = makeEditor(`<p>hi ${ana}</p>`);
        expect(first.getText()).toBe("hi @Ana");
        const second = makeEditor(first.getHTML());
        expect(second.getText()).toBe("hi @Ana");
        expect(second.getHTML()).toBe(first.getHTML());
        expect(extractMentionIds(second)).toEqual(["u1"]);
        expect(htmlToPlainText(second.getHTML())).toBe("hi @Ana");
        first.destroy();
        second.destroy();
    });
});
