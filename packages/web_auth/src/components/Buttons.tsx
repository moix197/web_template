// LogInButton.tsx
"use client";

import { googleSignIn, authSignOut } from "../client/auth";
import React from "react";
import { delay, SolidButton } from "@moix197/base-ui";
import { FcGoogle } from "@react-icons/all-files/fc/FcGoogle";
import { uiStrings, useLocale } from "@moix197/i18n";

function LogInButton({
    callbackUrl,
}: {
    callbackUrl?: string | null | undefined;
}) {
    const { locale } = useLocale();
    return (
        <SolidButton
            onClick={async () => {
                await googleSignIn(callbackUrl);
                await delay(1000);
            }}
            className="!bg-white !text-gray-700 border border-gray-300 hover:!bg-gray-50 !normal-case font-medium"
        >
            <FcGoogle className="h-5 w-5 mr-2" />
            {uiStrings.auth.signInWithGoogle[locale]}
        </SolidButton>
    );
}

function LogOutButton() {
    const { locale } = useLocale();
    return (
        <SolidButton onClick={async () => await authSignOut()}>{uiStrings.auth.logOut[locale]}</SolidButton>
    );
}

export { LogInButton, LogOutButton };
