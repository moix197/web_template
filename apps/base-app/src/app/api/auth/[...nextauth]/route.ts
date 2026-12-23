import { handlers } from "@/lib/appAuth";
import { ensureSystemBootstrap, systemNotInitializedResponse } from "@/lib/systemBootstrap";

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
