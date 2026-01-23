// LogInButton.tsx
import { signIn, signOut } from "next-auth/react";
import React from "react";
import { delay, SolidButton } from "@moix197/base-ui";

function LogInButton({
    callbackUrl, // new optional prop
}: {
    callbackUrl?: string | null | undefined;
}) {
    return (
        <SolidButton
            onClick={async () => {
                await signIn("google", { callbackUrl });
                await delay(1000);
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
