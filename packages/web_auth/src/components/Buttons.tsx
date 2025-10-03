// LogInButton.tsx
import { signIn, signOut } from "next-auth/react";
import React from "react";
import { SolidButton } from "@moix197/base-ui";

function LogInButton({
    callbackUrl, // new optional prop
}: {
    callbackUrl?: string | null | undefined;
}) {
    return (
        <SolidButton
            onClick={async () => {
                console.log("callbackUrl", callbackUrl);
                await signIn("google", { callbackUrl });
            }}
        >
            Sign in with Gmail
        </SolidButton>
    );
}

function LogOutButton() {
    return (
        <SolidButton onClick={async () => await signOut()}>Log out</SolidButton>
    );
}

export { LogInButton, LogOutButton };
