import { ContentAreaSkeleton } from "@moix197/base-ui";

/** The dashboard's outline while the server is still reading its data: side nav column and content area. */
export function DashboardFrameSkeleton() {
    return (
        <div className="flex h-screen bg-primary">
            <div className="hidden md:block bg-secondary dark:bg-primary w-[250px] flex-shrink-0" />
            <div className="bg-fourth text-secondary flex-1 min-h-fit">
                <ContentAreaSkeleton />
            </div>
        </div>
    );
}
