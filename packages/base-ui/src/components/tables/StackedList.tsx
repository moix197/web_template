"use client";

import { useMemo, useState, useEffect } from "react";
import { TrueFalseWithIcons } from "../others/TrueFalseWithIcons";
import { QuickMenuWithIcons } from "../others/QuickMenuWithIcons";
import { SolidButton } from "../buttons/GeneralButtons";
import { StatusBadge } from "../badges/StatusBadge";
import { Spinner } from "../ui/spinner";
import {
  getStatusBorderColor,
} from "../../utils/statusColorMap";
import { uiStrings, useLocale } from "@moix197/i18n";

type TableValue = {
  key: string;
  value: string;
  label?: string;
  className?: string;
  type?: string;
};

interface TableProps {
  data: any;
  valuesToUse: TableValue[];
  indexValueName?: string;
  itemUrl?: string;
  quickMenuData?: string[];
  itemName?: string;
  cb?: (item: any, index: number) => void;
  deleteItemCb?: (item: any) => void;
  moveItemCb?: (item: any, direction?: "up" | "down") => void | Promise<void>;
  arrayListActiveItem?: any;
  customActions?: Array<{
    label: string;
    title?: string;
    icon?: React.ReactNode;
    onClick?: (item: any, index: number) => Promise<void>;
    hookType?: string;
    targetCategory?: string;
    sourceConfig?: string;
    sourceField?: string;
  }>;
  sourceConfig?: string;
  sourceField?: string;
  category?: string;
  isRelated: boolean;
  config?: any;
  existingValues?: any;
  activeTenantId?: string;
  relatedDataByCategory?: Record<string, any[]>;
  sortableFields?: string[];
  currentSortField?: string;
  isLoading?: boolean;
  useDrawerToUpdate?: boolean;
  currentSortOrder?: "asc" | "desc";
  onSortChange?: (field: string, order: "asc" | "desc") => void;
  initialLimit?: number;
  indexOffset?: number;
}

function getNestedValue(obj: any, path: string) {
  if (!path || path.indexOf(".") === -1) return obj[path];
  return path.split(".").reduce((acc, key) => acc?.[key], obj);
}

function resolveDisplayValue(fieldPath: string, rawValue: any, config: any, category?: string) {
  if (rawValue == null || !config || !category) return rawValue;
  const catConfig = config[category];
  const formFields = catConfig?.forms?.create?.values || catConfig?.forms?.update?.values;
  if (!formFields) return rawValue;
  const field = formFields.find((f: any) => f.name === fieldPath);
  if (!field?.options) return rawValue;
  const option = field.options.find((o: any) => o.value === rawValue);
  if (!option) return rawValue;
  const name = option.name;
  if (typeof name === "string") return name;
  if (name && typeof name === "object") return name.en ?? Object.values(name)[0] ?? rawValue;
  return rawValue;
}

