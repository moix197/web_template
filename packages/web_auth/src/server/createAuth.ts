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
    const handler = NextAuth(authOptions);

    return { authHandler: handler, authOptions };
}
