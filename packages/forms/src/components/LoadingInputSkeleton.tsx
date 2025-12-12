import { Skeleton } from "@moix197/base-ui";
import FormLabel from "./FormLabel";
import SingleInputParent from "./SingleInputParent";

interface LoadingInputSkeletonProps {
    label?: string | null;
    className?: string;
    height?: string; // Default: "h-12" for inputs, "h-24" for textarea
}

export default function LoadingInputSkeleton({
    label,
    className = "",
    height = "h-12",
}: LoadingInputSkeletonProps) {
    return (
        <SingleInputParent className={className}>
            <div className="flex flex-col gap-2">
                {label && <FormLabel>{label}</FormLabel>}
                <Skeleton className={height} />
            </div>
        </SingleInputParent>
    );
}
