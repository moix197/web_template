/**
 * Database migration registry (server-only). The first-boot bootstrap runs
 * these in order, each exactly once per database (claimed with a lease in the
 * `migrationruns` collection), before the instance serves requests.
 *
 * Rules (README "Database migrations"):
 * - Every `up` is idempotent and safe to re-run after a partial run: use `$set`
 *   or conditional filters, never a blind `$inc` or an insert without a unique key.
 * - Backward-compatible with the previous release (expand/contract): other
 *   instances keep serving the old code while it runs.
 * - Finishes well inside one serverless invocation: split large backfills over
 *   several migrations, or move them to a queue job.
 * - Append-only. Ids are `YYYY-MM-DD-slug`. Never edit or reorder a shipped migration.
 * - Only core's go here: the app's own are `migrations` in `packages/product/server.ts`
 *   (ids `product-YYYY-MM-DD-slug`) and run after these.
 *
 * A throwing `up` marks its row `failed`, fails the bootstrap (503) and is
 * retried on the next bootstrap attempt; later migrations wait.
 */
import type { Migration } from "@moix197/db/server";
import AppliedPlan from "@/data/models/AppliedPlan.model";
import Comment from "@/data/models/Comment.model";
import Notification from "@/data/models/Notification.model";
import CheckoutSession from "@/data/models/CheckoutSession.model";
import Invoice from "@/data/models/Invoice.model";
import MerchantAccount from "@/data/models/MerchantAccounts.model";
import Plan from "@/data/models/Plans.model";
import Subscription from "@/data/models/Subscription.model";
import Tenant from "@/data/models/Tenants.model";
import Transaction from "@/data/models/Transactions.model";
import { serverSettings } from "@moix197/product/server";
import { productTaskContext } from "@/lib/productTasks";
import { combineMigrations } from "./combineMigrations";
import { moveReservedWorkspaceSlugsMigration } from "./moveReservedWorkspaceSlugs";
import { notificationDedupIndexMigration } from "./notificationDedupIndex";
import { planInvoiceIndexMigration } from "./planInvoiceIndex";
import { saveSoldPlanContentsMigration } from "./saveSoldPlanContents";
import { storeProviderSubscriptionIdsMigration } from "./storeProviderSubscriptionIds";
import { unsetCommentEmailsMigration } from "./unsetCommentEmails";

const coreMigrations: readonly Migration[] = [
    unsetCommentEmailsMigration(() => Comment),
    notificationDedupIndexMigration(() => Notification.collection),
    storeProviderSubscriptionIdsMigration(() => ({
        subscriptions: Subscription.collection,
        checkoutSessions: CheckoutSession.collection,
        invoices: Invoice.collection,
        transactions: Transaction.collection,
        merchantAccounts: MerchantAccount.collection,
    })),
    moveReservedWorkspaceSlugsMigration(() => Tenant.collection),
    saveSoldPlanContentsMigration(() => ({ sales: AppliedPlan.collection, plans: Plan.collection })),
    planInvoiceIndexMigration(() => Invoice.collection),
];

export const migrations = combineMigrations(coreMigrations, serverSettings.migrations, productTaskContext);
