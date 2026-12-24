"use client";

import { useSearchParams } from "next/navigation";
import { useRouter } from "next/navigation";
import { Suspense, useState, useCallback } from "react";
import { translateString, uiStrings, useLocale } from "@moix197/i18n";
import "@/config/languages";
import InputText from "@moix197/forms/src/components/InputText";
import {
    Card,
    CardHeader,
    CardTitle,
    CardDescription,
    CardContent,
    SolidButton,
} from "@moix197/base-ui";
import { HiOutlineMail } from "@react-icons/all-files/hi/HiOutlineMail";
import { HiCheckCircle } from "@react-icons/all-files/hi/HiCheckCircle";
import {
    isPwaStandaloneMode,
    readPropertyStrict,
    toSafeRelativePath,
} from "@moix197/helpers";
import {
    Notification,
    NotificationContainer,
    useNotificationActions,
} from "@moix197/notifications";
import { brand, signInPanel } from "@moix197/product";
import { PwaOAuthButton } from "@/components/auth/PwaOAuthButton";
import { OtpInput } from "@/components/auth/OtpInput";

function LoginContent() {
    const searchParams = useSearchParams();
    const router = useRouter();
    const callbackUrl = toSafeRelativePath(
        searchParams.get("callbackUrl"),
        "/dashboard"
    );
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();
    const [email, setEmail] = useState("");
    const [emailSent, setEmailSent] = useState(false);
    const [isLoading, setIsLoading] = useState(false);

    // OTP state (standalone mode only)
    const [otpValue, setOtpValue] = useState("");
    const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);

    const handleEmailLogin = async () => {
        if (!email) return;

        setIsLoading(true);
        try {
            const response = await fetch("/api/auth/send-magic-link", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email,
                    callbackUrl,
                }),
            });

            const data: unknown = await response.json();

            if (response.ok) {
                setEmailSent(true);
            } else {
                showNotification({
                    type: "error",
                    message: String(
                        readPropertyStrict(data, "message") ||
                            "Failed to send magic link",
                    ),
                });
            }
        } catch {
            showNotification({
                type: "error",
                message: "Failed to send magic link. Please try again.",
            });
        } finally {
            setIsLoading(false);
        }
    };

    const handleVerifyOtp = useCallback(async () => {
        if (otpValue.length !== 6) return;

        setIsVerifyingOtp(true);
        try {
            const response = await fetch("/api/auth/verify-otp", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email,
                    otpCode: otpValue,
                }),
            });

            const data: unknown = await response.json();

            if (response.ok && readPropertyStrict(data, "ok")) {
                router.push(callbackUrl);
            } else {
                showNotification({
                    type: "error",
                    message: String(
                        readPropertyStrict(data, "message") ||
                            "Invalid verification code",
                    ),
                });
                setOtpValue("");
            }
        } catch {
            showNotification({
                type: "error",
                message: "Failed to verify code. Please try again.",
            });
        } finally {
            setIsVerifyingOtp(false);
        }
    }, [otpValue, email, callbackUrl, router, showNotification]);

    const handleTryDifferentEmail = useCallback(() => {
        setEmailSent(false);
        setOtpValue("");
    }, []);

    /** Renders the post-send confirmation screen. */
    function renderEmailSentScreen() {
        const isStandalone = isPwaStandaloneMode();

        if (isStandalone) {
            // Standalone PWA mode — show OTP input
            return (
                <div className="text-center py-4">
                    <div className="flex justify-center mb-4">
                        <HiOutlineMail className="h-12 w-12 text-link" />
                    </div>
                    <h3 className="text-lg font-semibold mb-2">
                        {uiStrings.auth.enterYourCode[locale]}
                    </h3>
                    <p className="text-sm text-muted-foreground mb-1">
                        {uiStrings.auth.weSentCodeTo[locale]}
                    </p>
                    <p className="font-medium mb-6">{email}</p>

                    <OtpInput
                        value={otpValue}
                        onChange={setOtpValue}
                        disabled={isVerifyingOtp}
                        error={false}
                    />

                    <div className="mt-6">
                        <SolidButton
                            onClick={handleVerifyOtp}
                            className="w-full"
                            isLoading={isVerifyingOtp}
                            disabled={otpValue.length !== 6}
                        >
                            {uiStrings.auth.verifyCode[locale]}
                        </SolidButton>
                    </div>

                    <p className="text-xs text-muted-foreground mt-4">
                        {uiStrings.auth.checkEmailForCode[locale]}
                    </p>
                    <SolidButton
                        onClick={handleTryDifferentEmail}
                        className="!bg-transparent !text-link text-sm mt-4 hover:underline !p-0 !shadow-none"
                    >
                        {uiStrings.auth.tryDifferentEmail[locale]}
                    </SolidButton>
                </div>
            );
        }

        // Desktop/browser mode — show "check your email" screen
        return (
            <div className="text-center py-4">
                <div className="flex justify-center mb-4">
                    <HiCheckCircle className="h-16 w-16 text-green-500" />
                </div>
                <h3 className="text-lg font-semibold mb-2">
                    {uiStrings.auth.checkYourEmail[locale]}
                </h3>
                <p className="text-sm text-muted-foreground mb-1">
                    {uiStrings.auth.weSentMagicLinkTo[locale]}
                </p>
                <p className="font-medium">{email}</p>
                <p className="text-xs text-muted-foreground mt-3">
                    {uiStrings.auth.linkExpiresSoon[locale]}
                </p>
                <SolidButton
                    onClick={handleTryDifferentEmail}
                    className="!bg-transparent !text-link text-sm mt-6 hover:underline !p-0 !shadow-none"
                >
                    {uiStrings.auth.tryDifferentEmail[locale]}
                </SolidButton>
            </div>
        );
    }

    return (
        <div className="min-h-screen grid md:grid-cols-2 bg-fourth">
            <div className="flex items-center justify-center px-4 py-10">
                <Card className="max-w-md w-full">
                    <CardHeader className="text-center space-y-1">
                        <CardTitle className="text-2xl font-bold leading-tight">
                            {uiStrings.auth.welcomeBackTo[locale]}
                            <span className="block text-third text-3xl font-bold tracking-wide uppercase">
                                {brand.name}
                            </span>
                        </CardTitle>
                        <CardDescription>
                            {uiStrings.auth.signInToContinue[locale]}
                        </CardDescription>
                    </CardHeader>

                    <CardContent>
                        {emailSent ? (
                            renderEmailSentScreen()
                        ) : (
                            <div className="space-y-6">
                                <div className="space-y-4">
                                    <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
                                        <HiOutlineMail className="h-4 w-4" />
                                        <span>{uiStrings.auth.signInWithEmail[locale]}</span>
                                    </div>
                                    <InputText
                                        value={email}
                                        setValue={setEmail}
                                        name="email"
                                        label={uiStrings.forms.email[locale]}
                                        placeholder={uiStrings.forms.emailPlaceholder[locale]}
                                        validation="email"
                                    />
                                    <SolidButton
                                        onClick={handleEmailLogin}
                                        className="w-full"
                                        isLoading={isLoading}
                                    >
                                        {uiStrings.auth.sendMagicLink[locale]}
                                    </SolidButton>
                                </div>

                                <div className="relative">
                                    <div className="absolute inset-0 flex items-center">
                                        <span className="w-full border-t" />
                                    </div>
                                    <div className="relative flex justify-center text-xs uppercase">
                                        <span className="bg-card px-2 text-muted-foreground">
                                            {uiStrings.forms.orContinueWith[locale]}
                                        </span>
                                    </div>
                                </div>

                                <PwaOAuthButton callbackUrl={callbackUrl} />
                            </div>
                        )}
                    </CardContent>
                </Card>
            </div>

            <div className="hidden md:flex items-center justify-center bg-primary px-8 py-12">
                <div className="max-w-xl mx-auto w-full">
                    <h2 className="text-3xl lg:text-4xl font-bold text-secondary mb-4">
                        {translateString(signInPanel.title, locale)}
                    </h2>
                    <p className="text-secondary/75 text-base mb-8">
                        {translateString(signInPanel.subtitle, locale)}
                    </p>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        {signInPanel.features.map((feature, i) => {
                            const Icon = feature.icon;
                            return (
                                <div
                                    key={i}
                                    className="rounded-lg border border-fourth/60 bg-fourth/10 p-4 flex items-start gap-3"
                                >
                                    <Icon className="h-5 w-5 text-third shrink-0 mt-0.5" />
                                    <div>
                                        <p className="font-bold text-third-dark dark:text-third text-sm">
                                            {translateString(feature.title, locale)}
                                        </p>
                                        <p className="text-xs text-secondary/75">
                                            {translateString(feature.description, locale)}
                                        </p>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default function LoginPage() {
    return (
        <NotificationContainer>
            <Notification />
            <Suspense fallback={<div>Loading...</div>}>
                <LoginContent />
            </Suspense>
        </NotificationContainer>
    );
}
