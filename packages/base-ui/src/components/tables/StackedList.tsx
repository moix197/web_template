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
import { resolveFieldDisplayValue, formatInTenantTimezone, getNestedValue } from "@moix197/helpers";
import { toRenderableNode, toDateValue } from "../../utils/pathValue";
import type { ItemListProps, TableColumn, TableRow } from "./tableTypes";
import { columnDef, columnPath } from "./columnDef";

type StackedListProps<TRow extends TableRow = TableRow> = ItemListProps<TRow>;


const StackedList = <TRow extends TableRow = TableRow,>({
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
  tenantTz = "UTC",
  locale: localeProp,
}: StackedListProps<TRow>) => {
  const [activeItemIndex, setActiveItemIndex] = useState(null as number | null);
  const [showAll, setShowAll] = useState(false);
  const { locale } = useLocale();

  // Detect the status/badge field for row border coloring
  const statusField = useMemo(() => {
    if (!valuesToUse) return null;
    const badgeCol = valuesToUse.find(
      (v) => columnDef(v)?.type === "badge" || columnDef(v)?.type === "status",
    );
    return badgeCol ? columnDef(badgeCol)?.value : null;
  }, [valuesToUse]);

  // Separate fields into primary, badges (top line), metadata/dates (bottom line), and quickMenu
  const { primaryField, badgeFields, metadataFields, dateFields, quickMenuField } = useMemo(() => {
    if (!valuesToUse) return { primaryField: null, badgeFields: [], metadataFields: [], dateFields: [], quickMenuField: null };

    let primary: TableColumn | null = null;
    let quickMenu: TableColumn | null = null;
    const badges: TableColumn[] = [];
    const metadata: TableColumn[] = [];
    const dates: TableColumn[] = [];

    for (const field of valuesToUse) {
      const type = columnDef(field)?.type;
      if (type === "quickMenu") {
        quickMenu = field;
      } else if (!primary && type !== "indexValueName") {
        primary = field;
      } else if (type === "badge" || type === "status") {
        badges.push(field);
      } else if (type === "date") {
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

  const isTruncated = initialLimit && !showAll && (data?.length ?? 0) > initialLimit;

  useEffect(() => {
    if (cb && activeItemIndex !== null && data?.[activeItemIndex]) {
      cb(data?.[activeItemIndex], activeItemIndex);
    }
  }, [data]);

  useEffect(() => {
    if (!arrayListActiveItem) {
      setActiveItemIndex(null);
    }
  }, [arrayListActiveItem]);

  function handleRowClick(item: TRow, index: number) {
    setActiveItemIndex(index);
    cb && cb(item, index);
  }

  function renderCellValue(column: TableColumn, item: TRow) {
    const field = columnDef(column);
    if (!field?.type || field.type === "text") {
      return (
        <span className="tracking-wide truncate">
          {toRenderableNode(resolveFieldDisplayValue(field?.value, getNestedValue(item, columnPath(field)), config, category ?? ""))}
        </span>
      );
    }
    if (field?.type === "badge") {
      return (
        <StatusBadge
          size="xs"
          status={String(getNestedValue(item, columnPath(field)) || "")}
        >
          {String(resolveFieldDisplayValue(field?.value, getNestedValue(item, columnPath(field)), config, category ?? "") || "")}
        </StatusBadge>
      );
    }
    if (field?.type === "date") {
      const dateVal = getNestedValue(item, columnPath(field));
      return (
        <span className="text-xs opacity-70">
          {dateVal ? formatInTenantTimezone(toDateValue(dateVal), tenantTz, localeProp ?? locale) : ""}
        </span>
      );
    }
    if (field?.type === "isActive") {
      return <TrueFalseWithIcons value={item[columnPath(field)]} />;
    }
    if (field?.type === "indexValueName") {
      return <span className="text-xs opacity-70">{field.value}</span>;
    }
    return (
      <span className="tracking-wide truncate">
        {toRenderableNode(resolveFieldDisplayValue(field?.value, getNestedValue(item, columnPath(field)), config, category ?? ""))}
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
        {displayedData.map((item, index) => {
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
                      itemsLength={data?.length}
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
                      <span className="opacity-60">{columnDef(field)?.label || columnDef(field)?.key}:</span>{" "}
                      {toRenderableNode(getNestedValue(item, columnPath(columnDef(field))))}
                    </span>
                  ))}
                  {dateFields.map((field, i) => (
                    <span
                      key={`stacked_date_${index}_${i}`}
                      className="text-xs text-secondary/50"
                    >
                      <span className="opacity-60">{columnDef(field)?.label || columnDef(field)?.key}:</span>{" "}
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
            Show all {data?.length} items
          </SolidButton>
        </div>
      )}
    </>
  );
};

export { StackedList };
