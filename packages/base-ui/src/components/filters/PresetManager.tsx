"use client";

import { useState, useEffect } from "react";
import { FaBookmark } from "@react-icons/all-files/fa/FaBookmark";
import { FaStar } from "@react-icons/all-files/fa/FaStar";
import { FaTrash } from "@react-icons/all-files/fa/FaTrash";
import { FaEdit } from "@react-icons/all-files/fa/FaEdit";
import { Modal, ModalBody, ModalHeader, ModalFooter } from "../modals/Modal";
import { Label } from "../forms/Label";
import { Input } from "../forms/Input";
import { Checkbox } from "../forms/Checkbox";
import { GenericDropdown } from "../dropdowns/GenericDropdown";
import { postCall } from "../../utils/helpers";
import { buildDeletePresetBody } from "./presetRequests";
import { useDashboardData } from "@moix197/dashboard";
import {
    useNotificationActions,
    notificationFromResponse,
} from "@moix197/notifications";
import { SolidButton } from "../buttons/GeneralButtons";
import { setLocalStorage, getLocalStorage } from "@moix197/helpers";
import type { DataRecord } from "@moix197/helpers";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";

export interface FilterPreset {
    _id: string;
    name: string;
    filters: DataRecord;
    sortField?: string;
    sortOrder?: string;
    isDefault: boolean;
    category: string;
}

/** Applied filters as the manager lists them (URL-derived, printed as text). */
export type CurrentFilters = Record<string, React.ReactNode>;

interface PresetManagerProps {
    category: string;
    currentFilters: CurrentFilters;
    currentSort: { field: string; order: "asc" | "desc" };
    onLoadPreset: (preset: FilterPreset) => void;
    userTenantId: string | undefined;
    activeTenant: DataRecord | null | undefined; // Tenant context for API calls
    className?: string;
}

