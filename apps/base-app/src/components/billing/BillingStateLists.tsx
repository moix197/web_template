"use client";

// Current billing state of the selected tenant: its platform subscriptions and
// the recent platform invoices. Selecting a row picks the target of an action.
// Callbacks only.
import { useState } from "react";
import { SolidButton } from "@moix197/base-ui";
import { Input } from "@moix197/base-ui/src/components/ui/input";
import { uiStrings, useLocale } from "@moix197/i18n";
import {
    filterInvoices,
    type InvoiceRow,
    type SubscriptionRow,
} from "@/lib/billingAdminData";

function formatMoney(amount: number | undefined, currency: string | undefined): string {
    if (amount === undefined || amount === null) return "-";
    return `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${currency ?? ""}`.trim();
}

function formatDate(value: string | null | undefined, locale: string): string {
    if (!value) return "-";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString(locale);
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
                            <th className="p-2">{t.colInterval[locale]}</th>
                            <th className="p-2">{t.colCancelAt[locale]}</th>
                            <th className="p-2" />
                        </tr>
                    </thead>
                    <tbody>
                        {(rows ?? []).map((row) => (
                            <tr key={row._id} className={row._id === selectedId ? "bg-blue-50 dark:bg-blue-950" : ""}>
                                <td className="p-2">{row.planName ?? "-"}</td>
                                <td className="p-2">{row.status}</td>
                                <td className="p-2">{formatMoney(row.price, row.currency)}</td>
                                <td className="p-2">{row.interval ?? "-"}</td>
                                <td className="p-2">{formatDate(row.cancelAt, locale)}</td>
                                <td className="p-2">
                                    <SolidButton onClick={() => onSelect(row)}>
                                        {row._id === selectedId ? t.selected[locale] : t.select[locale]}
                                    </SolidButton>
                                </td>
                            </tr>
                        ))}
                        {rows !== null && rows.length === 0 && (
                            <tr>
                                <td className="p-3 text-muted-foreground" colSpan={6}>
                                    {t.noSubscriptions[locale]}
                                </td>
                            </tr>
                        )}
                        {rows === null && (
                            <tr>
                                <td className="p-3 text-muted-foreground" colSpan={6}>
                                    {t.loadingData[locale]}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </section>
    );
}

interface InvoiceListProps {
    rows: InvoiceRow[] | null;
    selectedId: string | null;
    onSelect: (row: InvoiceRow) => void;
}

export function InvoiceList({ rows, selectedId, onSelect }: InvoiceListProps) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const [query, setQuery] = useState("");
    const visible = filterInvoices(rows ?? [], query);
    return (
        <section aria-label={t.invoicesTitle[locale]} className="space-y-2">
            <h3 className="text-lg font-medium">{t.invoicesTitle[locale]}</h3>
            <p className="text-sm text-muted-foreground">{t.invoicesHint[locale]}</p>
            <Input
                aria-label={t.filterInvoices[locale]}
                placeholder={t.filterInvoices[locale]}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
            />
            <div className="max-h-96 overflow-auto rounded-md border">
                <table className="w-full text-left text-sm">
                    <thead className="sticky top-0 bg-muted">
                        <tr>
                            <th className="p-2">{t.colInvoice[locale]}</th>
                            <th className="p-2">{t.colCustomer[locale]}</th>
                            <th className="p-2">{t.colAmount[locale]}</th>
                            <th className="p-2">{t.colStatus[locale]}</th>
                            <th className="p-2">{t.colProvider[locale]}</th>
                            <th className="p-2">{t.colCreated[locale]}</th>
                            <th className="p-2" />
                        </tr>
                    </thead>
                    <tbody>
                        {visible.map((row) => (
                            <tr key={row._id} className={row._id === selectedId ? "bg-blue-50 dark:bg-blue-950" : ""}>
                                <td className="p-2">{row.seqId ?? "-"}</td>
                                <td className="p-2">
                                    {row.billToName ?? "-"}
                                    <div className="text-xs text-muted-foreground">{row.billToEmail}</div>
                                </td>
                                <td className="p-2">{formatMoney(row.amountDue, row.currency)}</td>
                                <td className="p-2">{row.status}</td>
                                <td className="p-2">{row.provider ?? "-"}</td>
                                <td className="p-2">{formatDate(row.createdAt, locale)}</td>
                                <td className="p-2">
                                    <SolidButton onClick={() => onSelect(row)}>
                                        {row._id === selectedId ? t.selected[locale] : t.select[locale]}
                                    </SolidButton>
                                </td>
                            </tr>
                        ))}
                        {rows !== null && visible.length === 0 && (
                            <tr>
                                <td className="p-3 text-muted-foreground" colSpan={7}>
                                    {t.noInvoices[locale]}
                                </td>
                            </tr>
                        )}
                        {rows === null && (
                            <tr>
                                <td className="p-3 text-muted-foreground" colSpan={7}>
                                    {t.loadingData[locale]}
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </section>
    );
}
