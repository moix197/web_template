"use client";
import { BasicForm, requireCreateFields } from "@moix197/forms";
import React, { useContext, useEffect, useMemo, useState } from "react";
import { getCall, postCall } from "@moix197/base-ui";
import { useNotificationActions } from "@moix197/notifications";
import { DashboardDataContext } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { useUserSessionData } from "@moix197/auth";
import { useRouter } from "next/navigation";
import { uiStrings, useLocale, interpolate, SUPPORTED_LOCALES } from "@moix197/i18n";
import {
    detectBrowserLanguage,
    detectBrowserTimezone,
    isRecord,
    TENANT_TIMEZONES,
    type LocalizedText,
} from "@moix197/helpers";
import type { OperatorIndustryOption } from "@/industries/industryOptions";

const OPERATOR_ENDPOINT = "/api/admin/workspaces";

type FormField = { readonly name: string; readonly options?: unknown };

/** `label (hidden)` in every locale, for internal industries. */
function withHiddenSuffix(name: LocalizedText): LocalizedText {
    const suffix = uiStrings.workspace.hiddenIndustrySuffix;
    return { en: `${name.en} ${suffix.en}`, es: `${name.es} ${suffix.es}` };
}

function toSelectOptions(industries: readonly OperatorIndustryOption[]) {
    return industries.map((option) => ({
        value: option.value,
        name: option.visibility === "internal" ? withHiddenSuffix(option.name) : option.name,
    }));
}

/** The create form fields with the industry select replaced by the operator options. */
function withIndustryOptions<T extends FormField>(fields: readonly T[], industries: readonly OperatorIndustryOption[]): T[] {
    const options = toSelectOptions(industries);
    return fields.map((field) => (field.name === "industry" ? { ...field, options } : field));
}

/**
 * The system owner's industry list (internal industries included). Null for
 * everyone else and on any error, so the page falls back to the public form.
 * Authorization is server-side; this only picks the form.
 */
function useOperatorIndustries(isSystemOwner: boolean): OperatorIndustryOption[] | null {
    const [industries, setIndustries] = useState<OperatorIndustryOption[] | null>(null);
    useEffect(() => {
        if (!isSystemOwner) return;
        let cancelled = false;
        void getCall(OPERATOR_ENDPOINT).then((result: unknown) => {
            if (cancelled || !isRecord(result) || result.err || !Array.isArray(result.industries)) return;
            setIndustries(result.industries);
        });
        return () => {
            cancelled = true;
        };
    }, [isSystemOwner]);
    return industries;
}

function NewTenantPage() {
    const category = "tenants";
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const { getAllItems, config } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const { session } = useUserSessionData();
    const router = useRouter();
    const operatorIndustries = useOperatorIndustries(session?.user?.role === "owner");

    const browserDefaults = useMemo(
        () => ({
            language: detectBrowserLanguage(
                globalThis.navigator?.languages,
                SUPPORTED_LOCALES,
            ),
            timezone: detectBrowserTimezone(TENANT_TIMEZONES),
        }),
        [],
    );

    async function createNew(formItem: object) {
        const result = operatorIndustries
            ? await postCall(OPERATOR_ENDPOINT, { data: formItem })
            : await postCall("/api/create", {
                  category,
                  activeTenant: activeTenant || null,
                  data: formItem,
              });
        showNotification(result);
        if (!result.err) {
            await getAllItems("tenants");
            router.push(`/dashboard/${result?.value?.slug}`);
        }

        return result;
    }

    const createFields = config[category]?.forms?.["create"]?.values;
    const formValues = operatorIndustries && Array.isArray(createFields)
        ? withIndustryOptions(createFields, operatorIndustries)
        : createFields;

    return (
        <div>
            {config[category]?.forms && (
                <main className="flex-1  p-6 ">
                    <BasicForm
                        // Remount when the operator options arrive so the select picks them up.
                        key={operatorIndustries ? "operator" : "public"}
                        formValues={requireCreateFields(formValues)}
                        title={interpolate(uiStrings.common.newPrefix[locale], { singularName: config[category]?.data?.singularName ?? "" })}
                        btnText={"Create"}
                        operationType="create"
                        existingValues={browserDefaults}
                        config={config}
                        cb={async (item) => {
                            return await createNew(item);
                        }}
                    ></BasicForm>
                </main>
            )}
        </div>
    );
}

export default NewTenantPage;
