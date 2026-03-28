"use client";

import { useState, useRef, useCallback } from "react";
import { isTouchDevice } from "@moix197/helpers";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  TooltipProvider,
  TooltipArrow,
} from "../ui/tooltip";

interface HoverTooltipProps {
  children: React.ReactNode;
  text?: string;
  position?: "top" | "bottom" | string | null;
  className?: string;
}

function HoverTooltip({
  children,
  text,
  position = "top",
  className = "",
}: HoverTooltipProps) {
  const [showFromTouch, setShowFromTouch] = useState(false);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);

  const handleTouchStart = useCallback(() => {
    if (!text) return;
    longPressTimer.current = setTimeout(() => {
      setShowFromTouch(true);
    }, 1000);
  }, [text]);

  const handleTouchEnd = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
    if (showFromTouch) {
      setTimeout(() => setShowFromTouch(false), 2000);
    }
  }, [showFromTouch]);

  if (!text) return <>{children}</>;

  const side = position === "bottom" ? "bottom" : "top";
  const isTouch = isTouchDevice();

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip open={showFromTouch || undefined}>
        <TooltipTrigger
          asChild
          onTouchStart={isTouch ? handleTouchStart : undefined}
          onTouchEnd={isTouch ? handleTouchEnd : undefined}
        >
          {children}
        </TooltipTrigger>
        <TooltipContent
          side={side}
          className={`bg-primary text-secondary text-xs border border-third tracking-wider rounded-lg shadow-lg max-w-[120px] whitespace-normal text-center ${className}`}
        >
          <p>{text}</p>
          <TooltipArrow className="fill-primary stroke-third stroke-1" />
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export { HoverTooltip };
export type { HoverTooltipProps };
