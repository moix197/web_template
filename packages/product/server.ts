/**
 * What only core's server reads from this app. A test proves no browser file can
 * reach this one, so import it from server code only. Scripts load it too:
 * nothing it imports may contain JSX.
 */
import type { ProductServerSettings } from "@moix197/helpers";
import { weddingsAiEmail } from "./weddings/aiEmail";
import { weddingsModels } from "./weddings/finishedModels";
import { weddingsPlanFields } from "./weddings/planFields";
import { weddingsRoles } from "./weddings/roles";

export const serverSettings: ProductServerSettings = {
    roleSets: { weddings: weddingsRoles },
    finishedModels: weddingsModels,
    planFields: weddingsPlanFields,
    // Names stored on payments and invoices: never rename one.
    payments: { checkoutParents: { Project: "projects" }, recordParents: ["weddings"] },
    aiEmail: { weddings: weddingsAiEmail },
};
