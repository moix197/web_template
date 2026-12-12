export { setAuthConfig, getAuthConfig } from "./config";

export * from "./src/components/Buttons";
export { default as AuthProvider } from "./src/providers/AuthProvider";
export { SessionInvalidationListener } from "./src/components/SessionInvalidationListener";
export {
    UserSessionDataContainer,
    UserSessionDataContext,
    useUserSessionData,
} from "./src/providers/UserSessionContext";
export type { ClientSession, UserSessionContextValue } from "./src/providers/UserSessionContext";
export { createAuth } from "./src/server/createAuth";
export { requireUserWithRole } from "./src/server/guard";
export { ForbiddenError } from "./src/server/forbiddenError";
export { filterConfigsForUser } from "./src/server/configFilter";
export { authMiddleware } from "./src/server/middleware/authMiddleware";

// v5 decoupling wrappers — consumers must use these instead of importing from next-auth/* directly
export { getAuthToken, encodeSessionToken } from "./src/server/token";
export { usesSecureSessionCookie } from "./src/server/sessionCookie";
export { resolveSessionMaxAgeSeconds } from "./src/server/sessionPolicy";
// DB-verified session (ban/demotion/deletion enforced per request).
export {
    getVerifiedSessionUser,
    verifySessionUser,
    isBannedSystemRole,
} from "./src/server/sessionUser";
export {
    credentialSignIn,
    googleSignIn,
    authSignOut,
    signOutToLogin,
    buildLoginUrl,
} from "./src/client/auth";
