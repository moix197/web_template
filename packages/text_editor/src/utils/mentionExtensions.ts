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
 * Extend TipTap's Mention to include email attribute
 * This ensures email is stored in the mention node and can be extracted later
 */
export const CustomMention = Mention.extend({
    addAttributes() {
        return {
            ...this.parent?.(),
            email: {
                default: null,
                parseHTML: (element) => element.getAttribute("data-email"),
                renderHTML: (attributes) => {
                    if (!attributes.email) return {};
                    return {
                        "data-email": attributes.email,
                    };
                },
            },
        };
    },
});
