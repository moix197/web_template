"use client";

import { useMemo, useState, useEffect } from "react";
import { TrueFalseWithIcons } from "../others/TrueFalseWithIcons";
import { QuickMenuWithIcons } from "../others/QuickMenuWithIcons";
import { Badge } from "../badges/Badge";
import { SolidButton } from "../buttons/GeneralButtons";
import {
  getStatusBadgeColor,
  getStatusBorderColor,
} from "../../utils/statusColorMap";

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

  // Detect the status/badge field for row border coloring
  const statusField = useMemo(() => {
    if (!valuesToUse) return null;
    const badgeCol = valuesToUse.find(
      (v) => v.type === "badge" || v.type === "status",
    );
    return badgeCol ? badgeCol.value : null;
  }, [valuesToUse]);

  // Separate fields into primary, secondary, and quickMenu
  const { primaryField, secondaryFields, quickMenuField } = useMemo(() => {
    if (!valuesToUse) return { primaryField: null, secondaryFields: [], quickMenuField: null };

    const fields = [...valuesToUse];
    let primary: TableValue | null = null;
    let quickMenu: TableValue | null = null;
    const secondary: TableValue[] = [];

    for (const field of fields) {
      if (field.type === "quickMenu") {
        quickMenu = field;
      } else if (!primary && field.type !== "indexValueName") {
        primary = field;
      } else {
        secondary.push(field);
      }
    }

    return { primaryField: primary, secondaryFields: secondary, quickMenuField: quickMenu };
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
          {getNestedValue(item, field.value)}
        </span>
      );
    }
    if (field.type === "badge") {
      return (
        <Badge
          size="xs"
          color={getStatusBadgeColor(String(getNestedValue(item, field.value) || ""))}
        >
          {getNestedValue(item, field.value)}
        </Badge>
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
        {getNestedValue(item, field.value)}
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
    return <div className="w-full text-center">There's no Item to show here</div>;
  }

  return (
    <>
      <div className="w-full flex flex-col gap-2">
        {displayedData.map((item: any, index: number) => {
          const originalIndex = indexOffset + index;
          const rowStatusColor =
            statusField && getNestedValue(item, statusField)
              ? getStatusBorderColor(String(getNestedValue(item, statusField)))
              : "";

          const isActive = activeItemIndex === originalIndex;

          return (
            <div
              key={`stacked_item_${index}`}
              className={`flex items-center gap-3 px-4 py-3 rounded-lg border border-gray-700 bg-primary transition-colors
                ${rowStatusColor ? `border-l-4 ${rowStatusColor}` : ""}
                ${isActive ? "ring-1 ring-blue-500/50" : "hover:bg-gray-800/50"}
              `}
              onClick={() => handleRowClick(item, originalIndex)}
            >
              {/* Primary field - left */}
              {primaryField && (
                <div className="flex-1 min-w-0">
                  <span className="font-semibold text-sm text-secondary uppercase truncate block">
                    {renderCellValue(primaryField, item)}
                  </span>
                </div>
              )}

              {/* Secondary fields - center/right as inline badges/text */}
              <div className="flex items-center gap-3 flex-shrink-0">
                {secondaryFields.map((field, i) => (
                  <div
                    key={`stacked_secondary_${index}_${i}`}
                    className="hidden sm:flex items-center text-xs text-secondary opacity-70 uppercase"
                  >
                    {field.type === "badge" ? (
                      renderCellValue(field, item)
                    ) : (
                      <div className="flex flex-col items-center">
                        <span className="text-[10px] opacity-50">{field.label || field.key}</span>
                        {renderCellValue(field, item)}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* QuickMenu - far right */}
              {quickMenuField && (
                <div className="flex-shrink-0">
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
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Mobile: show secondary fields below each card (handled via responsive classes above) */}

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
