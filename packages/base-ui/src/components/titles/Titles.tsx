import { ReactNode } from "react";

interface Props {
    children: React.ReactNode;
    className?: string;
    /** The heading level, such as `h1` for the title of a page. Default: no heading. */
    as?: "h1" | "h2" | "h3" | "div";
}

function TitleXl({ children, className = "", as: Tag = "div" }: Props) {
    return (
        <Tag
            className={`text-secondary text-2xl font-bold uppercase ${className}`}
        >
            {children}
        </Tag>
    );
}

function TitleLg({ children, className = "", as: Tag = "div" }: Props) {
    return (
        <Tag
            className={`w-full text-lg uppercase text-secondary font-bold ${className}`}
        >
            {children}
        </Tag>
    );
}

const TitleSection = ({ children = "", className = "" }: Props) => {
    return (
        <h5 className={`text-4xl uppercase font-bold ${className}`}>
            {children}
        </h5>
    );
};

export { TitleXl, TitleLg, TitleSection };
