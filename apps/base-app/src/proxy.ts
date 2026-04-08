import authMiddleware from "@moix197/auth/src/middleware";

export default authMiddleware;
export const config = { matcher: ["/dashboard/:path*" /*, "/api/:path*"*/] };
