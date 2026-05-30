"use client";

/**
 * OtpInput — Presentation-only component for entering a 6-digit OTP code.
 *
 * Renders six individual digit inputs with:
 * - Auto-advance focus on digit entry
 * - Backspace moves focus to the previous input
 * - Paste handler that splits clipboard text into individual digits
 *
 * No business logic. Accepts `value`, `onChange`, `disabled`, and `error` props.
 */
import { useRef, useCallback, type KeyboardEvent, type ClipboardEvent } from "react";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";

const CODE_LENGTH = 6;

type OtpInputProps = {
    value: string;
    onChange: (value: string) => void;
    disabled?: boolean;
    error?: boolean;
};

export function OtpInput({ value, onChange, disabled = false, error = false }: OtpInputProps) {
    const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
    const { locale } = useLocale();

    // Split the current value into individual characters, padded to CODE_LENGTH
    const digits = value.split("").concat(Array(CODE_LENGTH).fill("")).slice(0, CODE_LENGTH);

    const focusInput = useCallback((index: number) => {
        if (index >= 0 && index < CODE_LENGTH) {
            inputRefs.current[index]?.focus();
        }
    }, []);

    const handleChange = useCallback(
        (index: number, newDigit: string) => {
            // Only accept single digits
            const digit = newDigit.replace(/[^0-9]/g, "").slice(0, 1);
            if (!digit) return;

            const newValue = value.split("").concat(Array(CODE_LENGTH).fill("")).slice(0, CODE_LENGTH);
            newValue[index] = digit;
            const result = newValue.join("").slice(0, CODE_LENGTH);
            onChange(result);

            // Auto-advance focus to the next input
            if (index < CODE_LENGTH - 1) {
                focusInput(index + 1);
            }
        },
        [value, onChange, focusInput],
    );

    const handleKeyDown = useCallback(
        (index: number, e: KeyboardEvent<HTMLInputElement>) => {
            if (e.key === "Backspace") {
                e.preventDefault();
                const newValue = value.split("").concat(Array(CODE_LENGTH).fill("")).slice(0, CODE_LENGTH);

                if (newValue[index]) {
                    // Clear the current digit
                    newValue[index] = "";
                    onChange(newValue.join("").replace(/\s+$/g, "").trimEnd());
                } else if (index > 0) {
                    // Move focus to previous input and clear it
                    newValue[index - 1] = "";
                    onChange(newValue.join("").replace(/\s+$/g, "").trimEnd());
                    focusInput(index - 1);
                }
            } else if (e.key === "ArrowLeft" && index > 0) {
                e.preventDefault();
                focusInput(index - 1);
            } else if (e.key === "ArrowRight" && index < CODE_LENGTH - 1) {
                e.preventDefault();
                focusInput(index + 1);
            }
        },
        [value, onChange, focusInput],
    );

    const handlePaste = useCallback(
        (e: ClipboardEvent<HTMLInputElement>) => {
            e.preventDefault();
            const pastedText = e.clipboardData.getData("text/plain").replace(/[^0-9]/g, "").slice(0, CODE_LENGTH);
            if (pastedText.length > 0) {
                onChange(pastedText);
                // Focus the input after the last pasted digit (or the last input)
                focusInput(Math.min(pastedText.length, CODE_LENGTH - 1));
            }
        },
        [onChange, focusInput],
    );

    const borderColor = error
        ? "border-red-500 focus:ring-red-500"
        : "border-gray-300 focus:ring-blue-500";

    return (
        <div className="flex gap-2 justify-center">
            {digits.map((digit, index) => (
                <input
                    key={index}
                    ref={(el) => {
                        inputRefs.current[index] = el;
                    }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit === " " ? "" : digit}
                    disabled={disabled}
                    className={`w-12 h-14 text-center text-xl font-bold border-2 rounded-lg
                        focus:outline-none focus:ring-2
                        disabled:opacity-50 disabled:cursor-not-allowed
                        ${borderColor}`}
                    onChange={(e) => handleChange(index, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(index, e)}
                    onPaste={handlePaste}
                    autoComplete="one-time-code"
                    aria-label={interpolate(uiStrings.auth.digitNOfM[locale], { n: index + 1, m: CODE_LENGTH })}
                />
            ))}
        </div>
    );
}
