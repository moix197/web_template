import Mention from "@tiptap/extension-mention";
import type { StarterKitOptions } from "@tiptap/starter-kit";

/**
 * StarterKit options for comments. Link and Underline are on by default in
 * Tiptap 3; they stay off to keep the Tiptap 2 editing behaviour (no autolink,
 * no Ctrl+U).
 */
export const STARTER_KIT_OPTIONS: Partial<StarterKitOptions> = {
    heading: false,
    codeBlock: false,
    horizontalRule: false,
    blockquote: false,
    link: false,
    underline: false,
};

/**
 * Mention node for comments: id + label only. Emails stay out of the HTML
 * (it is stored and rendered to readers); they are looked up by id instead
 * (attachMentionEmails on the client, userTenant lookups on the server).
 */
export const CustomMention = Mention;
