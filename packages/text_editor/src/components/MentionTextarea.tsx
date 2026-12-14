"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Mention from "@tiptap/extension-mention";
import type {
    SuggestionKeyDownProps,
    SuggestionProps,
} from "@tiptap/suggestion";
import { useEffect, useState, useCallback, useRef } from "react";
import { extractMentionsFromEditor, MentionData } from "../utils/mentionParser";
import "./MentionTextarea.css";

export interface MentionUser {
    _id?: string;
    display?: {
        name?: string;
        email?: string;
    };
}

interface MentionTextareaProps {
    value: string;
    onChange: (text: string, mentions: MentionData[]) => void;
    placeholder?: string;
    usersForMentions: MentionUser[];
    activeTenantId?: string;
    className?: string;
    rows?: number;
    autoFocus?: boolean;
}

interface MentionSuggestionsProps {
    items: MentionUser[];
    selectedIndex: number;
    onSelect: (index: number) => void;
}

/**
 * React component for mention suggestions dropdown
 * Replaces the DOM-manipulating MentionList class
 */
function MentionSuggestions({
    items,
    selectedIndex,
    onSelect,
}: MentionSuggestionsProps) {
    if (items.length === 0) {
        return (
            <div className="mention-suggestions">
                <div className="mention-suggestion-item no-results">
                    No users found
                </div>
            </div>
        );
    }

    return (
        <div className="mention-suggestions">
            {items.map((item, index) => (
                <div
                    key={item._id || index}
                    className={`mention-suggestion-item ${
                        index === selectedIndex ? "selected" : ""
                    }`}
                    onMouseDown={(e) => {
                        // Prevent editor from losing focus when clicking suggestion
                        e.preventDefault();
                    }}
                    onClick={() => onSelect(index)}
                >
                    <div className="mention-suggestion-name">
                        {item?.display?.name || "Unknown User"}
                    </div>
                    {item?.display?.email && (
                        <div className="mention-suggestion-email">
                            {item.display.email}
                        </div>
                    )}
                </div>
            ))}
        </div>
    );
}

/**
 * Extend TipTap's Mention to include email attribute
 * This ensures email is stored in the mention node and can be extracted later
 */
const CustomMention = Mention.extend({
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

export function MentionTextarea({
    value,
    onChange,
    placeholder = "Write a comment...",
    usersForMentions = [],
    className = "",
    rows = 3,
    autoFocus = true,
}: MentionTextareaProps) {
    const [isFocused, setIsFocused] = useState(false);
    const [suggestionState, setSuggestionState] = useState<{
        items: MentionUser[];
        selectedIndex: number;
        isActive: boolean;
    }>({
        items: [],
        selectedIndex: 0,
        isActive: false,
    });

    // Store command in ref for synchronous access (no async state updates)
    const commandRef = useRef<SuggestionProps<MentionUser>["command"] | null>(null);

    // Handle item selection
    const handleSelectItem = useCallback(
        (index: number) => {
            const item = suggestionState.items[index];
            if (item && commandRef.current) {
                // Call command with proper attributes
                // TipTap's command should handle range deletion automatically
                commandRef.current({
                    id: item._id,
                    label: item?.display?.name,
                    email: item?.display?.email,
                });
            }
        },
        [suggestionState.items],
    );

    // Handle keyboard navigation
    const handleKeyDown = useCallback(
        (event: KeyboardEvent) => {
            if (!suggestionState.isActive) return false;

            if (event.key === "ArrowUp") {
                event.preventDefault();
                setSuggestionState((prev) => ({
                    ...prev,
                    selectedIndex:
                        (prev.selectedIndex + prev.items.length - 1) %
                        prev.items.length,
                }));
                return true;
            }

            if (event.key === "ArrowDown") {
                event.preventDefault();
                setSuggestionState((prev) => ({
                    ...prev,
                    selectedIndex: (prev.selectedIndex + 1) % prev.items.length,
                }));
                return true;
            }

            if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                handleSelectItem(suggestionState.selectedIndex);
                return true;
            }

            if (event.key === "Escape") {
                setSuggestionState((prev) => ({ ...prev, isActive: false }));
                return true;
            }

            return false;
        },
        [
            suggestionState.isActive,
            suggestionState.selectedIndex,
            handleSelectItem,
        ],
    );

    const editor = useEditor({
        immediatelyRender: false,
        extensions: [
            StarterKit.configure({
                // Disable features we don't need for comments
                heading: false,
                codeBlock: false,
                horizontalRule: false,
                blockquote: false,
            }),
            CustomMention.configure({
                HTMLAttributes: {
                    class: "mention",
                },
                deleteTriggerWithBackspace: true,
                suggestion: {
                    char: "@",
                    items: ({ query }) => {
                        return usersForMentions
                            .filter((user) => {
                                const name = user?.display?.name || "";
                                const email = user?.display?.email || "";
                                return (
                                    name
                                        .toLowerCase()
                                        .includes(query.toLowerCase()) ||
                                    email
                                        .toLowerCase()
                                        .includes(query.toLowerCase())
                                );
                            })
                            .slice(0, 10);
                    },
                    render: () => {
                        return {
                            onStart: (props: SuggestionProps<MentionUser>) => {
                                // Store command in ref (synchronous, no re-render)
                                commandRef.current = props.command;
                                // Update UI state
                                setSuggestionState({
                                    items: props.items,
                                    selectedIndex: 0,
                                    isActive: true,
                                });
                            },
                            onUpdate: (props: SuggestionProps<MentionUser>) => {
                                // Update command ref
                                commandRef.current = props.command;
                                // Update UI state
                                setSuggestionState((prev) => ({
                                    ...prev,
                                    items: props.items,
                                    selectedIndex: Math.min(
                                        prev.selectedIndex,
                                        props.items.length - 1,
                                    ),
                                }));
                            },
                            onKeyDown: (props: SuggestionKeyDownProps) => {
                                return handleKeyDown(props.event);
                            },
                            onExit: () => {
                                // Clear command ref
                                commandRef.current = null;
                                // Update UI state
                                setSuggestionState((prev) => ({
                                    ...prev,
                                    isActive: false,
                                }));
                            },
                        };
                    },
                },
            }),
        ],
        content: value,
        editorProps: {
            attributes: {
                class: `tiptap-editor bg-fourth ${className}`,
                style: `min-height: ${rows * 24}px`,
            },
        },
        onUpdate: ({ editor }) => {
            const html = editor.getHTML();
            const mentions = extractMentionsFromEditor(editor);
            onChange(html, mentions);
        },
        onFocus: () => setIsFocused(true),
        onBlur: () => setIsFocused(false),
    });

    // Update editor content when value prop changes (external updates)
    useEffect(() => {
        if (editor && value !== editor.getHTML()) {
            editor.commands.setContent(value, { emitUpdate: false });
        }
    }, [value, editor]);

    // Auto-focus editor when it becomes available (if autoFocus prop is true)
    useEffect(() => {
        if (editor && autoFocus) {
            editor.commands.focus();
        }
    }, [editor, autoFocus]);

    if (!editor) {
        return null;
    }

    return (
        <div
            className={`mention-textarea-wrapper ${isFocused ? "focused" : ""}`}
        >
            <EditorContent editor={editor} />
            {!value && !isFocused && (
                <div className="tiptap-placeholder">{placeholder}</div>
            )}
            {suggestionState.isActive && (
                <MentionSuggestions
                    items={suggestionState.items}
                    selectedIndex={suggestionState.selectedIndex}
                    onSelect={handleSelectItem}
                />
            )}
        </div>
    );
}
