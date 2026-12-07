"use client";

// Recent audit records of the selected tenant (read-only). Callbacks only.
import { SolidButton } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { AuditLogRow } from "@/lib/billingAdminData";

interface AuditLogListProps {
    hasTenant: boolean;
    rows: AuditLogRow[];
    hasMore: boolean;
    loading: boolean;
    error: boolean;
    onRefresh: () => void;
}

export function AuditLogList({ hasTenant, rows, hasMore, loading, error, onRefresh }: AuditLogListProps) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    return (
        <section aria-label={t.auditTitle[locale]} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
                <h3 className="text-lg font-medium">{t.auditTitle[locale]}</h3>
                {hasTenant && <SolidButton onClick={onRefresh}>{t.refresh[locale]}</SolidButton>}
            </div>
            {!hasTenant && <p className="text-sm text-muted-foreground">{t.auditNoTenant[locale]}</p>}
            {hasTenant && loading && <p className="text-sm text-muted-foreground">{t.loadingData[locale]}</p>}
            {hasTenant && !loading && error && <p className="text-sm text-red-600">{t.auditError[locale]}</p>}
            {hasTenant && !loading && !error && rows.length === 0 && (
                <p className="text-sm text-muted-foreground">{t.auditEmpty[locale]}</p>
            )}
            {rows.length > 0 && (
                <div className="overflow-x-auto rounded-md border">
                    <table className="w-full text-left text-sm">
                        <thead className="bg-muted">
                            <tr>
                                <th className="p-2">{t.colWhen[locale]}</th>
                                <th className="p-2">{t.colAction[locale]}</th>
                                <th className="p-2">{t.colTarget[locale]}</th>
                                <th className="p-2">{t.colReason[locale]}</th>
                            </tr>
                        </thead>
                        <tbody>
                            {rows.map((row) => (
                                <tr key={row._id}>
                                    <td className="p-2">
                                        {row.createdAt ? new Date(row.createdAt).toLocaleString(locale) : "-"}
                                    </td>
                                    <td className="p-2">
                                        <code>{row.action}</code>
                                    </td>
                                    <td className="p-2">
                                        {row.targetModel} <code>{row.targetId}</code>
                                    </td>
                                    <td className="p-2">{row.reason}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}
            {hasMore && <p className="text-xs text-muted-foreground">{t.auditMore[locale]}</p>}
        </section>
    );
}
