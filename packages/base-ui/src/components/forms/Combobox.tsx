import * as React from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import {
    Command,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
} from "../ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

export interface ComboboxOption {
    value: string;
    label: string;
    [key: string]: unknown; // Allow additional properties
}

export interface ComboboxProps {
    /** Of the button, for a `<label htmlFor>`. */
    id?: string;
    value?: string;
    onValueChange?: (value: string) => void;
    options: ComboboxOption[];
    placeholder?: string;
    searchPlaceholder?: string;
    emptyMessage?: string;
    disabled?: boolean;
    className?: string;
    // Render props for customization
    renderTrigger?: (
        selectedLabel: string | null,
        isOpen: boolean,
    ) => React.ReactNode;
    renderOption?: (
        option: ComboboxOption,
        isSelected: boolean,
    ) => React.ReactNode;
    // Footer slot for "Create New" button
    footer?: React.ReactNode;
}

export function Combobox({
    id,
    value,
    onValueChange,
    options,
    placeholder = "Select option...",
    searchPlaceholder = "Search...",
    emptyMessage = "No option found.",
    disabled = false,
    className,
    renderTrigger,
    renderOption,
    footer,
}: ComboboxProps) {
    const [open, setOpen] = React.useState(false);

    const selectedOption = options.find((opt) => opt.value === value);

    const handleSelect = (optionValue: string) => {
        onValueChange?.(optionValue === value ? "" : optionValue);
        setOpen(false);
    };

    return (
        <Popover open={open} onOpenChange={setOpen}>
            <PopoverTrigger className="cursor-pointer" asChild>
                {renderTrigger ? (
                    renderTrigger(selectedOption?.label || null, open)
                ) : (
                    <Button
                        id={id}
                        variant="outline"
                        role="combobox"
                        aria-expanded={open}
                        className={cn(
                            "w-full justify-between border-1 border-third-darker hover:bg-fourth hover:text-secondary data-[state=open]:border-third",
                            className,
                        )}
                        disabled={disabled}
                    >
                        <span className="truncate text-left flex-1">
                            {selectedOption?.label || placeholder}
                        </span>
                        <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                    </Button>
                )}
            </PopoverTrigger>
            <PopoverContent
                className="w-full p-0 border-gray-hover"
                align="start"
            >
                <Command>
                    <CommandInput placeholder={searchPlaceholder} />
                    <CommandList>
                        <CommandEmpty>{emptyMessage}</CommandEmpty>
                        <CommandGroup>
                            {options.map((option) => {
                                const isSelected = option.value === value;
                                return (
                                    <CommandItem
                                        key={option.value}
                                        value={option.value}
                                        keywords={[option.label]}
                                        onSelect={() =>
                                            handleSelect(option.value)
                                        }
                                    >
                                        {renderOption ? (
                                            renderOption(option, isSelected)
                                        ) : (
                                            <>
                                                {option.label}
                                                <Check
                                                    className={cn(
                                                        "ml-auto h-4 w-4",
                                                        isSelected
                                                            ? "opacity-100"
                                                            : "opacity-0",
                                                    )}
                                                />
                                            </>
                                        )}
                                    </CommandItem>
                                );
                            })}
                        </CommandGroup>
                    </CommandList>
                    {footer}
                </Command>
            </PopoverContent>
        </Popover>
    );
}
