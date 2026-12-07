import * as React from "react";
import {
    Select as ShadcnSelect,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "../ui/select";

export interface SelectOption {
    value: string;
    label: string;
}

export interface SelectProps {
    value?: string;
    onValueChange?: (value: string) => void;
    onChange?: (e: { target: { value: string } }) => void; // Flowbite compat
    options: SelectOption[];
    placeholder?: string;
    disabled?: boolean;
    className?: string;
    theme?: unknown; // Flowbite compat (ignored)
}

export function Select({
    value,
    onValueChange,
    onChange,
    options,
    placeholder = "Select...",
    disabled,
    className,
    theme,
}: SelectProps) {
    const handleChange = (newValue: string) => {
        if (onValueChange) {
            onValueChange(newValue);
        }
        if (onChange) {
            // Provide Flowbite-compatible event object
            onChange({ target: { value: newValue } });
        }
    };

    return (
        <ShadcnSelect
            value={value}
            onValueChange={handleChange}
            disabled={disabled}
        >
            <SelectTrigger className={className}>
                <SelectValue placeholder={placeholder} />
            </SelectTrigger>
            <SelectContent>
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </ShadcnSelect>
    );
}
