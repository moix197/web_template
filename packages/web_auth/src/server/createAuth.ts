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
