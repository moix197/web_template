"use client";
import React from "react";
import { useSession } from "next-auth/react";
import { createContext, ReactNode } from "react";

const UserSessionDataContext = createContext<any>(null);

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
