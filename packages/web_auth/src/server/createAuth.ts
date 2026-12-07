import NextAuth from "next-auth";
import { buildAuthOptions } from "./buildAuthOptions";

export function createAuth({
    basicModels,
    findOrCreateDocument,
    env,
}: {
    basicModels: any;
    findOrCreateDocument: any;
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
        findOrCreateDocument,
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