function PresetManager({
    category,
    currentFilters,
    currentSort,
    onLoadPreset,
    userTenantId,
    activeTenant,
    className = "",
}: PresetManagerProps) {
    const [presets, setPresets] = useState<FilterPreset[]>([]);
    const [showSaveModal, setShowSaveModal] = useState(false);
    const [showEditModal, setShowEditModal] = useState(false);
    const [editingPreset, setEditingPreset] = useState<FilterPreset | null>(
        null
    );
    const [presetName, setPresetName] = useState("");
    const [setAsDefault, setSetAsDefault] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const { showNotification } = useNotificationActions();
    const { locale } = useLocale();

    // Load presets for this category (filtered by userTenantId and category)
    const { optimisticUpdate } = useDashboardData("filterPresets", setPresets, false, null, {
        userTenantId,
        category,
    });

    // Cache presets to localStorage for quick nav button loading
    useEffect(() => {
        if (!presets || !Array.isArray(presets) || presets.length === 0) return;

        presets.forEach((preset: FilterPreset) => {
            const cacheKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_preset_${preset._id}`;
            setLocalStorage(cacheKey, {
                _id: preset._id,
                name: preset.name,
                filters: preset.filters,
                sortField: preset.sortField,
                sortOrder: preset.sortOrder,
                isDefault: preset.isDefault,
            });

            // Update default preset pointer if this preset is marked as default
            if (preset.isDefault) {
                const defaultPresetKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_defaultPreset`;
                setLocalStorage(defaultPresetKey, preset._id);
            }
        });
    }, [presets, activeTenant, userTenantId, category]);

    const handleSavePreset = async () => {
        if (!presetName.trim()) {
            showNotification({
                err: true,
                message: uiStrings.filters.enterPresetName[locale],
            });
            return;
        }

        setIsSaving(true);

        try {
            const result = await postCall("/api/create", {
                category: "filterPresets",
                activeTenant: activeTenant || null,
                data: {
                    name: presetName,
                    category,
                    filters: currentFilters,
                    sortField: currentSort.field,
                    sortOrder: currentSort.order,
                    isDefault: setAsDefault,
                },
            });

            const notice = notificationFromResponse(result);
            showNotification(notice);

            if (!notice.err) {
                setShowSaveModal(false);
                setPresetName("");
                setSetAsDefault(false);
                // Presets will auto-update via useDashboardData
            }
        } catch (error) {
            console.error("Error saving preset:", error);
            showNotification({
                err: true,
                message: uiStrings.filters.failedToSavePreset[locale],
            });
        } finally {
            setIsSaving(false);
        }
    };

    const handleEditPreset = () => {
        if (!editingPreset || !presetName.trim()) {
            showNotification({
                err: true,
                message: uiStrings.filters.enterPresetName[locale],
            });
            return;
        }

        // Optimistically apply the patch to the cache and debounce the API call.
        // On error, useOptimisticUpdate reverts the cache and fires an error toast
        // with a retry button (retryOnError is enabled in filterPresets config).
        optimisticUpdate(
            "filterPresets",
            editingPreset._id,
            { name: presetName, isDefault: setAsDefault },
            {
                category: "filterPresets",
                activeTenant: activeTenant || null,
                id: editingPreset._id,
                data: {
                    name: presetName,
                    isDefault: setAsDefault,
                },
            },
            "/api/update",
        );

        setShowEditModal(false);
        setEditingPreset(null);
        setPresetName("");
        setSetAsDefault(false);
    };

    const handleDeletePreset = async (presetId: string) => {
        try {
            const result = await postCall(
                "/api/delete",
                buildDeletePresetBody(presetId, activeTenant),
            );

            showNotification(notificationFromResponse(result));

            // Clear from localStorage cache
            const cacheKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_preset_${presetId}`;
            localStorage.removeItem(cacheKey);

            // If this was the default preset, clear the default pointer
            const defaultPresetKey = `tenant_${activeTenant?._id}_user_${userTenantId}_category_${category}_defaultPreset`;
            const currentDefault = getLocalStorage<string>(
                defaultPresetKey,
                null
            );
            if (currentDefault === presetId) {
                localStorage.removeItem(defaultPresetKey);
            }

            // Presets will auto-update via useDashboardData
        } catch (error) {
            console.error("Error deleting preset:", error);
            showNotification({
                err: true,
                message: uiStrings.filters.failedToDeletePreset[locale],
            });
        }
    };

    const openEditModal = (preset: FilterPreset) => {
        setEditingPreset(preset);
        setPresetName(preset.name);
        setSetAsDefault(preset.isDefault);
        setShowEditModal(true);
    };

    return (
        <div className={`flex gap-2 ${className}`}>
            {/* Save Preset Button */}
            <button
                onClick={() => setShowSaveModal(true)}
                className="flex items-center gap-2 px-3 py-1.5 text-sm font-medium text-gray-200 bg-gray-700 rounded-lg hover:bg-gray-600 transition-colors"
                title={uiStrings.filters.savePreset[locale]}
            >
                <FaBookmark className="w-3 h-3" />
                <span>{uiStrings.common.save[locale]}</span>
            </button>

            {/* Presets Dropdown */}
            <GenericDropdown
                items={presets}
                onSelect={onLoadPreset}
                label={uiStrings.filters.filterPresets[locale]}
                icon={FaBookmark}
                emptyMessage={uiStrings.filters.noPresetsYet[locale]}
                renderItem={(preset) => (
                    <div className="flex items-center justify-between group">
                        <div className="flex items-center gap-2 flex-1">
                            {preset.isDefault && (
                                <FaStar className="w-3 h-3 text-yellow-400" />
                            )}
                            <span className="font-medium">{preset.name}</span>
                        </div>
                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button
                                onClick={(e) => {
                                    e.stopPropagation();
                                    openEditModal(preset);
                                }}
                                className="p-1 hover:bg-gray-600 rounded"
                                title={uiStrings.filters.editPreset[locale]}
                            >
                                <FaEdit className="w-3 h-3" />
                            </button>
                            <SolidButton
                                onClick={(e) => {
                                    e.stopPropagation();
                                    handleDeletePreset(preset._id);
                                }}
                                className="!p-1 !hover:bg-red-600 !rounded !w-auto !min-w-0 !bg-transparent hover:!bg-red-600"
                                title={uiStrings.common.delete[locale]}
                                checkConfirmation={true}
                                confirmationData={{
                                    titleText: uiStrings.confirmDialog.deleteThisPreset[locale],
                                    bodyText: uiStrings.confirmDialog.cannotBeUndone[locale],
                                    confirmText: uiStrings.common.delete[locale],
                                    closeText: uiStrings.common.cancel[locale],
                                    actionColor:
                                        "!bg-red-600 hover:!bg-red-700",
                                }}
                            >
                                <FaTrash className="w-3 h-3" />
                            </SolidButton>
                        </div>
                    </div>
                )}
            />

            {/* Save Preset Modal */}
            <Modal
                show={showSaveModal}
                onClose={() => setShowSaveModal(false)}
                size="md"
            >
                <ModalHeader>{uiStrings.filters.savePreset[locale]}</ModalHeader>
                <ModalBody>
                    <div className="space-y-4">
                        <div>
                            <Label htmlFor="preset-name">{uiStrings.forms.presetName[locale]}</Label>
                            <Input
                                id="preset-name"
                                type="text"
                                placeholder={uiStrings.forms.presetNamePlaceholder[locale]}
                                value={presetName}
                                onChange={(e) => setPresetName(e.target.value)}
                                required
                            />
                        </div>

                        <div className="flex items-center gap-2">
                            <Checkbox
                                id="set-default"
                                checked={setAsDefault}
                                onCheckedChange={(checked) => setSetAsDefault(checked === true)}
                            />
                            <Label htmlFor="set-default">
                                {uiStrings.forms.setAsDefault[locale]}
                            </Label>
                        </div>

                        <div className="text-sm text-gray-400">
                            <p className="font-medium mb-2">{uiStrings.forms.currentFilters[locale]}</p>
                            {Object.keys(currentFilters).length > 0 ? (
                                <ul className="list-disc list-inside space-y-1">
                                    {Object.entries(currentFilters).map(
                                        ([key, value]) => (
                                            <li key={key}>
                                                {key}: {value}
                                            </li>
                                        )
                                    )}
                                </ul>
                            ) : (
                                <p>{uiStrings.forms.noFiltersApplied[locale]}</p>
                            )}
                            {currentSort.field && (
                                <p className="mt-2">
                                    {interpolate(uiStrings.filters.sortBy[locale], { field: currentSort.field, order: currentSort.order })}
                                </p>
                            )}
                        </div>
                    </div>
                </ModalBody>
                <ModalFooter>
                    <SolidButton
                        onClick={handleSavePreset}
                        isLoading={isSaving}
                        className="!w-auto"
                    >
                        {uiStrings.common.save[locale]}
                    </SolidButton>
                    <SolidButton
                        className="!bg-gray-600 hover:!bg-gray-700 !w-auto"
                        onClick={() => setShowSaveModal(false)}
                    >
                        {uiStrings.common.cancel[locale]}
                    </SolidButton>
                </ModalFooter>
            </Modal>

            {/* Edit Preset Modal */}
            <Modal
                show={showEditModal}
                onClose={() => setShowEditModal(false)}
                size="md"
            >
                <ModalHeader>{uiStrings.filters.editPreset[locale]}</ModalHeader>
                <ModalBody>
                    <div className="space-y-4">
                        <div>
                            <Label htmlFor="edit-preset-name">
                                {uiStrings.forms.presetName[locale]}
                            </Label>
                            <Input
                                id="edit-preset-name"
                                type="text"
                                placeholder={uiStrings.forms.presetNamePlaceholder[locale]}
                                value={presetName}
                                onChange={(e) => setPresetName(e.target.value)}
                                required
                            />
                        </div>

                        <div className="flex items-center gap-2">
                            <Checkbox
                                id="edit-set-default"
                                checked={setAsDefault}
                                onCheckedChange={(checked) => setSetAsDefault(checked === true)}
                            />
                            <Label htmlFor="edit-set-default">
                                {uiStrings.forms.setAsDefault[locale]}
                            </Label>
                        </div>
                    </div>
                </ModalBody>
                <ModalFooter>
                    <SolidButton
                        onClick={handleEditPreset}
                        isLoading={isSaving}
                        className="!w-auto"
                    >
                        {uiStrings.common.save[locale]}
                    </SolidButton>
                    <SolidButton
                        className="!bg-gray-600 hover:!bg-gray-700 !w-auto"
                        onClick={() => setShowEditModal(false)}
                    >
                        {uiStrings.common.cancel[locale]}
                    </SolidButton>
                </ModalFooter>
            </Modal>
        </div>
    );
}

export { PresetManager };
