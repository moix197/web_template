import * as React from "react";
import {
    Avatar as ShadcnAvatar,
    AvatarImage,
    AvatarFallback,
} from "../ui/avatar";

interface AvatarProps {
    img?: string;
    alt?: string;
    name?: string; // For generating initials
    size?: "xs" | "sm" | "md" | "lg" | "xl"; // For future compatibility
    className?: string;
}

function getInitials(name?: string): string {
    if (!name) return "?";
    const words = name.trim().split(/\s+/);
    if (words.length === 1) {
        return words[0].charAt(0).toUpperCase();
    }
    return (
        words[0].charAt(0) + words[words.length - 1].charAt(0)
    ).toUpperCase();
}

export function Avatar({ img, alt, name, size, className }: AvatarProps) {
    return (
        <ShadcnAvatar
            className={`border border-third-dark text-primary dark:text-secondary ${className}`}
        >
            {img && <AvatarImage src={img} alt={alt || name} />}
            <AvatarFallback>{getInitials(name || alt)}</AvatarFallback>
        </ShadcnAvatar>
    );
}
