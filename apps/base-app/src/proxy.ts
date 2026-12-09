// Next.js proxy (Node.js runtime; session secret derivation needs node:crypto)
// = coarse redirect gate only: it checks that a session cookie decodes,
// never that the user still exists, isn't banned or keeps their role (it
// does not query Mongo). It returns no data. Every data-returning
// handler behind it must authorize via `requireUserWithRole` (routeConfig.auth)
// or `getVerifiedSessionUser`, which re-read `users` per request.
import authMiddleware from "@moix197/auth/src/middleware";

export default authMiddleware;
export const config = { matcher: ["/dashboard/:path*" /*, "/api/:path*"*/] };
