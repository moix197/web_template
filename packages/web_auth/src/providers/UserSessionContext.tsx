"use client";
import React from "react";
import { useSession } from "next-auth/react";
import { createContext, ReactNode } from "react";
import type {} from "../nextAuthAugmentation";

/** What `UserSessionDataContainer` provides (null outside the container). */
export interface UserSessionContextValue {
    session: ReturnType<typeof useSession>["data"];
    isLoading: boolean;
    update: ReturnType<typeof useSession>["update"];
}

/**
 * LOOSE on purpose (app wave): app consumers destructure it without a null
 * check and pass `session.user` fields to props typed as non-null strings
 * (SideNav, TopBar). Migrate them to `UserSessionContextValue | null`, then
 * drop this alias.
 */
export type LooseUserSessionContextValue = any;

const UserSessionDataContext = createContext<LooseUserSessionContextValue>(null);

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

export { UserSessionDataContainer, UserSessionDataContext };
