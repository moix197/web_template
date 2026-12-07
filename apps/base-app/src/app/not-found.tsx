import Link from "next/link";

export default function NotFound() {
    return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-primary text-secondary">
            <div className="max-w-md text-center space-y-3">
                <h1 className="text-2xl font-bold">Page not found</h1>
                <p className="text-gray-600">
                    The page you are looking for does not exist or was moved.
                </p>
                <Link href="/" className="inline-block underline mt-2">
                    Back to home
                </Link>
            </div>
        </div>
    );
}
