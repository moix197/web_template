import { useCallback, useEffect, useRef, useState } from "react";

const LOOK_EVERY_MS = 5_000;
const GIVE_UP_AFTER_MS = 3 * 60 * 1_000;

/**
 * PayPal activates a subscription by a message of its own, some seconds after
 * the customer approved it. Call the returned function at the approval: from
 * then on `reload` runs every few seconds until `current` is another one. None
 * (`null`) is not another one: a list that could not be read is empty too.
 */
export function useAwaitActivation(current: string | null, reload: () => void): () => void {
    const [awaited, setAwaited] = useState<{ previous: string | null } | null>(null);
    const latestReload = useRef(reload);
    useEffect(() => {
        latestReload.current = reload;
    });

    const isWaiting = awaited !== null && (current === null || awaited.previous === current);
    useEffect(() => {
        if (!isWaiting) return;
        const look = setInterval(() => latestReload.current(), LOOK_EVERY_MS);
        const giveUp = setTimeout(() => setAwaited(null), GIVE_UP_AFTER_MS);
        return () => {
            clearInterval(look);
            clearTimeout(giveUp);
            // Reached: going back to the earlier plan later must not start this again.
            setAwaited((latest) => (latest === awaited ? null : latest));
        };
    }, [awaited, isWaiting]);

    return useCallback(() => setAwaited({ previous: current }), [current]);
}
