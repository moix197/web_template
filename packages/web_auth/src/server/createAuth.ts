import NextAuth from "next-auth";
import {
    buildAuthOptions,
    type BuildAuthOptionsParams,
} from "./buildAuthOptions";

export function createAuth({
    basicModels,
    userAccounts,
    env,
}: BuildAuthOptionsParams) {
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
