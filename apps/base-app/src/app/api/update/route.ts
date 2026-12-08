import { customApiHandler as apiHandler } from "@/lib/customApiHandler";
import { ITEM_WRITE_JSON_MAX_BYTES } from "@/lib/boundedRequestBody";
import { serverT } from "@moix197/i18n/server";
import { getRequestContext } from "@moix197/next-server";
import { updateItemForCaller, type UpdateRequestBody } from "./updateItem";

async function updateDataRoute(): Promise<{ message: string }> {
  const ctx = getRequestContext();
  const body = ctx.body as UpdateRequestBody;
  await updateItemForCaller(body, ctx.userToken, ctx.userTenant);
  return { message: serverT("success.itemUpdated", { category: body.category }) };
}

export const POST = apiHandler(
  { POST: updateDataRoute },
  {
    auth: {
      action: "update",
      systemRoles: ["owner", "user"],
      permissionsFrom: "body.category",
      tenantIdFrom: (ctx) =>
        (ctx.body as UpdateRequestBody | null)?.activeTenant?._id,
    },
    bodyParse: { maxBytes: ITEM_WRITE_JSON_MAX_BYTES },
    observability: {
      category: "body.category",
      action: "update",
    },
  },
);
