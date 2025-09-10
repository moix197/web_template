"use client";
import { SessionProvider } from "next-auth/react";

export default function AuthProvider({
	children,
}: {
	children: React.ReactNode;
}) {
	return (
		<SessionProvider
			refetchOnWindowFocus={false}
			refetchInterval={0} // no periodic polling
			// refetchWhenOffline={false}  // add if you're on next-auth v5
		>
			{children}
		</SessionProvider>
	);
}
