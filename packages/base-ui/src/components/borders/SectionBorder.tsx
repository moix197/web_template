"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { setLocalStorage, getLocalStorage } from "@moix197/helpers";
import { HiChevronDown } from "@react-icons/all-files/hi/HiChevronDown";
import { SolidButton } from "../buttons/GeneralButtons";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "../ui/collapsible";

interface BadgeConfig {
  count?: number;
  status?: "complete" | "incomplete" | "info";
  text?: string;
}

interface HeaderAction {
  label: string;
  icon?: React.ComponentType<{ className?: string }>;
  onClick: () => void | Promise<void>;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
}

interface SectionBorderProps {
  children: React.ReactNode;
  className?: string;

  // Collapsible functionality
  title?: string;
  collapsible?: boolean;
  defaultExpanded?: boolean;
  sectionId?: string;
  pageKey?: string; // Category identifier for shared layout (e.g., "projects" = all projects share, "projects/timeline" = all timeline tabs share)
  persistState?: boolean;

  /**
   * Controlled persistence callbacks.
   *
   * When both are provided AND `persistState={true}`, the component reads its
   * initial state from `getPersistedState(sectionId)` and writes changes via
   * `onPersistState(sectionId, isOpen)` instead of using localStorage.
   *
   * When either is absent, the component falls back to the existing
   * localStorage behaviour (backwards compatible).
   *
   * Requires `sectionId` to be set so the caller can key the state correctly.
   */
  getPersistedState?: (sectionId: string) => boolean;
  onPersistState?: (sectionId: string, isOpen: boolean) => void;

  // Visual enhancements
  badge?: BadgeConfig;
  required?: boolean;
  headerActions?: HeaderAction[];
  headerContent?: React.ReactNode; // Custom components in header
}

