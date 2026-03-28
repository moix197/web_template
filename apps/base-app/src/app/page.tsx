import Link from "next/link";

export default function Home() {
    return (
        <div className="min-h-screen bg-primary flex flex-col items-center justify-center px-4">
            <div className="max-w-md w-full text-center space-y-8">
                <div className="space-y-2">
                    <h1 className="text-5xl font-bold text-third tracking-tight">
                        Timioo
                    </h1>
                    {/*<div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 text-xs font-medium">
                        <span className="relative flex h-2 w-2">
                            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-amber-400 opacity-75"></span>
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-amber-500"></span>
                        </span>
                        In Development
                    </div>*/}
                </div>

                <div className="space-y-4">
                    <h2 className="text-2xl font-semibold text-secondary">
                        Welcome to Timioo
                    </h2>
                    <p className="text-secondary/70 leading-relaxed">
                        A powerful dashboard platform designed to help
                        businesses manage their operations, track projects, and
                        collaborate with their teams, all in one place.
                    </p>
                </div>

                <div className="grid grid-cols-3 gap-4 py-4">
                    <div className="flex flex-col items-center gap-2 p-3 rounded-lg bg-fourth/50">
                        <div className="w-10 h-10 rounded-full bg-third/10 flex items-center justify-center">
                            <svg
                                className="w-5 h-5 text-third"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z"
                                />
                            </svg>
                        </div>
                        <span className="text-xs text-secondary/60 font-medium">
                            Analytics
                        </span>
                    </div>
                    <div className="flex flex-col items-center gap-2 p-3 rounded-lg bg-fourth/50">
                        <div className="w-10 h-10 rounded-full bg-third/10 flex items-center justify-center">
                            <svg
                                className="w-5 h-5 text-third"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                                />
                            </svg>
                        </div>
                        <span className="text-xs text-secondary/60 font-medium">
                            Teams
                        </span>
                    </div>
                    <div className="flex flex-col items-center gap-2 p-3 rounded-lg bg-fourth/50">
                        <div className="w-10 h-10 rounded-full bg-third/10 flex items-center justify-center">
                            <svg
                                className="w-5 h-5 text-third"
                                fill="none"
                                stroke="currentColor"
                                viewBox="0 0 24 24"
                            >
                                <path
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                    strokeWidth={2}
                                    d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"
                                />
                            </svg>
                        </div>
                        <span className="text-xs text-secondary/60 font-medium">
                            Projects
                        </span>
                    </div>
                </div>

                <Link
                    href="/login"
                    className="inline-flex items-center justify-center gap-2 w-full px-6 py-3 text-white hover:text-primary bg-third-dark hover:bg-third transition-colors rounded-lg font-medium text-sm uppercase tracking-wide"
                >
                    Sign In to Get Started
                    <svg
                        className="w-4 h-4"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                    >
                        <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            strokeWidth={2}
                            d="M14 5l7 7m0 0l-7 7m7-7H3"
                        />
                    </svg>
                </Link>

                <p className="text-xs text-secondary/50">
                    More features coming soon. Stay tuned!
                </p>
            </div>
        </div>
    );
}
