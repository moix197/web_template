import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { getRequestContext } from "@moix197/next-server";
import { generateAuthUrl } from "@moix197/email-integrations/server";
import { generateInviteToken } from "@moix197/helpers";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import jwt from "jsonwebtoken";

async function connectGmail() {
  setupEmailIntegrations();

  const { userTenant } = getRequestContext();
  const tenantId = userTenant.tenantId._id.toString();

  const userTenantId = userTenant._id.toString();
  const { token: nonce } = generateInviteToken();

  const stateSecret = process.env.EMAIL_INTEGRATION_STATE_SECRET;
  if (!stateSecret) throw new Error("EMAIL_INTEGRATION_STATE_SECRET not set");

  const state = jwt.sign({ tenantId, userTenantId, nonce }, stateSecret, {
    expiresIn: "10m",
  });
  const authUrl = generateAuthUrl(state);

  return { message: "OAuth URL generated", data: { authUrl } };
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
