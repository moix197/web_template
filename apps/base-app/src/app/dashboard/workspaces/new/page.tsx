"use client";
import { BasicForm, requireCreateFields } from "@moix197/forms";
import React, { useContext, useEffect, useMemo, useState } from "react";
import { getCall, postCall } from "@moix197/base-ui";
import {
    notificationFromResponse,
    useNotificationActions,
} from "@moix197/notifications";
import { DashboardDataContext, toAutoSaveResult } from "@moix197/dashboard";
import { useTenantData } from "@moix197/workspaces";
import { useUserSessionData } from "@moix197/auth";
import { useRouter } from "next/navigation";
import { uiStrings, useLocale, interpolate, translateString, SUPPORTED_LOCALES } from "@moix197/i18n";
import {
    detectBrowserLanguage,
    detectBrowserTimezone,
    isRecord,
    readProperty,
    readPropertyStrict,
    TENANT_TIMEZONES,
    type LocalizedText,
} from "@moix197/helpers";
import type { IndustryOption, OperatorIndustryOption } from "@/industries/industryOptions";

const OPERATOR_ENDPOINT = "/api/admin/workspaces";
const PUBLIC_ENDPOINT = "/api/workspaceIndustries";

type FormField = { readonly name: string; readonly options?: unknown };
type ServedIndustry = IndustryOption & { readonly visibility?: OperatorIndustryOption["visibility"] };

/**
 * The industry select as the server computes it (ENABLED_INDUSTRIES is
 * server-only). `operator`: the system owner's list, which posts to
 * `/api/admin/workspaces`. `fallback`: both calls failed, keep the config's
 * own select (and `/api/create`), as before.
 */
type IndustryOptionsState =
    | { readonly status: "loading" }
    | { readonly status: "fallback" }
    | { readonly status: "served"; readonly operator: boolean; readonly industries: readonly ServedIndustry[] };

/** `label (hidden)` in every locale, for internal industries. */
function withHiddenSuffix(name: LocalizedText): LocalizedText {
    const suffix = uiStrings.workspace.hiddenIndustrySuffix;
    return { en: `${name.en} ${suffix.en}`, es: `${name.es} ${suffix.es}` };
}

/** Select options with names resolved to `locale`, like the rest of the (locale-resolved) config. */
function toSelectOptions(industries: readonly ServedIndustry[], locale: string) {
    return industries.map((option) => ({
        value: option.value,
        name: translateString(option.visibility === "internal" ? withHiddenSuffix(option.name) : option.name, locale),
    }));
}

/** The create form fields with the industry select (and its default) replaced by the served options. */
function withIndustryOptions<T extends FormField>(fields: readonly T[], industries: readonly ServedIndustry[], locale: string): T[] {
    const options = toSelectOptions(industries, locale);
    return fields.map((field) =>
        field.name === "industry" ? { ...field, options, defaultValue: options[0]?.value } : field,
    );
}

async function fetchIndustries(url: string): Promise<ServedIndustry[] | null> {
    const result: unknown = await getCall(url);
    if (!isRecord(result) || result.err || !Array.isArray(result.industries)) return null;
    return result.industries;
}

/** The system owner tries the operator list first; anyone else (or on its error) gets the public one. */
async function loadIndustryOptions(isSystemOwner: boolean): Promise<IndustryOptionsState> {
    const operatorList = isSystemOwner ? await fetchIndustries(OPERATOR_ENDPOINT) : null;
    if (operatorList) return { status: "served", operator: true, industries: operatorList };
    const publicList = await fetchIndustries(PUBLIC_ENDPOINT);
    return publicList ? { status: "served", operator: false, industries: publicList } : { status: "fallback" };
}

/** Authorization is server-side; this only picks the form. */
function useIndustryOptions(isSystemOwner: boolean): IndustryOptionsState {
    const [state, setState] = useState<IndustryOptionsState>({ status: "loading" });
    useEffect(() => {
        let cancelled = false;
        void loadIndustryOptions(isSystemOwner).then((next) => {
            if (!cancelled) setState(next);
        });
        return () => {
            cancelled = true;
        };
    }, [isSystemOwner]);
    return state;
}

function NewTenantPage() {
    const category = "tenants";
    const { locale } = useLocale();
    const { showNotification } = useNotificationActions();
    const { getAllItems, config } = useContext(DashboardDataContext);
    const { activeTenant } = useTenantData();
    const { session } = useUserSessionData();
    const router = useRouter();
    const industryOptions = useIndustryOptions(session?.user?.role === "owner");
    const isOperatorForm = industryOptions.status === "served" && industryOptions.operator;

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
        const result = isOperatorForm
            ? await postCall(OPERATOR_ENDPOINT, { data: formItem })
            : await postCall("/api/create", {
                  category,
                  activeTenant: activeTenant || null,
                  data: formItem,
              });
        showNotification(notificationFromResponse(result));
        if (!readPropertyStrict(result, "err")) {
            await getAllItems("tenants");
            router.push(
                `/dashboard/${readProperty(readProperty(result, "value"), "slug")}`,
            );
        }

        return toAutoSaveResult(result);
    }

    const createFields = config[category]?.forms?.["create"]?.values;
    const formValues = industryOptions.status === "served" && Array.isArray(createFields)
        ? withIndustryOptions(createFields, industryOptions.industries, locale)
        : createFields;

    return (
        <div>
            {config[category]?.forms && industryOptions.status !== "loading" && (
                <main className="flex-1  p-6 ">
                    <BasicForm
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
