// lib/apiHandlerWithSetup.ts
import { apiHandler } from "@moix197/next-server";
import { setupAuth } from "@/config/setupAuth";
import { setupFileExplorer } from "@/config/setupFileExplorer";
import { setupMailer } from "@/config/setupMailer";

type HandlerFunction = (req: Request) => Promise<any>;

interface Handlers {
    GET?: HandlerFunction;
    POST?: HandlerFunction;
    PUT?: HandlerFunction;
    DELETE?: HandlerFunction;
}

let configInitialized = false;

function ensureConfigSetup() {
    if (configInitialized) return;

    // Extra safety: never run during build
    if (process.env.NEXT_PHASE === "phase-production-build") {
        return;
    }

    setupFileExplorer();
    setupAuth();
    setupMailer();

    configInitialized = true;
}

function customApiHandler(handlers: Handlers) {
    return apiHandler({
        GET: handlers.GET
            ? async (req) => {
                  ensureConfigSetup();
                  return handlers.GET!(req);
              }
            : undefined,

        POST: handlers.POST
            ? async (req) => {
                  ensureConfigSetup();
                  return handlers.POST!(req);
              }
            : undefined,

        PUT: handlers.PUT
            ? async (req) => {
                  ensureConfigSetup();
                  return handlers.PUT!(req);
              }
            : undefined,

        DELETE: handlers.DELETE
            ? async (req) => {
                  ensureConfigSetup();
                  return handlers.DELETE!(req);
              }
            : undefined,
    });
}

export { customApiHandler };
