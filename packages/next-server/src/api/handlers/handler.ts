import { NextResponse } from "next/server";
import { sanitizeDbError } from "./sanitizeDbError";
import { resolveErrorStatus } from "./resolveErrorStatus";

type HandlerFunction = (req: Request) => Promise<any>;

interface Handlers {
    GET?: HandlerFunction;
    POST?: HandlerFunction;
    PUT?: HandlerFunction;
    DELETE?: HandlerFunction;
}

function apiHandler(handlers: Handlers) {
    return async function (req: Request) {
        const method = req.method as keyof Handlers;

        if (!handlers[method]) {
            return NextResponse.json(
                { err: true, message: "Method Not Allowed" },
                { status: 405 }
            );
        }

        try {
            const result = await handlers[method]!(req);
            return NextResponse.json({
                err: false,
                ...result,
            });
        } catch (error) {
            console.error("error", error);
            return NextResponse.json(
                {
                    err: true,
                    message: sanitizeDbError(error),
                },
                { status: resolveErrorStatus(error) }
            );
        }
    };
}

export { apiHandler };
