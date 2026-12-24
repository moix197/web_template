"use client";

import { useState } from "react";
import {
    SolidButton,
    postCall,
    Modal,
    ModalHeader,
    ModalBody,
} from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import { FaPlus } from "@react-icons/all-files/fa/FaPlus";
import { GeneralTab, toAutoSaveResult } from "@moix197/dashboard";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import type { DataRecord } from "@moix197/helpers";
import { isRecord, readProperty, readPropertyStrict } from "@moix197/helpers";
import type { UpdateCbOptions } from "@moix197/dashboard";
import type {
    FormsConfigMap,
    LegacyEmptyCreateForm,
    OptionRow,
    ResolvedFieldDef,
} from "../types";

/**
 * The field list of a create form (a category's `forms.create.values`, see
 * `CreateFormValues`). `hasSepareteActivationToggle` and `activationList`
 * are read off it as properties but never exist on a plain field array
 * (always undefined at runtime).
 */
type FormModalItemValues =
    | (readonly ResolvedFieldDef[] & {
          readonly hasSepareteActivationToggle?: boolean;
          readonly activationList?: unknown[];
      })
    | LegacyEmptyCreateForm["values"];

export interface FormModalProps {
    itemValues: FormModalItemValues | undefined;
    category?: string;
    sectionTitle?: string;
    cb?: (newItem: unknown) => unknown;
    itemName?: string;
    // NEW: Controlled mode props
    show?: boolean;
    onClose?: () => void;
    activeTenant?: object | null;
    autoCreate?: boolean;
    onItemCreated?: (item: OptionRow) => void;
    size?:
        | "sm"
        | "md"
        | "lg"
        | "xl"
        | "2xl"
        | "3xl"
        | "4xl"
        | "5xl"
        | "6xl"
        | "7xl";
    hideHeader?: boolean;
    config?: FormsConfigMap;
    activeTenantId?: string;
}

function FormModal({
    itemValues,
    category,
    cb,
    itemName,
    sectionTitle,
    show,
    onClose,
    activeTenant,
    autoCreate = false,
    onItemCreated,
    size = "xl",
    hideHeader = false,
    config,
    activeTenantId,
}: FormModalProps) {
    const { showNotification } = useNotificationActions();
    const [internalShow, setInternalShow] = useState(false);
    const [isCreating, setIsCreating] = useState(false);
    const { locale } = useLocale();
    const addLabel = `${uiStrings.common.add[locale]} ${itemName}`;
    // The quirk's array method has neither property (both read `undefined`).
    const fieldListProps = typeof itemValues === "function" ? undefined : itemValues;

    // Controlled mode: use external show prop
    // Uncontrolled mode: use internal state
    const isOpen = show !== undefined ? show : internalShow;

    const handleClose = () => {
        if (onClose) {
            onClose(); // Controlled: notify parent
        } else {
            setInternalShow(false); // Uncontrolled: manage own state
        }
    };

    const handleOpen = () => {
        if (show === undefined) {
            setInternalShow(true); // Only for uncontrolled mode
        }
    };

    async function handleFormSubmit(formData: UpdateCbOptions | DataRecord) {
        // GeneralTab wraps form fields in UpdateCbOptions { data, category, itemId } — unwrap here
        const rawData = readProperty(formData, "data") ?? formData;

        // If autoCreate enabled, call /api/create
        if (autoCreate && category && activeTenant) {
            setIsCreating(true);

            const result = await postCall("/api/create", {
                category,
                activeTenant,
                data: rawData,
            });

            showNotification(notificationFromResponse(result));

            // Strict read: a null body throws here, as before.
            const created = readProperty(result, "value");
            if (!readPropertyStrict(result, "err") && isRecord(created)) {
                // Return created item to parent
                onItemCreated?.(created);

                // Close modal on success
                handleClose();
            }

            setIsCreating(false);
            return toAutoSaveResult(result);
        }

        // Fallback: use custom callback (existing behavior)
        if (cb) {
            const result = await cb(rawData);
            return toAutoSaveResult(result);
        }
        return undefined;
    }

    return (
        <div className="w-full">
            {/* Show header section with title and small button (default) */}
            {!hideHeader && (
                <div className="w-full flex justify-between items-center">
                    {/*<h4 className="text-md font-medium text-secondary uppercase">
                        {sectionTitle}{" "}
                    </h4> */}
                    <SolidButton
                        className="md:w-auto group h-9 px-2"
                        onClick={handleOpen}
                        popoverText={addLabel}
                        aria-label={addLabel}
                    >
                        <span className="flex justify-center items-center">
                            <FaPlus className="w-5 h-5 inline-block group-hover:animate-wiggle" />
                        </span>
                    </SolidButton>
                </div>
            )}

            {/* Show just full-width button when hideHeader=true AND uncontrolled */}
            {hideHeader && show === undefined && (
                <button
                    onClick={(e) => {
                        e.stopPropagation();
                        handleOpen();
                    }}
                    className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-blue-700 hover:bg-blue-600 text-white rounded-lg transition-colors"
                >
                    <FaPlus className="h-4 w-4" />
                    <span>{uiStrings.creation.createNew[locale]} {itemName}</span>
                </button>
            )}

            <Modal
                show={isOpen}
                dismissible
                onClose={handleClose}
                size={size}
            >
                <ModalHeader className="uppercase">
                    {sectionTitle || `${uiStrings.creation.create[locale]} ${itemName}`}
                </ModalHeader>
                <ModalBody>
                    {itemValues && (
                        <GeneralTab
                            formValues={itemValues}
                            resetFormOnSubmit={true}
                            activationToggle={Boolean(
                                fieldListProps?.hasSepareteActivationToggle,
                            )}
                            isCollapsible={false}
                            activationList={fieldListProps?.activationList ?? []}
                            category={category}
                            btnText={autoCreate ? uiStrings.creation.create[locale] : uiStrings.common.add[locale]}
                            operationType="create"
                            updateCb={handleFormSubmit}
                            config={config}
                            activeTenantId={activeTenantId}
                        />
                    )}
                </ModalBody>
            </Modal>
        </div>
    );
}

export default FormModal;
