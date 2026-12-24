import { useEffect, useState } from "react";
import type { DashboardPageSeed } from "@/lib/dashboardSeed";

/** The seed used last in this tab. Browser only: effects never run on the server. */
let usedSeedId: string | null = null;

/**
 * The seed, on the page load it was made for only. The router can show the
 * dashboard layout again later from memory, by then with old data or for
 * someone else who signed in.
 */
export function useSeedOnce(seed: DashboardPageSeed | null): DashboardPageSeed | null {
    const [usable] = useState(() => (seed && seed.id === usedSeedId ? null : seed));
    useEffect(() => {
        if (usable) usedSeedId = usable.id;
    }, [usable]);
    return usable;
}
