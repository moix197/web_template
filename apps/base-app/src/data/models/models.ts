import BookModel from "./Books.model";
import FileSystemModel from "./FileSystem.model";
import InviteModel from "./Invites.model";
import InvoiceModel from "./Invoice.model";
import PlansModel from "./Plans.model";
import PaymentMethodModel from "./PaymentMethods.model";
import PaymentModel from "./Payments.model";
import SubscriptionModel from "./Subscription.model";
import TransactionsModel from "./Transactions.model";
import TenantMode from "./Tenants.model";
import UserModel from "./Users.model";
import UserTenant from "./UserTenants";
import MerchantAccountsModel from "./MerchantAccounts.model";
import CheckoutSessionModel from "./CheckoutSession.model";
import PaymentCustomersModel from "./PaymentCustomers.model";
import Contact from "./Contact.model";
import Expense from "./Expense.model";
import ExpenseTemplate from "./ExpenseTemplate.model";
import Project from "./Project.model";
import Task from "./Task.model";
import Comment from "./Comment.model";
import Wedding from "./Weddings.model";
import Counter from "./Counter.model";
import Membership from "./Membership.model";
import Interest from "./Interest.model";
import Addon from "./Addon.model";
import AppliedAddon from "./AppliedAddon.model";
import AppliedExpense from "./AppliedExpense.model";
import AppliedPlan from "./AppliedPlan.model";
import Deliverable from "./Deliverable.model";
import AppliedDeliverable from "./AppliedDeliverable.model";
import Notification from "./Notification.model";
import FilterPreset from "./FilterPreset.model";
import VerificationTokenModel from "./VerificationToken.model";
import Relationship from "./Relationship.model";
import EmailIntegration from "./EmailIntegration.model";
import IncomingEmail from "./IncomingEmail.model";
import AiEmailDraft from "./AiEmailDraft.model";
import AiContext from "./AiContext.model";
import ShootSession from "./ShootSession.model";
import WebhookEventModel from "./WebhookEvent.model";
import QueueJobHistory from "./QueueJobHistory.model";
import UserActivity from "./UserActivity.model";
import UserPreferences from "./UserPreferences.model";
import PwaLoginSessionModel from "./PwaLoginSession.model";
import AuditLog from "./AuditLog.model";
import { buildGeneratedModels } from "@moix197/db";
import { settings } from "@moix197/product";
import { serverSettings } from "@moix197/product/server";
import { basicConfigs } from "../config/configs";
import { assertPaymentParentNames, paymentParents } from "../../lib/productPayments";
import { buildFinishedModels, extendCoreModels, withWrittenModels } from "./productModels";
import { industryRegistry } from "../../industries/registry";
import type { Model } from "mongoose";
//import Usage from "./Usage";

const handWrittenModels = {
    books: BookModel,
    fileSystems: FileSystemModel,
    invites: InviteModel,
    invoices: InvoiceModel,
    plans: PlansModel,
    paymentMethods: PaymentMethodModel,
    payments: PaymentModel,
    subscriptions: SubscriptionModel,
    transactions: TransactionsModel,
    tenants: TenantMode,
    users: UserModel,
    userTenants: UserTenant,
    merchantAccounts: MerchantAccountsModel,
    checkoutSessions: CheckoutSessionModel,
    paymentCustomers: PaymentCustomersModel,
    contacts: Contact,
    expenses: Expense,
    expensesTemplate: ExpenseTemplate,
    projects: Project,
    tasks: Task,
    comments: Comment,
    weddings: Wedding,
    counters: Counter,
    memberships: Membership,
    interests: Interest,
    notifications: Notification,
    addons: Addon,
    applied_addons: AppliedAddon,
    applied_expenses: AppliedExpense,
    applied_plans: AppliedPlan,
    filterPresets: FilterPreset,
    verificationTokens: VerificationTokenModel,
    relationships: Relationship,
    deliverables: Deliverable,
    applied_deliverables: AppliedDeliverable,
    emailIntegrations: EmailIntegration,
    incomingEmails: IncomingEmail,
    aiEmailDrafts: AiEmailDraft,
    aiContexts: AiContext,
    shoot_sessions: ShootSession,
    webhookEvents: WebhookEventModel,
    queueJobHistory: QueueJobHistory,
    userActivity: UserActivity,
    userPreferences: UserPreferences,
    pwaLoginSessions: PwaLoginSessionModel,
    auditLogs: AuditLog,
    //usage: Usage,
};

// eslint-disable-next-line no-restricted-syntax -- mongoose models of different documents share no usable type
const anyModels = handWrittenModels as unknown as Record<string, Model<never>>;
assertPaymentParentNames(paymentParents, Object.values(anyModels).map((model) => model.modelName));
const productCategories = (settings.industries ?? []).flatMap((industry) => Object.keys(industry.categories));

const finishedModels = buildFinishedModels(serverSettings.finishedModels, { productCategories, coreModels: anyModels, counterModel: Counter, written: serverSettings.models });
const generatedSpecs = industryRegistry.generatedModelSpecs.filter(({ category }) => !Object.hasOwn(finishedModels, category));

// Registry entries' `generatedModels` (tenant-scoped, `@moix197/db`); empty for the shipped industries.
const basicModels = {
    ...handWrittenModels,
    ...extendCoreModels(anyModels, basicConfigs, settings.categoryChanges),
    ...finishedModels,
    ...buildGeneratedModels({
        specs: withWrittenModels(generatedSpecs, productCategories, serverSettings.models),
        existingModels: handWrittenModels,
        counterModel: Counter,
    }),
};

export { basicModels };
