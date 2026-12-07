import NextAuth from "next-auth";
import { buildAuthOptions, type UserAccountResolver } from "./buildAuthOptions";

export function createAuth({
    basicModels,
    userAccounts,
    env,
}: {
    basicModels: any;
    userAccounts: UserAccountResolver;
    env: {
        GOOGLE_CLIENT_ID: string;
        GOOGLE_CLIENT_SECRET: string;
        SYSTEM_TENANT_NAME?: string;
        AUTH_SESSION_MAX_AGE_SECONDS?: string;
        AUTH_ROLE_REFRESH_SECONDS?: string;
    };
}) {
    const authOptions = buildAuthOptions({
        basicModels,
        userAccounts,
        env,
    });
    const nextAuth = NextAuth(authOptions);

    return {
        handlers: nextAuth.handlers, // { GET, POST }
        auth: nextAuth.auth, // server-side session getter
        signIn: nextAuth.signIn, // server-side signIn
        signOut: nextAuth.signOut, // server-side signOut
        authOptions,
    };
}
