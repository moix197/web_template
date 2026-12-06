"use client";

import * as React from "react";
import { useState, useCallback, useRef, useEffect } from "react";

import { cn } from "../../lib/utils";

const COLLAPSED_HEIGHT = 40;
const EXPANDED_MIN_HEIGHT = 120;
const MAX_HEIGHT = 300;

interface TextareaProps extends React.ComponentProps<"textarea"> {
  collapsible?: boolean;
}

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    { className, collapsible = false, onFocus, onBlur, onInput, ...props },
    ref,
  ) => {
    const [isFocused, setIsFocused] = useState(false);
    const internalRef = useRef<HTMLTextAreaElement | null>(null);

    const setRefs = useCallback(
      (node: HTMLTextAreaElement | null) => {
        internalRef.current = node;
        if (typeof ref === "function") {
          ref(node);
        } else if (ref) {
          ref.current = node;
        }
      },
      [ref],
    );

    const hasContent = Boolean(
      props.value
        ? String(props.value).trim()
        : internalRef.current?.value?.trim(),
    );

    const isExpanded = collapsible ? isFocused || hasContent : true;

    const adjustHeight = useCallback(() => {
      const el = internalRef.current;
      if (!el || !collapsible) return;

      if (!isExpanded) {
        el.style.height = `${COLLAPSED_HEIGHT}px`;
        return;
      }

      el.style.height = "auto";
      const contentHeight = el.scrollHeight;
      el.style.height = `${Math.min(Math.max(contentHeight, EXPANDED_MIN_HEIGHT), MAX_HEIGHT)}px`;
    }, [collapsible, isExpanded]);

    useEffect(() => {
      if (collapsible) {
        adjustHeight();
      }
    }, [props.value, isExpanded, adjustHeight, collapsible]);

    const handleFocus = useCallback(
      (e: React.FocusEvent<HTMLTextAreaElement>) => {
        if (collapsible) setIsFocused(true);
        onFocus?.(e);
      },
      [collapsible, onFocus],
    );

    const handleBlur = useCallback(
      (e: React.FocusEvent<HTMLTextAreaElement>) => {
        if (collapsible) setIsFocused(false);
        onBlur?.(e);
      },
      [collapsible, onBlur],
    );

    const handleInput = useCallback(
      (e: React.InputEvent<HTMLTextAreaElement>) => {
        if (collapsible) adjustHeight();
        onInput?.(e);
      },
      [collapsible, adjustHeight, onInput],
    );

    if (!collapsible) {
      return (
        <textarea
          className={cn(
            "flex min-h-[80px] w-full rounded-md border border-third-darker bg-background px-3 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
            className,
          )}
          ref={ref}
          {...props}
        />
      );
    }

    return (
      <textarea
        className={cn(
          "flex w-full rounded-md border border-third-darker bg-background px-3 py-2 text-base ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          "transition-[height] duration-200 ease-out motion-reduce:transition-none",
          isExpanded ? "overflow-y-auto" : "overflow-hidden",
          className,
        )}
        style={{
          height: isExpanded ? undefined : `${COLLAPSED_HEIGHT}px`,
          maxHeight: `${MAX_HEIGHT}px`,
        }}
        ref={setRefs}
        onFocus={handleFocus}
        onBlur={handleBlur}
        onInput={handleInput}
        {...props}
      />
    );
  },
);
Textarea.displayName = "Textarea";

export { Textarea };
