import NextAuth from "next-auth";
import {
    buildAuthOptions,
    type BuildAuthOptionsParams,
} from "./buildAuthOptions";

export function createAuth({
    basicModels,
    findOrCreateDocument,
    env,
}: BuildAuthOptionsParams) {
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
