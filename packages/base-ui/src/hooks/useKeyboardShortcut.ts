"use client";
import { useEffect } from "react";

/**
 * Hook to listen for keyboard shortcuts
 * @param key - The key to listen for (e.g., 'k', 'p', 'escape')
 * @param callback - Function to call when shortcut is pressed
 * @param options - Modifier keys (cmd, ctrl, shift, alt)
 */
export function useKeyboardShortcut(
    key: string,
    callback: () => void,
    options: {
        cmd?: boolean;
        ctrl?: boolean;
        shift?: boolean;
        alt?: boolean;
    } = { cmd: true, ctrl: true }
) {
    useEffect(() => {
        const handleKeyDown = (event: KeyboardEvent) => {
            const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
            const cmdKey = isMac ? event.metaKey : event.ctrlKey;

            // Check if the pressed key matches
            const keyMatches = event.key.toLowerCase() === key.toLowerCase();

            // Check modifier keys
            const cmdMatches = options.cmd
                ? cmdKey
                : !event.metaKey && !event.ctrlKey;
            const shiftMatches = options.shift
                ? event.shiftKey
                : !event.shiftKey;
            const altMatches = options.alt ? event.altKey : !event.altKey;

            if (keyMatches && cmdMatches && shiftMatches && altMatches) {
                event.preventDefault();
                callback();
            }
        };

        window.addEventListener("keydown", handleKeyDown);

        return () => {
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [key, callback, options]);
}
