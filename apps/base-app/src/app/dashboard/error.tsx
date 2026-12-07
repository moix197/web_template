"use client";
import { RouteErrorFallback } from "@/components/RouteErrorFallback";

export default function DashboardError(props: {
    error: Error & { digest?: string };
    reset: () => void;
}) {
    return <RouteErrorFallback {...props} fullScreen={false} />;
}
