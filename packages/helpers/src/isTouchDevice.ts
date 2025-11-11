/**
 * Detect if the device supports touch events (mobile/tablet)
 * Used to determine whether to use onMouseEnter or onTouchStart for prefetching
 *
 * @returns {boolean} True if device supports touch, false otherwise
 *
 * @example
 * const isTouch = isTouchDevice();
 * if (isTouch) {
 *   // Use onTouchStart for mobile
 * } else {
 *   // Use onMouseEnter for desktop
 * }
 */
export function isTouchDevice(): boolean {
    if (typeof window === "undefined") return false;
    return "ontouchstart" in window || navigator.maxTouchPoints > 0;
}
