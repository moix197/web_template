import { getDataFromDb, updateItemFromDb } from "@moix197/db/server";
import { basicModels } from "@/data/models/models";

/**
 * Whether a person wants the daily summary email. It is one email for all their
 * workspaces, so the choice is on the person (`users.dailySummaryEmail`), not on
 * a membership. Unset means yes. No form lists the field: it is written only here.
 */
export async function readDailySummaryChoice(userId: string): Promise<boolean> {
    const [user] = await getDataFromDb<{ dailySummaryEmail?: boolean }>({
        category: "users",
        data: { _id: userId },
        select: "dailySummaryEmail",
        limit: 1,
        models: basicModels,
    });
    return user?.dailySummaryEmail !== false;
}

/** Does nothing for a person who no longer exists. */
export async function saveDailySummaryChoice(userId: string, enabled: boolean): Promise<void> {
    await updateItemFromDb({ id: userId, category: "users", data: { dailySummaryEmail: enabled }, models: basicModels });
}
