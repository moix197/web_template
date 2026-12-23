import { basicModels } from "@/data/models/models";
import { createAuth } from "@moix197/auth";
import { authUserAccounts } from "@/lib/userAccounts";
import { ensureSystemBootstrap, systemNotInitializedResponse } from "@/lib/systemBootstrap";

const { handlers } = createAuth({
    basicModels,
    userAccounts: authUserAccounts,
    env: {
        // May be undefined at run time (Google sign-in is then not configured); passed on
        // as-is, because "" would stop Auth.js from reading its own env fallback.
        GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID as string,
        GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET as string,
        SYSTEM_TENANT_NAME: process.env.SYSTEM_TENANT_NAME,
        AUTH_SESSION_MAX_AGE_SECONDS: process.env.AUTH_SESSION_MAX_AGE_SECONDS,
        AUTH_ROLE_REFRESH_SECONDS: process.env.AUTH_ROLE_REFRESH_SECONDS,
    },
});

type AuthRouteHandler = typeof handlers.GET;

/** Sign-in can create users: the system bootstrap must have run first (generic 503 otherwise). */
function withSystemBootstrap(handler: AuthRouteHandler): AuthRouteHandler {
    return async (req) => {
        try {
            await ensureSystemBootstrap();
        } catch {
            return systemNotInitializedResponse();
        }
        return handler(req);
    };
}

export const GET = withSystemBootstrap(handlers.GET);
export const POST = withSystemBootstrap(handlers.POST);
