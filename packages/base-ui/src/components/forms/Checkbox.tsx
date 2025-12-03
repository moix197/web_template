import * as React from "react";
import { Checkbox as ShadcnCheckbox } from "../ui/checkbox";

export interface CheckboxProps extends React.ComponentPropsWithoutRef<typeof ShadcnCheckbox> {
    theme?: any; // For Flowbite compatibility (ignored)
}

export function Checkbox({ theme, ...props }: CheckboxProps) {
    return <ShadcnCheckbox {...props} />;
}
