import { Spinner } from "@moix197/base-ui";

export default function Loading() {
    return (
        <div className="min-h-screen flex items-center justify-center bg-primary text-secondary">
            <Spinner className="size-8" />
        </div>
    );
}
