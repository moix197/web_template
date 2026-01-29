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
    height = "h-8",
}: LoadingInputSkeletonProps) {
    return (
        <SingleInputParent className={className}>
            <div>
                {label && <FormLabel>{label}</FormLabel>}
                <div className="flex flex-col relative">
                    <div className="input input-bordered flex items-center gap-2 grow">
                        <Skeleton className={`w-full ${height}`} />
                    </div>
                </div>
            </div>
        </SingleInputParent>
    );
}
