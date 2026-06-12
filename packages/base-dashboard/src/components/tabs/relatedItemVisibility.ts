/**
 * Returns true when a related item should be suppressed from the current
 * nested-related context (i.e. when the item opts-out of nested display
 * and the parent does not provide its own dedicated tab for it).
 */
export function shouldSuppressWhenNested(
  item: { hideWhenNestedRelated?: boolean },
  parentHasOwnTab?: boolean
): boolean {
  return !!item.hideWhenNestedRelated && !parentHasOwnTab;
}
