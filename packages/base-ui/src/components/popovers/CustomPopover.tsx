interface CustomPopoverProps {
    content?: string;
    show?: boolean;
    className?: string;
    position?: string | null;
}

function CustomPopover({
    content,
    show = false,
    className = "",
    position = "top",
}: CustomPopoverProps) {
    if (!content) return null;

    return (
        <span
            className={`absolute left-1/2 -translate-x-1/2  mb-2 px-3 py-2 bg-primary text-secondary text-xs border border-third tracking-wider rounded-lg shadow-lg w-[max-content] max-w-[120px] whitespace-normal text-center bottom-full pointer-events-none z-50 transition-opacity duration-200 h-[fit-content] ${
                show
                    ? "opacity-100 transition-opacity duration-200"
                    : " opacity-0 group-hover:opacity-100 group-hover:visible  "
            } ${
                position == "bottom" && "bottom-auto top-[calc(100%+8px)]"
            } ${className}`}
        >
            {content}
            {/* Arrow pointer */}

            <span
                className={`absolute top-[calc(100%-3px)] left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-primary border-r border-b border-third ${
                    position == "bottom" &&
                    "top-auto bottom-[calc(100%-3px)] rotate-[-135deg]"
                }`}
            ></span>
        </span>
    );
}

export { CustomPopover };
