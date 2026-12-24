"use client";

import * as React from "react";
import { format } from "date-fns";
import { CalendarIcon } from "lucide-react";
import { cn } from "../../lib/utils";
import { Button } from "../ui/button";
import { Calendar } from "../ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/popover";

interface DatePickerProps {
    /** Of the button, for a `<label htmlFor>`. */
    id?: string;
    /** Id of the label: read out before the chosen date. */
    labelledBy?: string;
    value: Date | null | undefined;
    onChange: (date: Date | null) => void;
    placeholder?: string;
    disabled?: boolean;
    minDate?: Date;
    maxDate?: Date;
    showClearButton?: boolean;
    showTodayButton?: boolean;
    className?: string;
}

export function DatePicker({
    id,
    labelledBy,
    value,
    onChange,
    placeholder = "Pick a date",
    disabled = false,
    minDate,
    maxDate,
    showClearButton = true,
    showTodayButton = true,
    className,
}: DatePickerProps) {
    const [isOpen, setIsOpen] = React.useState(false);

    const handleSelect = (date: Date | undefined) => {
        onChange(date || null);
        setIsOpen(false);
    };

    const handleClear = (e: React.MouseEvent) => {
        e.stopPropagation();
        onChange(null);
    };

    const handleToday = (e: React.MouseEvent) => {
        e.stopPropagation();
        onChange(new Date());
        setIsOpen(false);
    };

    return (
        <div className={cn("relative", className)}>
            <Popover open={isOpen} onOpenChange={setIsOpen}>
                <PopoverTrigger asChild>
                    <Button
                        id={id}
                        aria-labelledby={id && labelledBy ? `${labelledBy} ${id}` : undefined}
                        variant="outline"
                        disabled={disabled}
                        className={cn(
                            "w-full justify-start text-left font-normal border-1 border-third-darker bg-background hover:bg-background hover:cursor-pointer data-[state=open]:border-third text-secondary hover:text-secondary",
                            !value && "text-muted-foreground",
                        )}
                    >
                        <CalendarIcon className="mr-2 h-4 w-4" />
                        {value ? (
                            format(value, "PPP")
                        ) : (
                            <span>{placeholder}</span>
                        )}
                    </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                    <Calendar
                        startMonth={new Date(2022, 0)}
                        endMonth={new Date(2035, 11)}
                        mode="single"
                        selected={value || undefined}
                        onSelect={handleSelect}
                        captionLayout="dropdown"
                        fixedWeeks={true}
                        disabled={
                            disabled
                                ? true
                                : (date) => {
                                      if (minDate && date < minDate)
                                          return true;
                                      if (maxDate && date > maxDate)
                                          return true;
                                      return false;
                                  }
                        }
                    />
                    {(showClearButton || showTodayButton) && (
                        <div className="flex gap-2 p-3 border-t">
                            {showTodayButton && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleToday}
                                    disabled={disabled}
                                    className="flex-1"
                                >
                                    Today
                                </Button>
                            )}
                            {showClearButton && (
                                <Button
                                    variant="outline"
                                    size="sm"
                                    onClick={handleClear}
                                    disabled={disabled}
                                    className="flex-1"
                                >
                                    Clear
                                </Button>
                            )}
                        </div>
                    )}
                </PopoverContent>
            </Popover>
        </div>
    );
}