function SectionBorder({
  children,
  className = "",
  title,
  collapsible = false,
  defaultExpanded = true,
  sectionId,
  pageKey,
  persistState = true,
  getPersistedState,
  onPersistState,
  badge,
  required = false,
  headerActions = [],
  headerContent,
}: SectionBorderProps) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [announcement, setAnnouncement] = useState("");

  // Generate storage key (category-level if pageKey provided)
  const getStorageKey = (): string | null => {
    // Need at least pageKey OR sectionId for persistence
    if (!pageKey && !sectionId) return null;

    if (pageKey && sectionId) {
      // Category + Section: section_projects_files_expanded
      return `section_${pageKey}_${sectionId}_expanded`;
    }

    if (pageKey) {
      // Category only: section_projects_expanded (all sections share)
      return `section_${pageKey}_expanded`;
    }

    // Global section: section_files_expanded
    return `section_${sectionId}_expanded`;
  };

  const storageKey = getStorageKey();

  // Warn if collapsible but no pageKey or sectionId (persistence won't work)
  useEffect(() => {
    if (collapsible && persistState && !pageKey && !sectionId) {
      console.warn(
        `[SectionBorder] collapsible={true} with persistState={true} requires either 'pageKey' or 'sectionId' prop for localStorage to work. ` +
          `Section: "${title || "untitled"}"`,
      );
    }
  }, [collapsible, persistState, pageKey, sectionId, title]);

  // Determine whether controlled persistence callbacks are active.
  // Controlled mode requires both callbacks AND a sectionId to key the state.
  const readControlledState =
    persistState &&
    sectionId !== undefined &&
    getPersistedState !== undefined &&
    onPersistState !== undefined
      ? () => getPersistedState(sectionId)
      : null;
  const isControlledPersistence = readControlledState !== null;

  // Persisted boolean for the current render. `null` in uncontrolled mode so
  // the re-sync effect below can early-return and leave the localStorage path
  // untouched.
  const persistedValue = readControlledState ? readControlledState() : null;

  // Get initial state from the appropriate persistence source on mount.
  const getInitialState = (): boolean => {
    if (!collapsible) return true;

    // Controlled mode: delegate to caller-provided getter
    if (readControlledState) {
      return readControlledState();
    }

    // Uncontrolled mode: fall back to localStorage
    if (persistState && storageKey) {
      const saved = getLocalStorage<boolean>(storageKey);
      return saved !== null ? saved : defaultExpanded;
    }

    return defaultExpanded;
  };

  const [isExpanded, setIsExpanded] = useState(getInitialState);
  const hasMounted = useRef(false);

  // Load-time re-sync (controlled mode only). The preferences doc may not be
  // loaded at mount, so `getInitialState` seeds the default-open value; once
  // the fetch resolves, `persistedValue` transitions and this effect corrects
  // `isExpanded`. Keyed on the boolean value (not the callback identity), so it
  // never re-runs while the value is unchanged — an in-flight user toggle is
  // never clobbered. Early-returns for uncontrolled usages (`persistedValue`
  // stays `null`), leaving the localStorage path entirely unaffected.
  useEffect(() => {
    if (persistedValue === null) return;
    setIsExpanded(persistedValue);
  }, [persistedValue]);

  // Persist state when it changes — uncontrolled mode falls back to
  // localStorage. Skips the first render to avoid a spurious write-back of
  // the initial value on mount.
  // Controlled mode: onPersistState is called inside handleOpenChange (event-
  // driven) so it never fires on mount or on effect re-runs.
  useEffect(() => {
    if (!collapsible) return;
    if (!hasMounted.current) {
      hasMounted.current = true;
      return;
    }

    if (isControlledPersistence) {
      // Controlled path is handled in handleOpenChange — nothing to do here.
      return;
    }

    if (persistState && storageKey) {
      setLocalStorage(storageKey, isExpanded);
    }
  }, [isExpanded, collapsible, persistState, storageKey, isControlledPersistence]);

  const handleOpenChange = useCallback(
    (open: boolean) => {
      if (!collapsible || required) return;
      setIsExpanded(open);

      // Controlled persistence: fire the callback on user interaction only —
      // never on mount or effect re-runs.
      if (sectionId && onPersistState && persistState) {
        onPersistState(sectionId, open);
      }

      // Announce to screen readers
      setAnnouncement(
        `${title || "Section"} ${open ? "expanded" : "collapsed"}`,
      );
      setTimeout(() => setAnnouncement(""), 1000);

      // If collapsing, return focus to button
      if (!open && buttonRef.current) {
        buttonRef.current.focus();
      }
    },
    [collapsible, required, sectionId, onPersistState, persistState, title],
  );

  // Non-collapsible or no title: render simple border
  if (!collapsible || !title) {
    return (
      <div
        className={`p-4 mb-2 bg-primary rounded-lg border border-third-darker ${className}`}
      >
        <div>{children}</div>
      </div>
    );
  }

  // Badge classes
  const getBadgeClasses = () => {
    const baseClasses = "px-2 py-1 rounded text-xs font-medium";
    if (badge?.status === "complete")
      return `${baseClasses} bg-green-600/80 text-white`;
    if (badge?.status === "incomplete")
      return `${baseClasses} bg-yellow-600/80 text-white`;
    if (badge?.status === "info")
      return `${baseClasses} bg-blue-600/80 text-white`;
    return `${baseClasses} bg-gray-600/80 text-white`;
  };

  // Action button classes
  const getActionButtonClasses = (
    variant: string = "primary",
    disabled?: boolean,
  ) => {
    const baseClasses =
      "inline-flex items-center gap-1.5 px-2 py-2 rounded-md text-xs font-medium transition-colors h-[auto] focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 focus:ring-offset-gray-800";

    if (disabled) {
      return `${baseClasses} opacity-50 cursor-not-allowed`;
    }

    if (variant === "primary") {
      return `${baseClasses} bg-blue-600 text-white hover:bg-blue-700 active:bg-blue-800`;
    }
    if (variant === "secondary") {
      return `${baseClasses} bg-gray-600 text-white hover:bg-gray-700 active:bg-gray-800`;
    }
    // ghost
    return `${baseClasses} text-gray-300 hover:bg-gray-700/50 active:bg-gray-700/70`;
  };

  // Collapsible with title
  return (
    <Collapsible
      open={isExpanded}
      onOpenChange={handleOpenChange}
      disabled={required}
      className="w-full"
    >
      <div
        className={`mb-2 bg-primary rounded-lg border border-third-darker ${className}`}
        data-section-id={sectionId}
        data-page-key={pageKey}
      >
        {/* Screen reader announcements */}
        <div aria-live="polite" aria-atomic="true" className="sr-only">
          {announcement}
        </div>

        {/* Header */}
        <div className="px-4 py-3 rounded-t-lg">
          {/* Desktop: Single row */}
          <div className="hidden sm:flex items-center gap-3">
            {/* Title + Badge */}
            <div className="flex items-center gap-3 flex-1">
              <h3
                id={sectionId ? `section-heading-${sectionId}` : undefined}
                className=" font-semibold text-secondary uppercase"
              >
                {title}
              </h3>

              {required && (
                <span className="text-red-500 text-sm" aria-label="required">
                  *
                </span>
              )}

              {badge && (
                <span
                  className={getBadgeClasses()}
                  aria-label={
                    badge.text ||
                    (badge.count !== undefined
                      ? `${badge.count} items`
                      : badge.status)
                  }
                >
                  {badge.text ||
                    (badge.count !== undefined
                      ? `${badge.count}`
                      : badge.status)}
                </span>
              )}
            </div>

            {/* Header Actions */}
            {headerActions.length > 0 && (
              <div className="flex items-center gap-2">
                {headerActions.map((action, index) => (
                  <button
                    key={index}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!action.disabled) {
                        action.onClick();
                      }
                    }}
                    disabled={action.disabled}
                    className={getActionButtonClasses(
                      action.variant,
                      action.disabled,
                    )}
                    aria-label={action.label}
                  >
                    {action.icon && <action.icon className="w-4 h-4" />}
                    <span>{action.label}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Custom Header Content */}
            {headerContent && (
              <div className="flex items-center gap-2">{headerContent}</div>
            )}

            {/* Collapse Button */}
            {!required && (
              <CollapsibleTrigger asChild>
                <SolidButton
                  ref={buttonRef}
                  className="cursor-pointer bg-transparent dark:bg-transparent hover:bg-transparent dark:hover:bg-transparent p-1"
                  aria-label={`${
                    isExpanded ? "Collapse" : "Expand"
                  } ${title} section`}
                >
                  <HiChevronDown
                    className={`!w-7 !h-7 text-secondary transition-transform duration-200 ${
                      isExpanded ? "rotate-180" : "rotate-0"
                    }`}
                    aria-hidden="true"
                  />
                </SolidButton>
              </CollapsibleTrigger>
            )}
          </div>

          {/* Mobile: Single row */}
          <div className="flex sm:hidden items-center gap-2">
            {/* Left: Title + Badge */}
            <div className="flex items-center gap-2 min-w-0 flex-1">
              <h3 className="text-lg font-semibold text-gray-100 truncate">{title}</h3>

              {required && (
                <span className="text-red-500 text-sm" aria-label="required">
                  *
                </span>
              )}

              {badge && (
                <span className={getBadgeClasses()}>
                  {badge.count !== undefined
                    ? `${badge.count}`
                    : badge.status}
                </span>
              )}
            </div>

            {/* Right: Actions + Header Content + Collapse */}
            <div className="flex items-center gap-1 shrink-0">
              {headerActions.map((action, index) => (
                <button
                  key={index}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!action.disabled) {
                      action.onClick();
                    }
                  }}
                  disabled={action.disabled}
                  className={getActionButtonClasses(
                    action.variant,
                    action.disabled,
                  )}
                  aria-label={action.label}
                >
                  {action.icon && <action.icon className="w-4 h-4" />}
                  <span className="sr-only">{action.label}</span>
                </button>
              ))}

              {headerContent}

              {!required && (
                <CollapsibleTrigger asChild>
                  <button
                    ref={buttonRef}
                    type="button"
                    className="flex items-center justify-center p-1 bg-transparent hover:bg-transparent transition-colors min-w-[44px] min-h-[44px]"
                    aria-label={`${
                      isExpanded ? "Collapse" : "Expand"
                    } ${title} section`}
                  >
                    <HiChevronDown
                      className={`!w-7 !h-7 text-secondary transition-transform duration-200 ${
                        isExpanded ? "rotate-180" : "rotate-0"
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                </CollapsibleTrigger>
              )}
            </div>
          </div>
        </div>

        {/* Content */}
        <CollapsibleContent className="overflow-hidden data-[state=open]:animate-collapsible_down data-[state=closed]:animate-collapsible_up">
          <div className="p-4 pt-1">{children}</div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}

export { SectionBorder };
export type { SectionBorderProps, BadgeConfig, HeaderAction };
