"use client";

import { useCallback } from "react";
import { SectionBorder, type SectionBorderProps } from "@moix197/base-ui";
import { getBoxState, buildBoxPatch, type BoxPatch } from "@moix197/helpers";
import { useUserPreferences } from "../hooks/useUserPreferences";

/**
 * Props for {@link PersistentSection}.
 *
 * Identical to {@link SectionBorderProps} except the controlled-persistence
 * plumbing (`getPersistedState` / `onPersistState` / `persistState`) is owned
 * by the wrapper, and `sectionId` is required — it keys the box state in the
 * flat `boxes` map of the user's preferences document. **The `sectionId` must
 * be globally unique per user+tenant**; colliding ids cause unrelated boxes to
 * share collapse state.
 */
export type PersistentSectionProps = Omit<
    SectionBorderProps,
    "getPersistedState" | "onPersistState" | "persistState"
> & { sectionId: string };

/**
 * DB-backed collapsible section. A thin wrapper around {@link SectionBorder}
 * that wires box collapse state to the tenant-scoped `userPreferences`
 * document instead of localStorage.
 *
 * No provider is required: `useUserPreferences` is backed by
 * `useDashboardData`, whose in-flight dedup means a single GET per tenant per
 * session regardless of how many `PersistentSection`s render on a page.
 *
 * State is sparse — only closed boxes are stored (`{ boxes.<id>: false }`); an
 * absent key means open. Boxes therefore default open; the sparse model cannot
 * encode "default-closed and never toggled".
 */
export function PersistentSection({
    sectionId,
    ...rest
}: PersistentSectionProps) {
    const { preferences, updatePreference, isLoading } = useUserPreferences();

    const getPersistedState = useCallback(
        (id: string): boolean => getBoxState(preferences, id),
        [preferences],
    );

    const onPersistState = useCallback(
        (id: string, isOpen: boolean) => {
            // Drop writes until the doc has loaded — prevents phantom creates
            // before the user has interacted.
            if (isLoading) return;
            // isOpen is the new expanded state; closed = !isOpen.
            const patch: BoxPatch = buildBoxPatch(id, !isOpen);
            updatePreference(patch);
        },
        [updatePreference, isLoading],
    );

    return (
        <SectionBorder
            {...rest}
            persistState
            sectionId={sectionId}
            getPersistedState={getPersistedState}
            onPersistState={onPersistState}
        />
    );
}
