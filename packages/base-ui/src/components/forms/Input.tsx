import * as React from "react";
import { Input as ShadcnInput } from "../ui/input";

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
    theme?: any; // For Flowbite compatibility
}

export function Input({ theme, ...props }: InputProps) {
    return <ShadcnInput {...props} />;
}
