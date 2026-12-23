"use client";

// Current platform billing of the selected tenant: its subscriptions and a
// page of its platform invoices (newest first). Selecting a row picks the
// target of an action. Callbacks only.
import { SolidButton } from "@moix197/base-ui";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";
import type { InvoiceRow, SubscriptionRow } from "@/lib/billingAdminData";

function formatMoney(amount: number | null, currency: string | null): string {
    if (amount === null) return "-";
    return `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency ?? ""}`.trim();
}

function formatDate(value: string | null, locale: string): string {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleDateString(locale);
}

const ROW_SELECTED = "bg-blue-50 dark:bg-blue-950";

function StatusRows({ rows, colSpan, empty }: { rows: unknown[] | null; colSpan: number; empty: string }) {
    const { locale } = useLocale();
    if (rows !== null && rows.length > 0) return null;
    return (
        <tr>
            <td className="p-3 text-muted-foreground" colSpan={colSpan}>
                {rows === null ? uiStrings.billingAdmin.loadingData[locale] : empty}
            </td>
        </tr>
    );
}

function SubscriptionMarkers({ row }: { row: SubscriptionRow }) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    return (
        <>
            {row.comp && (
                <div className="text-xs text-amber-700 dark:text-amber-400">
                    {interpolate(t.compUntil[locale], { date: formatDate(row.comp.until, locale) })}
                </div>
            )}
            {row.trialEndsAt && (
                <div className="text-xs text-muted-foreground">
                    {interpolate(t.trialUntil[locale], { date: formatDate(row.trialEndsAt, locale) })}
                </div>
            )}
        </>
    );
}

/** The provider and whether its subscription id is stored; the id itself never leaves the server. */
function ProviderCell({ row }: { row: SubscriptionRow }) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    return (
        <>
            {row.provider ?? "-"}
            {row.providerIdState === "missing" && (
                <div className="text-xs font-medium text-red-700 dark:text-red-400">{t.providerIdMissing[locale]}</div>
            )}
            {row.providerCancelFailing && (
                <div className="text-xs font-medium text-red-700 dark:text-red-400">{t.providerCancelFailing[locale]}</div>
            )}
        </>
    );
}

interface SubscriptionListProps {
    rows: SubscriptionRow[] | null;
    selectedId: string | null;
    onSelect: (row: SubscriptionRow) => void;
}

export function SubscriptionList({ rows, selectedId, onSelect }: SubscriptionListProps) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    return (
        <section aria-label={t.subscriptionsTitle[locale]} className="space-y-2">
            <h3 className="text-lg font-medium">{t.subscriptionsTitle[locale]}</h3>
            <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-left text-sm">
                    <thead className="bg-muted">
                        <tr>
                            <th className="p-2">{t.colPlan[locale]}</th>
                            <th className="p-2">{t.colStatus[locale]}</th>
                            <th className="p-2">{t.colPrice[locale]}</th>
                            <th className="p-2">{t.colPeriodEnd[locale]}</th>
                            <th className="p-2">{t.colCancelAt[locale]}</th>
                            <th className="p-2">{t.colProviderRef[locale]}</th>
                            <th className="p-2" />
                        </tr>
                    </thead>
                    <tbody>
                        {(rows ?? []).map((row) => (
                            <tr key={row._id} className={row._id === selectedId ? ROW_SELECTED : ""}>
                                <td className="p-2">{row.planName ?? "-"}</td>
                                <td className="p-2">
                                    {row.status}
                                    <SubscriptionMarkers row={row} />
                                </td>
                                <td className="p-2">
                                    {formatMoney(row.price, row.currency)}
                                    {row.interval && <span className="text-muted-foreground"> / {row.interval}</span>}
                                </td>
                                <td className="p-2">{formatDate(row.currentPeriodEnd, locale)}</td>
                                <td className="p-2">{formatDate(row.cancelAt, locale)}</td>
                                <td className="p-2">
                                    <ProviderCell row={row} />
                                </td>
                                <td className="p-2">
                                    <SolidButton onClick={() => onSelect(row)}>
                                        {row._id === selectedId ? t.selected[locale] : t.select[locale]}
                                    </SolidButton>
                                </td>
                            </tr>
                        ))}
                        <StatusRows rows={rows} colSpan={7} empty={t.noSubscriptions[locale]} />
                    </tbody>
                </table>
            </div>
        </section>
    );
}

interface InvoiceListProps {
    rows: InvoiceRow[] | null;
    selectedId: string | null;
    offset: number;
    pageSize: number;
    hasMore: boolean;
    onSelect: (row: InvoiceRow) => void;
    onPage: (offset: number) => void;
}

function InvoiceRowView({ row, selected, onSelect }: { row: InvoiceRow; selected: boolean; onSelect: () => void }) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const period = row.periodStart ? `${formatDate(row.periodStart, locale)} - ${formatDate(row.periodEnd, locale)}` : "-";
    return (
        <tr className={selected ? ROW_SELECTED : ""}>
            <td className="p-2">{row.seqId ?? "-"}</td>
            <td className="p-2">{row.status}</td>
            <td className="p-2">{formatMoney(row.amountDue, row.currency)}</td>
            <td className="p-2">{row.kind ?? "-"}</td>
            <td className="p-2">{period}</td>
            <td className="p-2">{row.subscriptionId ? <code className="text-xs">{row.subscriptionId}</code> : "-"}</td>
            <td className="p-2">{formatDate(row.paidAt, locale)}</td>
            <td className="p-2">{formatDate(row.refundedAt, locale)}</td>
            <td className="p-2">{formatDate(row.createdAt, locale)}</td>
            <td className="p-2">
                <SolidButton onClick={onSelect}>{selected ? t.selected[locale] : t.select[locale]}</SolidButton>
            </td>
        </tr>
    );
}

export function InvoiceList({ rows, selectedId, offset, pageSize, hasMore, onSelect, onPage }: InvoiceListProps) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const headers = [t.colInvoice, t.colStatus, t.colAmount, t.colKind, t.colPeriod, t.colSubscription, t.colPaidAt, t.colRefundedAt, t.colCreated];
    return (
        <section aria-label={t.invoicesTitle[locale]} className="space-y-2">
            <h3 className="text-lg font-medium">{t.invoicesTitle[locale]}</h3>
            <p className="text-sm text-muted-foreground">{t.invoicesHint[locale]}</p>
            <div className="max-h-96 overflow-auto rounded-md border">
                <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-muted">
                        <tr>
                            {headers.map((h) => (
                                <th key={h.en} className="p-2">
                                    {h[locale]}
                                </th>
                            ))}
                            <th className="p-2" />
                        </tr>
                    </thead>
                    <tbody>
                        {(rows ?? []).map((row) => (
                            <InvoiceRowView key={row._id} row={row} selected={row._id === selectedId} onSelect={() => onSelect(row)} />
                        ))}
                        <StatusRows rows={rows} colSpan={10} empty={t.noInvoices[locale]} />
                    </tbody>
                </table>
            </div>
            <div className="flex gap-2">
                <SolidButton disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - pageSize))}>
                    {t.previousPage[locale]}
                </SolidButton>
                <SolidButton disabled={!hasMore} onClick={() => onPage(offset + pageSize)}>
                    {t.nextPage[locale]}
                </SolidButton>
            </div>
        </section>
    );
}
