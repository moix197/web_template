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

const basicModels = {
	books: BookModel,
	fileSystem: FileSystemModel,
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
};

export { basicModels };
