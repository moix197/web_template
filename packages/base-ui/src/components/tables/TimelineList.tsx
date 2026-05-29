"use client";

import { useMemo, useState, useEffect } from "react";
import { TrueFalseWithIcons } from "../others/TrueFalseWithIcons";
import { QuickMenuWithIcons } from "../others/QuickMenuWithIcons";
import { SolidButton } from "../buttons/GeneralButtons";
import { StatusBadge } from "../badges/StatusBadge";
import { Spinner } from "../ui/spinner";
import {
  getStatusBadgeColor,
  getStatusBorderColor,
} from "../../utils/statusColorMap";
import { isActiveStatus } from "@moix197/helpers";
import { uiStrings, useLocale } from "@moix197/i18n";

type TableValue = {
  key: string;
  value: string;
  label?: string;
  className?: string;
  type?: string;
  prefix?: string;
};

interface TimelineProps {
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
  highlight?: string[];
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

const dotColorMap: Record<string, string> = {
  success: "bg-green-500",
  completed: "bg-emerald-600",
  warning: "bg-yellow-500",
  failure: "bg-red-500",
  info: "bg-blue-500",
  gray: "bg-gray-500",
};

function getDotColor(status: string): string {
  const badgeColor = getStatusBadgeColor(status);
  return dotColorMap[badgeColor] || "bg-blue-500";
}

function isItemHighlighted(
  item: any,
  index: number,
  totalItems: number,
  highlight?: string[],
  statusField?: string | null,
): boolean {
  if (!highlight?.length) return false;
  for (const rule of highlight) {
    if (rule === "latest" && index === totalItems - 1) return true;
    if (rule === "first" && index === 0) return true;
    if (rule === "active") {
      const status = statusField ? getNestedValue(item, statusField) : null;
      if (status && isActiveStatus(String(status))) return true;
    }
    if (rule.startsWith("field:")) {
      const fieldName = rule.slice(6);
      if (item[fieldName]) return true;
    }
  }
  return false;
}

const TimelineList = ({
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
  highlight,
}: TimelineProps) => {
  const [activeItemIndex, setActiveItemIndex] = useState(null as number | null);
  const [showAll, setShowAll] = useState(false);
  const { locale } = useLocale();

  const statusField = useMemo(() => {
    if (!valuesToUse) return null;
    const badgeCol = valuesToUse.find(
      (v) => v.type === "badge" || v.type === "status",
    );
    return badgeCol ? badgeCol.value : null;
  }, [valuesToUse]);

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

  const displayedData = useMemo(() => {
    if (!data) return [];
    if (initialLimit && !showAll) return data.slice(0, initialLimit);
    return data;
  }, [data, initialLimit, showAll]);

  const isTruncated = initialLimit && !showAll && data?.length > initialLimit;

  const hasAnyHighlighted = useMemo(() => {
    if (!highlight?.length || !displayedData?.length) return false;
    return displayedData.some((item: any, index: number) =>
      isItemHighlighted(item, index, displayedData.length, highlight, statusField)
    );
  }, [displayedData, highlight, statusField]);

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
    const prefix = field.prefix || "";
    if (!field?.type || field.type === "text") {
      return (
        <span className="tracking-wide truncate">
          {prefix}{resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category)}
        </span>
      );
    }
    if (field.type === "badge") {
      return (
        <StatusBadge
          size="xs"
          status={String(getNestedValue(item, field.value) || "")}
          prefix={prefix}
        >
          {String(resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category) || "")}
        </StatusBadge>
      );
    }
    if (field.type === "date") {
      const dateVal = getNestedValue(item, field.value);
      if (!dateVal) return <span className="text-xs opacity-70"></span>;
      const d = new Date(dateVal);
      const hasTime = d.getHours() !== 0 || d.getMinutes() !== 0;
      const formatted = hasTime
        ? d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })
        : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      return (
        <span className="text-xs opacity-70">
          {formatted}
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
        {prefix}{resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category)}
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
      <ol
        role="list"
        aria-label={uiStrings.nav.timeline[locale]}
        className="relative flex flex-col w-full"
      >
        {displayedData.map((item: any, index: number) => {
          const originalIndex = indexOffset + index;
          const highlighted = isItemHighlighted(item, index, displayedData.length, highlight, statusField);
          const isLast = index === displayedData.length - 1;
          const isActive = activeItemIndex === originalIndex;
          const isPending = !!item._isPending;

          const rowStatusColor = statusField
            ? getStatusBorderColor(String(getNestedValue(item, statusField) || ""))
            : "";

          const hasBottomLine = metadataFields.length > 0 || dateFields.length > 0;
          const allMetaFields = [...metadataFields, ...dateFields];

          return (
            <li
              key={`timeline_item_${index}`}
              className="relative flex items-stretch gap-3 sm:gap-4 pb-3 last:pb-0 group/timeline"
            >
              {/* Left column: line + dot */}
              <div className="relative flex flex-col items-center justify-center w-4 flex-shrink-0">
                {!isLast && (
                  <div
                    className={`absolute z-0 w-0.5 opacity-30 top-0 bottom-0 left-1/2 -translate-x-1/2 ${
                      hasAnyHighlighted && !highlighted ? "bg-gray-500" : "bg-third-dark"
                    }`}
                    aria-hidden="true"
                  />
                )}
                {index > 0 && isLast && (
                  <div
                    className={`absolute z-0 w-0.5 opacity-30 top-0 bottom-1/2 left-1/2 -translate-x-1/2 ${
                      hasAnyHighlighted && !highlighted ? "bg-gray-500" : "bg-third-dark"
                    }`}
                    aria-hidden="true"
                  />
                )}
                <div
                  className={`relative z-10 flex-shrink-0 rounded-full motion-reduce:transition-none ${
                    highlighted
                      ? "w-4 h-4 bg-third"
                      : hasAnyHighlighted
                        ? "w-2 h-2 border-2 border-gray-500 bg-transparent group-hover/timeline:border-green-500 group-hover/timeline:bg-green-500"
                        : "w-2 h-2 border-2 border-third-dark bg-transparent"
                  }`}
                  aria-hidden="true"
                />
              </div>

              {/* Card */}
              <article
                aria-label={
                  primaryField
                    ? `${getNestedValue(item, primaryField.value) || uiStrings.common.item[locale]}${
                        statusField ? `, ${getNestedValue(item, statusField)}` : ""
                      }`
                    : uiStrings.nav.timelineItem[locale]
                }
                className={`flex-1 min-w-0 flex flex-col rounded-lg transition-all duration-200 motion-reduce:transition-none cursor-pointer origin-center
                  ${rowStatusColor ? `border-l-4 ${rowStatusColor}` : ""}
                  ${highlighted
                    ? `py-4 px-5 bg-primary border border-gray-600/60 border-t-2 border-t-third shadow-lg
                       ${isActive ? "ring-1 ring-blue-500/50" : "hover:shadow-xl hover:border-gray-500/80"}`
                    : `py-2 px-3 bg-primary border border-gray-700/40
                       ${hasAnyHighlighted ? "opacity-65 scale-[0.93] group-hover/timeline:scale-100 group-hover/timeline:opacity-100" : ""}
                       ${isActive ? "ring-1 ring-blue-500/50" : "hover:bg-primary/80"}`
                  }
                  ${isPending ? "opacity-50 pointer-events-none" : ""}
                  focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2
                `}
                tabIndex={0}
                onClick={() => handleRowClick(item, originalIndex)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleRowClick(item, originalIndex);
                  }
                }}
              >
                {/* Desktop (lg+): single row — Title | Meta+Badges+QuickMenu (right) */}
                {/* Mobile/tablet (< lg): row 1 Title+Badges+QuickMenu, row 2 Meta */}
                <div className="flex flex-col gap-1">
                  {/* Row 1 (mobile) / full row (desktop) */}
                  <div className="flex items-center gap-2 lg:gap-3">
                    {/* Title (left) */}
                    {primaryField && (
                      <span
                        className={`truncate flex-shrink-0 flex items-center gap-1.5 ${
                          highlighted
                            ? "text-base font-bold text-secondary uppercase tracking-wide"
                            : "text-sm font-medium text-secondary"
                        }`}
                      >
                        {renderCellValue(primaryField, item)}
                        {isPending && (
                          <Spinner className="h-3 w-3 shrink-0 opacity-60" aria-label={uiStrings.common.saving[locale]} />
                        )}
                      </span>
                    )}

                    {/* Desktop only: metadata + dates inline */}
                    {hasBottomLine && (
                      <div className="hidden lg:flex items-center gap-3 flex-wrap min-w-0 ml-auto">
                        {allMetaFields.map((field, i) => (
                          <span
                            key={`timeline_meta_d_${index}_${i}`}
                            className={highlighted ? "text-sm truncate" : "text-xs truncate"}
                          >
                            <span className={highlighted ? "text-secondary/50" : "text-secondary/40"}>{field.label || field.key}:</span>{" "}
                            <span className={highlighted ? "text-secondary" : "text-secondary"}>
                              {field.type === "date" ? renderCellValue(field, item) : resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category)}
                            </span>
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Badges + QuickMenu (right side) */}
                    <div className="flex items-center gap-2 flex-shrink-0 ml-auto lg:ml-0">
                      {badgeFields.map((field, i) => (
                        <div key={`timeline_badge_${index}_${i}`} className="flex-shrink-0">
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
                          customActions={customActions as any}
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

                  {/* Row 2 (mobile/tablet only): metadata + dates */}
                  {hasBottomLine && (
                    <div className="flex lg:hidden items-center gap-3 flex-wrap min-w-0">
                      {allMetaFields.map((field, i) => (
                        <span
                          key={`timeline_meta_m_${index}_${i}`}
                          className={highlighted ? "text-sm truncate" : "text-xs truncate"}
                        >
                          <span className={highlighted ? "text-secondary/50" : "text-secondary/40"}>{field.label || field.key}:</span>{" "}
                          <span className={highlighted ? "text-secondary" : "text-secondary"}>
                            {field.type === "date" ? renderCellValue(field, item) : resolveDisplayValue(field.value, getNestedValue(item, field.value), config, category)}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </article>
            </li>
          );
        })}
      </ol>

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

export { TimelineList };
