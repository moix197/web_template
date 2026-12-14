/**
 * Mention Parser Utilities
 * Extracts user mentions from TipTap editor state (not HTML)
 * React-friendly: Works with editor state, not DOM
 */

import type { Editor, JSONContent } from "@tiptap/react";

export interface MentionData {
    subjectId: string;
    display: {
        name: string;
        /** Filled from the in-memory user list (attachMentionEmails), never from HTML. */
        email?: string;
    };
}

/** User shape needed to resolve a mention's email by id. */
export interface MentionEmailSource {
    _id?: string;
    display?: { email?: string };
}

/**
 * Extract mentions from TipTap editor state (React-friendly)
 * Works with editor's JSON structure instead of DOM parsing
 *
 * @param editor - TipTap editor instance
 * @returns Array of mention objects with subjectId and display info
 */
export function extractMentionsFromEditor(editor: Editor): MentionData[] {
    if (!editor) return [];

    const mentions: MentionData[] = [];
    const json = editor.getJSON();

    // Recursively traverse the document structure
    traverseNodes(json, (node) => {
        if (node.type === "mention" && node.attrs) {
            const { id, label } = node.attrs;

            // Validate required fields
            if (id && label) {
                // Avoid duplicates
                if (!mentions.find((m) => m.subjectId === id)) {
                    mentions.push({
                        subjectId: id,
                        display: { name: label },
                    });
                }
            }
        }
    });

    return mentions;
}

/**
 * Add each mention's email from the known users (by id). Mentions of users not
 * in the list are dropped: stored mentions require an email.
 */
export function attachMentionEmails(
    mentions: MentionData[],
    users: readonly MentionEmailSource[],
): MentionData[] {
    const emailById = new Map<string, string>();
    for (const user of users) {
        if (user._id && user.display?.email) emailById.set(user._id, user.display.email);
    }
    return mentions.flatMap((mention) => {
        const email = emailById.get(mention.subjectId);
        return email ? [{ ...mention, display: { ...mention.display, email } }] : [];
    });
}

/**
 * Recursively traverse TipTap document nodes
 * @param node - Current node to traverse
 * @param callback - Function to call for each node
 */
function traverseNodes(
    node: JSONContent | undefined,
    callback: (node: JSONContent) => void,
): void {
    if (!node) return;

    // Process current node
    callback(node);

    // Recursively process children
    if (node.content && Array.isArray(node.content)) {
        node.content.forEach((child) => traverseNodes(child, callback));
    }
}

/**
 * Extract unique user IDs from mentions
 * Useful for quick mention count or ID-only operations
 *
 * @param editor - TipTap editor instance
 * @returns Array of unique user IDs
 */
export function extractMentionIds(editor: Editor): string[] {
    const mentions = extractMentionsFromEditor(editor);
    return mentions.map((m) => m.subjectId);
}

/**
 * Validate mentions against a list of valid user IDs
 * Filters out any mentions of users who don't exist or aren't accessible
 *
 * @param mentions - Array of mention objects
 * @param validUserIds - Array of valid user IDs
 * @returns Filtered array containing only valid mentions
 */
export function validateMentions(
    mentions: MentionData[],
    validUserIds: string[]
): MentionData[] {
    return mentions.filter((m) => validUserIds.includes(m.subjectId));
}

// ========================================
// DEPRECATED: DOM-based HTML parsing
// Kept for backward compatibility only
// ========================================

/**
 * @deprecated Use extractMentionsFromEditor instead
 * Parse mentions from TipTap HTML output (legacy method)
 * WARNING: Uses DOM parsing which is an anti-pattern in React
 *
 * @param html - HTML string from TipTap editor
 * @returns Array of mention objects
 */
export function parseMentionsFromHTML(html: string): MentionData[] {
    console.warn(
        "parseMentionsFromHTML is deprecated. Use extractMentionsFromEditor for React-friendly extraction."
    );

    if (!html) return [];

    const mentions: MentionData[] = [];
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    // TipTap mentions are rendered as <span data-type="mention" data-id="userId" data-label="User Name">
    const mentionElements = doc.querySelectorAll('[data-type="mention"]');

    mentionElements.forEach((element) => {
        const userId = element.getAttribute("data-id");
        const userName = element.getAttribute("data-label");
        const userEmail = element.getAttribute("data-email") || "";

        if (userId && userName) {
            // Avoid duplicates
            if (!mentions.find((m) => m.subjectId === userId)) {
                mentions.push({
                    subjectId: userId,
                    display: {
                        name: userName,
                        email: userEmail,
                    },
                });
            }
        }
    });

    return mentions;
}

/**
 * @deprecated Legacy helper
 * Convert plain text with @mentions to searchable format
 *
 * @param html - HTML string from TipTap editor
 * @returns Plain text with @username mentions
 */
export function htmlToPlainText(html: string): string {
    if (!html) return "";

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");

    // Replace mention elements with @username format
    const mentionElements = doc.querySelectorAll('[data-type="mention"]');
    mentionElements.forEach((element) => {
        const userName = element.getAttribute("data-label");
        if (userName) {
            const textNode = doc.createTextNode(`@${userName}`);
            element.replaceWith(textNode);
        }
    });

    return doc.body.textContent || "";
}
