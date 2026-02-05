"use client";

import * as React from "react";
import { cn } from "../../lib/utils";

interface ScrollableContainerProps {
    children: React.ReactNode;
    className?: string;
    fadeClassName?: string;
}

function ScrollableContainer({
    children,
    className,
    fadeClassName = "from-primary",
}: ScrollableContainerProps) {
    const scrollRef = React.useRef<HTMLDivElement>(null);
    const [showLeft, setShowLeft] = React.useState(false);
    const [showRight, setShowRight] = React.useState(false);

    const checkScroll = React.useCallback(() => {
        const el = scrollRef.current;
        if (!el) return;
        setShowLeft(el.scrollLeft > 0);
        setShowRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    }, []);

    React.useEffect(() => {
        checkScroll();
        window.addEventListener("resize", checkScroll);
        return () => window.removeEventListener("resize", checkScroll);
    }, [checkScroll]);

    return (
        <div className={cn("relative overflow-hidden", className)}>
            {showLeft && (
                <div
                    className={cn(
                        "absolute left-0 top-0 bottom-0 w-8 z-10 pointer-events-none bg-gradient-to-r from-third to-transparent",
                        fadeClassName,
                    )}
                />
            )}
            <div
                ref={scrollRef}
                onScroll={checkScroll}
                className="overflow-x-auto [&::-webkit-scrollbar]:hidden [-ms-overflow-style:none] [scrollbar-width:none]"
            >
                {children}
            </div>
            {showRight && (
                <div
                    className={cn(
                        "absolute right-0 top-0 bottom-0 w-8 z-10 pointer-events-none bg-gradient-to-l to-transparent from-third",
                        fadeClassName,
                    )}
                />
            )}
        </div>
    );
}

export { ScrollableContainer };
export type { ScrollableContainerProps };
