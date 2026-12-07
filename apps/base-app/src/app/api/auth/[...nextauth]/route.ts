import { basicModels } from "@/data/models/models";
import { createAuth } from "@moix197/auth";
import { findOrCreateDocument } from "@moix197/db/server";

const { handlers } = createAuth({
    basicModels,
    findOrCreateDocument,
    env: {
        GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID!,
        GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET!,
        SYSTEM_TENANT_NAME: process.env.SYSTEM_TENANT_NAME,
        AUTH_SESSION_MAX_AGE_SECONDS: process.env.AUTH_SESSION_MAX_AGE_SECONDS,
        AUTH_ROLE_REFRESH_SECONDS: process.env.AUTH_ROLE_REFRESH_SECONDS,
    },
});

export const { GET, POST } = handlers;
