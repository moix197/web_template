import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import { requireRouteUserTenant } from "@/lib/routeContext";
import { generateAuthUrl } from "@moix197/email-integrations/server";
import { generateInviteToken } from "@moix197/helpers";
import { getInternalSecret } from "@moix197/helpers/src/server/appSecrets";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { basicModels } from "@/data/models/models";
import { createBridgeSession } from "@/lib/pwaBridgeSession";
import jwt from "jsonwebtoken";
import { cookies } from "next/headers";
import {
  GMAIL_OAUTH_NONCE_COOKIE,
  GMAIL_OAUTH_STATE_TTL_SECONDS,
  getGmailOAuthNonceCookieOptions,
} from "@/lib/gmailOAuthState";

async function connectGmail(req: Request) {
  setupEmailIntegrations();

  const ctx = getRequestContext();
  const userTenant = requireRouteUserTenant(ctx);
  const tenantId = userTenant.tenantId._id.toString();

  const userTenantId = userTenant._id.toString();
  const { token: nonce } = generateInviteToken();

  const stateSecret = getInternalSecret("EMAIL_INTEGRATION_STATE_SECRET");
  if (!stateSecret) throw new Error("EMAIL_INTEGRATION_STATE_SECRET not set");

  // Detect PWA bridge context via `pwa=1` query param
  const { searchParams } = new URL(req.url);
  const isPwa = searchParams.get("pwa") === "1";

  // PWA: the bridge records who started the connect; only that user (with
  // the poll secret) can later claim the tokens, after the user confirmed
  // in the system browser with the pairing code.
  const userId = ctx.userToken?.id;
  if (isPwa && !userId) throw new Error("No session user resolved for this request.");
  const bridge = isPwa && userId
    ? await createBridgeSession("gmail", basicModels, { userId, tenantId, userTenantId })
    : null;

  const statePayload: Record<string, string> = { tenantId, userTenantId, nonce };
  if (bridge) {
    statePayload.loginSessionId = bridge.loginSessionId;
  }

  const state = jwt.sign(statePayload, stateSecret, {
    expiresIn: GMAIL_OAUTH_STATE_TTL_SECONDS,
  });
  // The callback only accepts a state whose nonce matches this browser's cookie
  (await cookies()).set(GMAIL_OAUTH_NONCE_COOKIE, nonce, getGmailOAuthNonceCookieOptions());
  const authUrl = generateAuthUrl(state);

  const bridgeData = bridge
    ? { loginSessionId: bridge.loginSessionId, pollSecret: bridge.pollSecret, pairingCode: bridge.pairingCode }
    : {};
  return { message: "OAuth URL generated", data: { authUrl, ...bridgeData } };
}

export const GET = apiHandler(
  { GET: connectGmail },
  {
    auth: {
      action: "create",
      systemRoles: ["owner", "user"],
      requiredPermissions: ["emailIntegrations:create"],
      tenantIdFrom: "query.tenantId",
    },
  },
);
