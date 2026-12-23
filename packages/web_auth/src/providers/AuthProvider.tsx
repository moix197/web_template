"use client";
import { SessionProvider } from "next-auth/react";
import { SignedInUserAnnouncer } from "../components/SignedInUserAnnouncer";
import type { ClientSession } from "./UserSessionContext";

type InitialSession = React.ComponentProps<typeof SessionProvider>["session"];

export default function AuthProvider({
	children,
	session,
}: {
	children: React.ReactNode;
	/** Session the server already read for this page; without it the browser asks for it. */
	session?: ClientSession;
}) {
	return (
		<SessionProvider
			// Unchecked: ClientSession only narrows `user` to what the session callback writes.
			session={session as InitialSession}
			refetchOnWindowFocus={false}
			refetchInterval={0} // no periodic polling
			// refetchWhenOffline={false}  // add if you're on next-auth v5
		>
			<SignedInUserAnnouncer hasServerSession={session !== undefined} />
			{children}
		</SessionProvider>
	);
}
