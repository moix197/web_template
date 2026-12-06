import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { requireUserWithRole } from "@moix197/web_auth";
import { basicModels } from "@/data/models/models";
import { generateAuthUrl } from "@moix197/email-integrations/server";
import { generateInviteToken } from "@moix197/helpers";
import { setupEmailIntegrations } from "@/config/setupEmailIntegrations";
import jwt from "jsonwebtoken";
import { cookies } from "next/headers";
import {
  GMAIL_OAUTH_NONCE_COOKIE,
  GMAIL_OAUTH_STATE_TTL_SECONDS,
  getGmailOAuthNonceCookieOptions,
} from "@/lib/gmailOAuthState";

async function connectGmail(req: Request) {
  setupEmailIntegrations();

  const { searchParams } = new URL(req.url);
  const tenantIdFromUrl = searchParams.get("tenantId");

  const { userTenant } = await requireUserWithRole({
    req,
    allowedSystemRoles: ["owner", "user"],
    requiredPermissions: ["emailIntegrations:create"],
    models: basicModels,
    action: "create",
    category: "userTenants",
    data: { ...(tenantIdFromUrl ? { tenantId: tenantIdFromUrl } : {}) },
    secret: process.env.NEXTAUTH_SECRET!,
    populate: { path: "tenantId" },
  });

  const tenantId = userTenant.tenantId._id.toString();

  const userTenantId = userTenant._id.toString();
  const { token: nonce } = generateInviteToken();

  const stateSecret = process.env.EMAIL_INTEGRATION_STATE_SECRET;
  if (!stateSecret) throw new Error("EMAIL_INTEGRATION_STATE_SECRET not set");

  const state = jwt.sign({ tenantId, userTenantId, nonce }, stateSecret, {
    expiresIn: GMAIL_OAUTH_STATE_TTL_SECONDS,
  });
  // The callback only accepts a state whose nonce matches this browser's cookie
  (await cookies()).set(GMAIL_OAUTH_NONCE_COOKIE, nonce, getGmailOAuthNonceCookieOptions());
  const authUrl = generateAuthUrl(state);

  return { message: "OAuth URL generated", data: { authUrl } };
}

export const GET = apiHandler({ GET: connectGmail });
