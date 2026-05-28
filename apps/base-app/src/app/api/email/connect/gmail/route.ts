import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import { generateAuthUrl } from "@moix197/email-integrations/server";
import { generateInviteToken } from "@moix197/helpers";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import { basicModels } from "@/data/models/models";
import { createBridgeSession } from "@/lib/pwaBridgeSession";
import jwt from "jsonwebtoken";

async function connectGmail(req: Request) {
  setupEmailIntegrations();

  const { userTenant } = getRequestContext();
  const tenantId = userTenant.tenantId._id.toString();

  const userTenantId = userTenant._id.toString();
  const { token: nonce } = generateInviteToken();

  const stateSecret = process.env.EMAIL_INTEGRATION_STATE_SECRET;
  if (!stateSecret) throw new Error("EMAIL_INTEGRATION_STATE_SECRET not set");

  // Detect PWA bridge context via `pwa=1` query param
  const { searchParams } = new URL(req.url);
  const isPwa = searchParams.get("pwa") === "1";

  let loginSessionId: string | undefined;
  if (isPwa) {
    const sessionId = crypto.randomUUID();
    await createBridgeSession(sessionId, "gmail", basicModels);
    loginSessionId = sessionId;
  }

  const statePayload: Record<string, string> = { tenantId, userTenantId, nonce };
  if (loginSessionId) {
    statePayload.loginSessionId = loginSessionId;
  }

  const state = jwt.sign(statePayload, stateSecret, {
    expiresIn: "10m",
  });
  const authUrl = generateAuthUrl(state);

  return { message: "OAuth URL generated", data: { authUrl, loginSessionId } };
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
