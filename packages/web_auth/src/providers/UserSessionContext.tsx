"use client";
import React from "react";
import { useSession } from "next-auth/react";
import { createContext, useContext, ReactNode } from "react";
import type {} from "../nextAuthAugmentation";
import type { SessionUser } from "../types";

type AuthJsSession = NonNullable<ReturnType<typeof useSession>["data"]>;

/** The client session: `user` carries what the `session` callback copies from the JWT (incl. `role`). */
export type ClientSession = Omit<AuthJsSession, "user"> & { user?: SessionUser };

/** What `UserSessionDataContainer` provides (null outside the container). */
export interface UserSessionContextValue {
    session: ClientSession | null;
    isLoading: boolean;
    update: ReturnType<typeof useSession>["update"];
}

const UserSessionDataContext = createContext<UserSessionContextValue | null>(null);

/**
 * The session context value; throws outside `UserSessionDataContainer`
 * (destructuring the `null` default threw there too).
 */
function useUserSessionData(): UserSessionContextValue {
    const value = useContext(UserSessionDataContext);
    if (!value) {
        throw new Error(
            "useUserSessionData must be used within UserSessionDataContainer",
        );
    }
    return value;
}

export default function UserSessionDataContainer({
    children,
}: {
    children: ReactNode;
}) {
    const { data: session, status, update } = useSession();

    // Show loading screen while session is being fetched
    /*if (status === "loading") {
        return (
            <div className="min-h-screen flex items-center justify-center bg-primary">
                <div className="text-center">
                    <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"></div>
                    <p className="text-secondary">Loading your session...</p>
                </div>
            </div>
        );
    }*/

    return (
        <UserSessionDataContext.Provider
            value={{ session, isLoading: false, update }}
        >
            {children}
        </UserSessionDataContext.Provider>
    );
}

export { UserSessionDataContainer, UserSessionDataContext, useUserSessionData };
