"use client";

// Tenant picker for the billing operator page: search tenants by name, slug or
// id through the operator search route, then pick one. Callbacks only (the
// search I/O lives in useTenantSearch).
import { useState } from "react";
import { SolidButton } from "@moix197/base-ui";
import { Input } from "@moix197/base-ui/src/components/ui/input";
import { Label } from "@moix197/base-ui/src/components/ui/label";
import { uiStrings, useLocale } from "@moix197/i18n";
import { useTenantSearch } from "@/hooks/useBillingAdmin";
import { TENANT_QUERY_MAX_LENGTH, TENANT_SEARCH_MAX_RESULTS, normalizeTenantQuery, type TenantRow } from "@/lib/billingAdminData";

interface TenantPickerProps {
    tenant: TenantRow | null;
    onSelectTenant: (tenant: TenantRow) => void;
    onClear: () => void;
}

function SelectedTenant({ tenant, onClear }: { tenant: TenantRow; onClear: () => void }) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    return (
        <section aria-label={t.tenantSectionTitle[locale]} className="flex flex-wrap items-center gap-3">
            <span className="text-sm text-muted-foreground">{t.tenantSectionTitle[locale]}:</span>
            <span className="font-medium">{tenant.name}</span>
            <code className="rounded bg-muted px-2 py-1 text-sm">{tenant.slug}</code>
            <code className="rounded bg-muted px-2 py-1 text-xs">{tenant._id}</code>
            <SolidButton onClick={onClear}>{t.changeTenant[locale]}</SolidButton>
        </section>
    );
}

interface TenantResultsProps {
    query: string | null;
    onSelectTenant: (tenant: TenantRow) => void;
}

function TenantResults({ query, onSelectTenant }: TenantResultsProps) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const { tenants, loading, error } = useTenantSearch(query);
    if (query === null) return null;
    if (loading) return <p className="text-sm text-muted-foreground">{t.loadingData[locale]}</p>;
    if (error) return <p className="text-sm text-red-600">{t.tenantSearchError[locale]}</p>;
    if (!tenants?.length) return <p className="text-sm text-muted-foreground">{t.noTenantsFound[locale]}</p>;
    return (
        <div className="space-y-1">
            <ul className="max-h-72 divide-y overflow-auto rounded-md border">
                {tenants.map((row) => (
                    <li key={row._id} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm">
                        <span>
                            <span className="font-medium">{row.name}</span> · <code>{row.slug}</code> · {row.industry} ·{" "}
                            {row.status}
                        </span>
                        <SolidButton onClick={() => onSelectTenant(row)}>{t.selectTenant[locale]}</SolidButton>
                    </li>
                ))}
            </ul>
            {tenants.length >= TENANT_SEARCH_MAX_RESULTS && (
                <p className="text-xs text-muted-foreground">{t.tenantSearchCapped[locale]}</p>
            )}
        </div>
    );
}

export function TenantPicker({ tenant, onSelectTenant, onClear }: TenantPickerProps) {
    const { locale } = useLocale();
    const t = uiStrings.billingAdmin;
    const [input, setInput] = useState("");
    const [query, setQuery] = useState<string | null>(null);
    const [tooShort, setTooShort] = useState(false);

    if (tenant) return <SelectedTenant tenant={tenant} onClear={onClear} />;

    const search = () => {
        const q = normalizeTenantQuery(input);
        setTooShort(q === null);
        if (q !== null) setQuery(q);
    };

    return (
        <section aria-label={t.tenantSectionTitle[locale]} className="space-y-4">
            <p className="text-sm text-muted-foreground">{t.pickTenantHint[locale]}</p>
            <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    search();
                }}
            >
                <div className="min-w-64 flex-1 space-y-1">
                    <Label htmlFor="billing-tenant-search">{t.tenantSearchLabel[locale]}</Label>
                    <Input
                        id="billing-tenant-search"
                        value={input}
                        maxLength={TENANT_QUERY_MAX_LENGTH}
                        placeholder={t.tenantSearchPlaceholder[locale]}
                        aria-invalid={tooShort}
                        onChange={(e) => setInput(e.target.value)}
                    />
                    {tooShort && <p className="text-sm text-red-600">{t.tenantSearchTooShort[locale]}</p>}
                </div>
                <SolidButton type="submit">{t.searchTenants[locale]}</SolidButton>
            </form>
            <TenantResults query={query} onSelectTenant={onSelectTenant} />
        </section>
    );
}
