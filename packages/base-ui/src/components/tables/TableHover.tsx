"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { TrueFalseWithIcons } from "../others/TrueFalseWithIcons";
import { QuickMenuWithIcons } from "../others/QuickMenuWithIcons";
import { SortToggle } from "./SortToggle";
import { LoadingCont } from "../loaders/LoadingCont";
import { SectionBorder } from "../borders/SectionBorder";
import { SolidButton } from "../buttons/GeneralButtons";
import { StatusBadge } from "../badges/StatusBadge";
import { Spinner } from "../ui/spinner";
import {
  getStatusBorderColor,
} from "../../utils/statusColorMap";
import { uiStrings, useLocale } from "@moix197/i18n";
import { resolveFieldDisplayValue, formatInTenantTimezone, getNestedValue } from "@moix197/helpers";
import { toRenderableNode, toDateValue } from "../../utils/pathValue";
import type { ItemListProps, TableRow } from "./tableTypes";
import { columnDef, columnPath, requireColumns } from "./columnDef";

interface TableHoverProps<TRow extends TableRow = TableRow> extends ItemListProps<TRow> {
  /** Field names that can be sorted. */
  /** Value paths of the sortable columns (`undefined` for a bare-path column). */
  sortableFields?: readonly (string | undefined)[];
}

