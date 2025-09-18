export { default } from "@moix197/auth/src/middleware";

export const config = { matcher: ["/dashboard/:path*" /*, "/api/:path*"*/] };
/*
import authMiddleware, {
	config as authConfig,
} from "@moix197/auth/src/middleware";

export default authMiddleware;
export const config = authConfig;

*/
