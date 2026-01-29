import * as React from "react";
import { Label as ShadcnLabel } from "../ui/label";

export function Label(props: React.ComponentPropsWithoutRef<typeof ShadcnLabel>) {
    return <ShadcnLabel {...props} />;
}
