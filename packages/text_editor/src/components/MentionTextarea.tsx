"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { CustomMention, STARTER_KIT_OPTIONS } from "../utils/mentionExtensions";
import type {
    SuggestionKeyDownProps,
    SuggestionProps,
} from "@tiptap/suggestion";
import { useEffect, useLayoutEffect, useState, useCallback, useRef } from "react";
import { attachMentionEmails, extractMentionsFromEditor, MentionData } from "../utils/mentionParser";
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

interface SuggestionUiState {
    items: MentionUser[];
    selectedIndex: number;
    isActive: boolean;
}

const INITIAL_SUGGESTION_STATE: SuggestionUiState = {
    items: [],
    selectedIndex: 0,
    isActive: false,
};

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
    const [suggestionState, setSuggestionStateRaw] =
        useState<SuggestionUiState>(INITIAL_SUGGESTION_STATE);

    // Tiptap builds the suggestion render callbacks once (useEditor), so they must
    // read the latest state from a ref, never from a render-time closure.
    const suggestionStateRef = useRef<SuggestionUiState>(INITIAL_SUGGESTION_STATE);
    const usersRef = useRef(usersForMentions);
    useLayoutEffect(() => {
        usersRef.current = usersForMentions;
    }, [usersForMentions]);
    const commandRef = useRef<SuggestionProps<MentionUser>["command"] | null>(null);

    const setSuggestionState = useCallback(
        (update: (prev: SuggestionUiState) => SuggestionUiState) => {
            suggestionStateRef.current = update(suggestionStateRef.current);
            setSuggestionStateRaw(suggestionStateRef.current);
        },
        [],
    );

    const handleSelectItem = useCallback((index: number) => {
        const item = suggestionStateRef.current.items[index];
        if (item && commandRef.current) {
            commandRef.current({
                id: item._id,
                label: item?.display?.name,
            });
        }
    }, []);

    const handleKeyDown = useCallback(
        (event: KeyboardEvent) => {
            const { isActive, items, selectedIndex } = suggestionStateRef.current;
            if (!isActive) return false;

            if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                event.preventDefault();
                if (items.length === 0) return true;
                const step = event.key === "ArrowUp" ? items.length - 1 : 1;
                setSuggestionState((prev) => ({
                    ...prev,
                    selectedIndex: (prev.selectedIndex + step) % items.length,
                }));
                return true;
            }

            if (event.key === "Enter" || event.key === "Tab") {
                event.preventDefault();
                handleSelectItem(selectedIndex);
                return true;
            }

            if (event.key === "Escape") {
                setSuggestionState((prev) => ({ ...prev, isActive: false }));
                return true;
            }

            return false;
        },
        [handleSelectItem, setSuggestionState],
    );

    const editor = useEditor({
        immediatelyRender: false,
        extensions: [
            StarterKit.configure(STARTER_KIT_OPTIONS),
            CustomMention.configure({
                HTMLAttributes: {
                    class: "mention",
                },
                deleteTriggerWithBackspace: true,
                suggestion: {
                    char: "@",
                    items: ({ query }) => {
                        return usersRef.current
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
                                setSuggestionState(() => ({
                                    items: props.items,
                                    selectedIndex: 0,
                                    isActive: true,
                                }));
                            },
                            onUpdate: (props: SuggestionProps<MentionUser>) => {
                                // Update command ref
                                commandRef.current = props.command;
                                // Update UI state
                                setSuggestionState((prev) => ({
                                    ...prev,
                                    items: props.items,
                                    selectedIndex: Math.max(
                                        0,
                                        Math.min(
                                            prev.selectedIndex,
                                            props.items.length - 1,
                                        ),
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
            const mentions = attachMentionEmails(extractMentionsFromEditor(editor), usersRef.current);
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
