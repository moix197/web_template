"use client";

// Tenant picker for the billing operator page: paste a tenant id, or pick one
// from the recent platform subscriptions (the only tenant-linked list the
// operator can read; there is no tenant search route). Callbacks only.
import { useState } from "react";
import { SolidButton } from "@moix197/base-ui";
import { Input } from "@moix197/base-ui/src/components/ui/input";
import { Label } from "@moix197/base-ui/src/components/ui/label";
import { uiStrings, useLocale } from "@moix197/i18n";
import { filterSubscriptions, parseTenantId, type SubscriptionRow } from "@/lib/billingAdminData";

interface TenantPickerProps {
    tenantId: string | null;
    recentSubscriptions: SubscriptionRow[] | null;
    onSelectTenant: (tenantId: string) => void;
    onClear: () => void;
}

export function TenantPicker({ tenantId, recentSubscriptions, onSelectTenant, onClear }: TenantPickerProps) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const [idInput, setIdInput] = useState("");
    const [query, setQuery] = useState("");
    const parsedId = parseTenantId(idInput);
    const showInvalid = idInput.trim() !== "" && !parsedId;

    if (tenantId) {
        return (
            <section aria-label={t.tenantSectionTitle[locale]} className="flex flex-wrap items-center gap-3">
                <span className="text-sm text-muted-foreground">{t.tenantSectionTitle[locale]}:</span>
                <code className="rounded bg-muted px-2 py-1 text-sm">{tenantId}</code>
                <SolidButton onClick={onClear}>{t.changeTenant[locale]}</SolidButton>
            </section>
        );
    }

    const rows = filterSubscriptions(recentSubscriptions ?? [], query).filter((r) => r.parent_id);
    return (
        <section aria-label={t.tenantSectionTitle[locale]} className="space-y-4">
            <p className="text-sm text-muted-foreground">{t.pickTenantHint[locale]}</p>
            <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-64 flex-1 space-y-1">
                    <Label htmlFor="billing-tenant-id">{t.tenantIdLabel[locale]}</Label>
                    <Input
                        id="billing-tenant-id"
                        value={idInput}
                        placeholder={t.tenantIdPlaceholder[locale]}
                        aria-invalid={showInvalid}
                        onChange={(e) => setIdInput(e.target.value)}
                    />
                    {showInvalid && <p className="text-sm text-red-600">{t.tenantIdInvalid[locale]}</p>}
                </div>
                <SolidButton disabled={!parsedId} onClick={() => {
                        if (parsedId) onSelectTenant(parsedId);
                    }}>
                    {t.selectTenant[locale]}
                </SolidButton>
            </div>
            <div className="space-y-1">
                <Label htmlFor="billing-recent-filter">{t.recentSubscriptions[locale]}</Label>
                <Input
                    id="billing-recent-filter"
                    value={query}
                    placeholder={t.searchSubscriptions[locale]}
                    onChange={(e) => setQuery(e.target.value)}
                />
            </div>
            <ul className="max-h-64 divide-y overflow-auto rounded-md border">
                {rows.map((row) => (
                    <li key={row._id} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
                        <span>
                            {row.planName ?? "-"} · {row.status} · <code>{row.parent_id}</code>
                        </span>
                        <SolidButton onClick={() => {
                                if (row.parent_id) onSelectTenant(row.parent_id);
                            }}>
                            {t.selectTenant[locale]}
                        </SolidButton>
                    </li>
                ))}
                {rows.length === 0 && (
                    <li className="p-3 text-sm text-muted-foreground">
                        {recentSubscriptions === null ? t.loadingData[locale] : t.noSubscriptions[locale]}
                    </li>
                )}
            </ul>
        </section>
    );
}
