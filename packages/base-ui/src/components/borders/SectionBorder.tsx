interface SectionBorderProps {
    children: React.ReactNode;
    className?: string;
}

function SectionBorder({ children, className = "" }: SectionBorderProps) {
    return (
        <div
            className={`p-4 my-2 bg-primary rounded-lg border border-gray-600 ${className} `}
        >
            <div>{children && children}</div>
        </div>
    );
}

export { SectionBorder };
