import { notFound } from "next/navigation";

// Manual PayPal test harness: dev/staging only, 404 in production.
export default function TestPayPalLayout({
    children,
}: {
    children: React.ReactNode;
}) {
    if (process.env.NODE_ENV === "production") notFound();
    return children;
}