const TableHover = <TRow extends TableRow = TableRow,>({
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
  sortableFields = [],
  useDrawerToUpdate = false,
  currentSortField = "",
  currentSortOrder = "asc",
  isLoading = false,
  onSortChange,
  initialLimit,
  indexOffset = 0,
  tenantTz = "UTC",
  locale: localeProp,
}: TableHoverProps<TRow>) => {
  const router = useRouter();
  const { locale } = useLocale();
  const [headKeys, setHeadKeys] = useState(valuesToUse);
  const [activeItemIndex, setActiveItemIndex] = useState(null as number | null);
  const [lastclickedItem, setLastClickedItem] = useState({});
  const [showAll, setShowAll] = useState(false);

  // Detect the status/badge field for row border coloring
  const statusField = useMemo(() => {
    if (!headKeys) return null;
    const badgeCol = headKeys.find(
      (v) => columnDef(v)?.type === "badge" || columnDef(v)?.type === "status",
    );
    return badgeCol ? columnDef(badgeCol)?.value : null;
  }, [headKeys]);

  // Truncation
  const displayedData = useMemo(() => {
    if (!data) return [];
    if (initialLimit && !showAll) return data.slice(0, initialLimit);
    return data;
  }, [data, initialLimit, showAll]);

  const isTruncated = initialLimit && !showAll && (data?.length ?? 0) > initialLimit;
  const shouldStick = (data?.length ?? 0) > 10;

  useEffect(() => {
    // Only call if we have a valid active item (prevents undefined after data updates)
    if (cb && activeItemIndex !== null && data?.[activeItemIndex]) {
      cb(data?.[activeItemIndex], activeItemIndex);
    }
  }, [data]);

  function handleRowClick(item: TRow, index: number) {
    setActiveItemIndex(index);
    setLastClickedItem;
    // Removed router.push - navigation now handled by Link in QuickMenu
    cb && cb(item, index);
  }

  const gridColumns = useMemo(() => {
    if (!headKeys) return "";
    const colCount = headKeys.length;
    switch (colCount) {
      case 1:
        return "sm:grid-cols-2";
      case 2:
        return "sm:grid-cols-4";
      case 3:
        return "sm:grid-cols-6";
      case 4:
        return "sm:grid-cols-8";
      case 5:
        return "sm:grid-cols-10";
      case 6:
        return "sm:grid-cols-12";
      default:
        return ""; // fallback or maximum value
    }
  }, [headKeys]);

  useEffect(() => {
    if (!arrayListActiveItem) {
      setActiveItemIndex(null);
    }
  }, [arrayListActiveItem]);

  useEffect(() => {
    if (indexValueName) {
      setHeadKeys([
        {
          key: indexValueName,
          value: indexValueName,
          type: "indexValueName",
        },
        ...requireColumns(valuesToUse, "valuesToUse is not iterable"),
      ]);
    }
  }, [indexValueName, valuesToUse]);

  return (
    <>
      {(data?.length ?? 0) > 0 ? (
        <>
        <div
          className={`w-full border border-gray-700 rounded-lg bg-primary ${shouldStick ? "max-h-[600px] overflow-y-auto" : ""}`}
        >
          <div
            className={`hidden sm:grid ${gridColumns} py-2 border-b border-gray-700 ${shouldStick ? "sticky top-0 z-10 bg-primary" : ""}`}
          >
            {requireColumns(headKeys, "Cannot read properties of undefined (reading 'map')").map((value, index) => {
              const val = value;
              const fieldValue = typeof val === "object" ? val.value : val;
              // `includes(undefined)` was false: a column without a value path is never sortable.
              const isSortable =
                fieldValue !== undefined && sortableFields.includes(fieldValue);
              const label =
                typeof val === "object" && val ? val?.label || val?.key : val;

              return (
                <div
                  className={`col-span-2  text-secondary uppercase font-bold text-xs text-center tracking-wider border-r border-gray-700 last:border-0 ${
                    typeof val === "object" && val ? val?.className : ""
                  }`}
                  key={`table_head_${index}`}
                >
                  {isSortable && onSortChange ? (
                    <div className="flex items-center justify-center uppercase">
                      <SortToggle
                        field={fieldValue}
                        currentSortField={currentSortField}
                        currentSortOrder={currentSortOrder}
                        onSortChange={onSortChange}
                        label={label}
                      />
                    </div>
                  ) : (
                    label
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex flex-col  ">
            {displayedData?.length > 0 &&
              displayedData.map((item, index) => {
                const originalIndex = indexOffset + index;
                const rowStatusColor =
                  statusField && getNestedValue(item, statusField)
                    ? getStatusBorderColor(
                        String(getNestedValue(item, statusField)),
                      )
                    : "";
                const isPending = !!item._isPending;
                return (
                  <div
                    key={`table_items_${index}`}
                    className={`p-3 sm:p-0 sm:grid ${gridColumns} color-black border-b last:border-b-0 border-gray-700 ${rowStatusColor ? `border-l-4 ${rowStatusColor} last:rounded-bl-lg` : ""} ${isPending ? "opacity-50 pointer-events-none" : ""}`}
                    onClick={() => {
                      //handleRowClick(item, originalIndex);
                    }}
                  >
                    {requireColumns(headKeys, "Cannot read properties of undefined (reading 'map')").map((value, i) => {
                      const val = value;
                      const def = columnDef(val);
                      const isPrimary =
                        i === 0 && def?.type !== "quickMenu" && def?.type !== "indexValueName";
                      const isIndex = def?.type === "indexValueName";
                      const isAction = def?.type === "quickMenu";
                      return (
                        <div
                          key={`table_items_inner_${index}_${i}`}
                          className={`col-span-2 flex items-center justify-between sm:justify-center px-4 py-2 sm:my-1 uppercase text-secondary
                                                        sm:border-r sm:last:border-r-0
                                                         border-gray-700 overflow-ellipsis text-right sm:text-center ${
                                                           isPrimary
                                                             ? "font-semibold text-sm"
                                                             : isAction || isIndex
                                                               ? "text-xs"
                                                               : "text-xs opacity-70"
                                                         } ${def?.className || ""}`}
                        >
                          <div className="flex sm:hidden items-center  opacity-70">
                            {def?.label ? def?.label : def?.key}
                          </div>
                          {(!def?.type || def?.type == "text") && (
                            <span className="tracking-wide max-w-full overflow-hidden overflow-ellipsis flex items-center gap-1">
                              {toRenderableNode(resolveFieldDisplayValue(def?.value, getNestedValue(item, columnPath(def)), config, category ?? ""))}
                              {isPending && isPrimary && (
                                <Spinner className="h-3 w-3 shrink-0 opacity-60" aria-label={uiStrings.common.saving[locale]} />
                              )}
                            </span>
                          )}
                          {def?.type == "badge" && (
                            <div className="w-full flex justify-center">
                              <StatusBadge
                                size="xs"
                                status={String(getNestedValue(item, columnPath(def)) || "")}
                              >
                                {String(resolveFieldDisplayValue(def?.value, getNestedValue(item, columnPath(def)), config, category ?? "") || "")}
                              </StatusBadge>
                            </div>
                          )}
                          {def?.type == "indexValueName"
                            ? `${def?.value || ""} ${originalIndex + 1}`
                            : toRenderableNode(getNestedValue(item, String(val)))}
                          {def?.type == "date" && (
                            <div>
                              {getNestedValue(item, columnPath(def))
                                ? formatInTenantTimezone(toDateValue(getNestedValue(item, columnPath(def))), tenantTz, localeProp ?? locale)
                                : ""}
                            </div>
                          )}
                          {def?.type == "isActive" && (
                            <TrueFalseWithIcons
                              value={item[columnPath(def)]}
                            ></TrueFalseWithIcons>
                          )}

                          {def?.type == "quickMenu" && (
                            <QuickMenuWithIcons
                              item={{
                                ...item,
                                index: originalIndex,
                                itemName,
                              }}
                              editItemCb={() => {
                                handleRowClick(item, originalIndex);
                              }}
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
                            ></QuickMenuWithIcons>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
          </div>
        </div>
        {isTruncated && (
          <div className="flex justify-center py-3">
            <SolidButton
              size="sm"
              onClick={() => setShowAll(true)}
            >
              Show all {data?.length} items
            </SolidButton>
          </div>
        )}
        </>
      ) : isLoading ? (
        <div className="w-full text-center p-4">
          <LoadingCont isLoading={isLoading} size="xl"></LoadingCont>
        </div>
      ) : (
        <div className="w-full text-center">{uiStrings.common.noItemToShow[locale]}</div>
      )}
    </>
  );
};

export { TableHover };
