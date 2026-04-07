// LogInButton.tsx
import { googleSignIn, authSignOut } from "../client/auth";
import React from "react";
import { delay, SolidButton } from "@moix197/base-ui";
import { FcGoogle } from "@react-icons/all-files/fc/FcGoogle";

function LogInButton({
    callbackUrl,
}: {
    callbackUrl?: string | null | undefined;
}) {
    return (
        <SolidButton
            onClick={async () => {
                await googleSignIn(callbackUrl);
                await delay(1000);
            }}
            className="!bg-white !text-gray-700 border border-gray-300 hover:!bg-gray-50 !normal-case font-medium"
        >
            <FcGoogle className="h-5 w-5 mr-2" />
            Sign in with Google
        </SolidButton>
    );
}

function LogOutButton() {
    return (
        <SolidButton onClick={async () => await authSignOut()}>Log out</SolidButton>
    );
}

export { LogInButton, LogOutButton };