const StackedList = ({
  data,
  valuesToUse,
  indexValueName,
  itemUrl,
  itemName,
  quickMenuData = [],
  deleteItemCb,
  moveItemCb,
  cb,
  arrayListActiveItem,
  customActions = [],
  sourceConfig,
  sourceField,
  category,
  isRelated = false,
  config,
  existingValues,
  activeTenantId,
  relatedDataByCategory = {},
  isLoading = false,
  useDrawerToUpdate = false,
  initialLimit,
  indexOffset = 0,
}: TableProps) => {
  const [activeItemIndex, setActiveItemIndex] = useState(null as number | null);
  const [showAll, setShowAll] = useState(false);
  const { locale } = useLocale();

  // Detect the status/badge field for row border coloring
  const statusField = useMemo(() => {
    if (!valuesToUse) return null;
    const badgeCol = valuesToUse.find(
      (v) => v.type === "badge" || v.type === "status",
    );
    return badgeCol ? badgeCol.value : null;
  }, [valuesToUse]);

  // Separate fields into primary, badges (top line), metadata/dates (bottom line), and quickMenu
  const { primaryField, badgeFields, metadataFields, dateFields, quickMenuField } = useMemo(() => {
    if (!valuesToUse) return { primaryField: null, badgeFields: [], metadataFields: [], dateFields: [], quickMenuField: null };

    let primary: TableValue | null = null;
    let quickMenu: TableValue | null = null;
    const badges: TableValue[] = [];
    const metadata: TableValue[] = [];
    const dates: TableValue[] = [];

    for (const field of valuesToUse) {
      if (field.type === "quickMenu") {
        quickMenu = field;
      } else if (!primary && field.type !== "indexValueName") {
        primary = field;
      } else if (field.type === "badge" || field.type === "status") {
        badges.push(field);
      } else if (field.type === "date") {
        dates.push(field);
      } else {
        metadata.push(field);
      }
    }

    return { primaryField: primary, badgeFields: badges, metadataFields: metadata, dateFields: dates, quickMenuField: quickMenu };
  }, [valuesToUse]);

  // Truncation
  const displayedData = useMemo(() => {
    if (!data) return [];
    if (initialLimit && !showAll) return data.slice(0, initialLimit);
    return data;
  }, [data, initialLimit, showAll]);

  const isTruncated = initialLimit && !showAll && data?.length > initialLimit;

  useEffect(() => {
    if (cb && activeItemIndex !== null && data[activeItemIndex]) {
      cb(data[activeItemIndex], activeItemIndex);
    }
  }, [data]);

  useEffect(() => {
    if (!arrayListActiveItem) {
      setActiveItemIndex(null);
    }
  }, [arrayListActiveItem]);

  function handleRowClick(item: any, index: number) {
    setActiveItemIndex(index);
    cb && cb(item, index);
  }

  function renderCellValue(field: TableValue, item: any) {
    if (!field?.type || field.type === "text") {
      return (
        <span className="tracking-wide truncate">
          {resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category)}
        </span>
      );
    }
    if (field.type === "badge") {
      return (
        <StatusBadge
          size="xs"
          status={String(getNestedValue(item, field.value) || "")}
        >
          {String(resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category) || "")}
        </StatusBadge>
      );
    }
    if (field.type === "date") {
      const dateVal = getNestedValue(item, field.value);
      return (
        <span className="text-xs opacity-70">
          {dateVal ? new Date(dateVal).toLocaleDateString() : ""}
        </span>
      );
    }
    if (field.type === "isActive") {
      return <TrueFalseWithIcons value={item[field.value]} />;
    }
    if (field.type === "indexValueName") {
      return <span className="text-xs opacity-70">{field.value}</span>;
    }
    return (
      <span className="tracking-wide truncate">
        {resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category)}
      </span>
    );
  }

  if (isLoading) {
    return (
      <div className="w-full text-center p-4">
        <span className="text-secondary opacity-70">Loading...</span>
      </div>
    );
  }

  if (!data?.length) {
    return <div className="w-full text-center">{uiStrings.common.noItemToShow[locale]}</div>;
  }

  return (
    <>
      <div className="w-full grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-2">
        {displayedData.map((item: any, index: number) => {
          const originalIndex = indexOffset + index;
          const rowStatusColor = statusField
            ? getStatusBorderColor(String(getNestedValue(item, statusField) || ""))
            : "";

          const isActive = activeItemIndex === originalIndex;
          const hasBottomLine = metadataFields.length > 0 || dateFields.length > 0;
          const isPending = !!item._isPending;

          return (
            <div
              key={`stacked_item_${index}`}
              className={`flex flex-col ${hasBottomLine ? "gap-1 py-3" : "py-2"} px-4 rounded-lg border border-gray-700 bg-primary transition-colors
                ${rowStatusColor ? `border-l-4 ${rowStatusColor}` : ""}
                ${isActive ? "ring-1 ring-blue-500/50" : "hover:bg-gray-800/50"}
                ${isPending ? "opacity-50 pointer-events-none" : ""}
              `}
              onClick={() => handleRowClick(item, originalIndex)}
            >
              {/* Top line: title + badges + actions */}
              <div className="flex items-center gap-2">
                {primaryField && (
                  <div className="flex-1 min-w-0 flex items-center gap-1.5">
                    <span className="font-semibold text-sm text-secondary uppercase truncate block">
                      {renderCellValue(primaryField, item)}
                    </span>
                    {isPending && (
                      <Spinner className="h-3 w-3 shrink-0 opacity-60" aria-label={uiStrings.common.saving[locale]} />
                    )}
                  </div>
                )}
                <div className="flex items-center gap-2 flex-shrink-0">
                  {badgeFields.map((field, i) => (
                    <div key={`stacked_badge_${index}_${i}`}>
                      {renderCellValue(field, item)}
                    </div>
                  ))}
                  {quickMenuField && (
                    <QuickMenuWithIcons
                      item={{ ...item, index: originalIndex, itemName }}
                      editItemCb={() => handleRowClick(item, originalIndex)}
                      deleteItemCb={deleteItemCb || null}
                      moveItemCb={moveItemCb || null}
                      itemIndex={originalIndex}
                      itemsLength={data.length}
                      customActions={customActions}
                      sourceConfig={sourceConfig}
                      sourceField={sourceField}
                      category={category}
                      config={config}
                      activeTenantId={activeTenantId}
                      existingValues={existingValues}
                      relatedDataByCategory={relatedDataByCategory}
                      display={null}
                      useDrawerToUpdate={useDrawerToUpdate}
                      itemUrl={itemUrl}
                    />
                  )}
                </div>
              </div>

              {/* Bottom line: metadata left, dates right */}
              {(metadataFields.length > 0 || dateFields.length > 0) && (
                <div className="flex items-center gap-3 flex-wrap min-w-0">
                  {metadataFields.map((field, i) => (
                    <span
                      key={`stacked_meta_${index}_${i}`}
                      className="text-xs text-secondary/60 truncate"
                    >
                      <span className="opacity-60">{field.label || field.key}:</span>{" "}
                      {getNestedValue(item, field.value)}
                    </span>
                  ))}
                  {dateFields.map((field, i) => (
                    <span
                      key={`stacked_date_${index}_${i}`}
                      className="text-xs text-secondary/50"
                    >
                      <span className="opacity-60">{field.label || field.key}:</span>{" "}
                      {renderCellValue(field, item)}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {isTruncated && (
        <div className="flex justify-center py-3">
          <SolidButton size="sm" onClick={() => setShowAll(true)}>
            Show all {data.length} items
          </SolidButton>
        </div>
      )}
    </>
  );
};

export { StackedList };
