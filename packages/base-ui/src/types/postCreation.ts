/**
 * Configuration for post-creation navigation behavior
 * Can be added to any category config to control what happens after creating an item
 */
export interface PostCreationBehavior {
    /**
     * What action to take after successful creation
     * - "redirect": Navigate to the newly created item's detail page
     * - "stay": Stay on the creation page (useful for batch creation)
     */
    action: "redirect" | "stay";

    /**
     * Delay in milliseconds before auto-redirect
     * Default: 3000 (3 seconds)
     * Set to 0 for immediate redirect
     * Only applies when action="redirect"
     */
    delay?: number;

    /**
     * Whether to show success toast notification
     * Default: true when action="redirect", false otherwise
     */
    showToast?: boolean;

    /**
     * Whether to clear the form after successful creation
     * Useful for batch creation workflows
     * Only applies when action="stay"
     */
    clearForm?: boolean;
}
