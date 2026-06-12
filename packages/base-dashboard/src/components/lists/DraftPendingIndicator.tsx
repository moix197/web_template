"use client";

import { FaSpinner } from "@react-icons/all-files/fa/FaSpinner";

const LABELS = {
    noDraft: { en: "No draft yet", es: "Sin borrador aún" },
    generating: { en: "Draft generating…", es: "Generando borrador…" },
} as const;

interface DraftPendingIndicatorProps {
    status: string | null;
    locale?: "en" | "es";
}

function DraftPendingIndicator({
    status,
    locale = "en",
}: DraftPendingIndicatorProps) {
    if (!status) {
        return (
            <div className="flex items-center gap-2 rounded-md border border-dashed border-gray-300 bg-gray-50 px-4 py-3 text-sm text-gray-500">
                {LABELS.noDraft[locale]}
            </div>
        );
    }

    return (
        <div className="flex items-center gap-2 rounded-md border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-700">
            <FaSpinner className="animate-spin shrink-0" />
            <span>
                {LABELS.generating[locale]}{" "}
                <span className="font-mono text-xs opacity-70">({status})</span>
            </span>
        </div>
    );
}

export { DraftPendingIndicator };
