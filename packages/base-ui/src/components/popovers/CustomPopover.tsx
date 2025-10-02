interface CustomPopoverProps {
    content?: string;
    show?: boolean;
    className?: string;
}

function CustomPopover({
    content,
    show = false,
    className = "",
}: CustomPopoverProps) {
    if (!content) return null;

    return (
        <span
            className={`absolute left-1/2 -translate-x-1/2 bottom-full mb-2 px-3 py-2 bg-gray-900 text-white text-xs border border-third tracking-wider rounded-lg shadow-lg max-w-[250px] whitespace-normal text-center pointer-events-none z-50 transition-opacity duration-200 ${
                show
                    ? "opacity-100 transition-opacity duration-200"
                    : " opacity-0 group-hover:opacity-100 group-hover:visible  "
            } ${className}`}
        >
            {content}
            {/* Arrow pointer */}
            <span className="absolute top-[calc(100%-3px)] left-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-gray-900 border-r border-b border-third"></span>
        </span>
    );
}

export { CustomPopover };
