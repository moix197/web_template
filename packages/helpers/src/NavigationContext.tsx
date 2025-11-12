"use client";
import { createContext, useContext, useMemo, ReactNode } from "react";

/**
 * NavigationContext - Framework-agnostic navigation interface
 *
 * This context provides a generic interface for route prefetching that can work
 * with any router implementation (Next.js, React Router, etc.).
 *
 * The app layer provides the concrete implementation (e.g., Next.js router.prefetch),
 * while packages like base-ui, dashboard, and forms can use this generic interface
 * without importing framework-specific code.
 *
 * @example
 * // In app layout (Next.js):
 * import { useRouter } from 'next/navigation';
 * import { NavigationProvider } from '@moix197/helpers';
 *
 * function Layout({ children }) {
 *   const router = useRouter();
 *   return (
 *     <NavigationProvider prefetch={(href) => router.prefetch(href)}>
 *       {children}
 *     </NavigationProvider>
 *   );
 * }
 *
 * @example
 * // In any component (framework-agnostic):
 * import { useNavigationPrefetch } from '@moix197/helpers';
 *
 * function MyComponent() {
 *   const prefetchRoute = useNavigationPrefetch();
 *
 *   const handleMouseEnter = () => {
 *     prefetchRoute('/dashboard/projects/123');
 *   };
 * }
 */

interface NavigationContextType {
    prefetch: (href: string) => void;
}

const NavigationContext = createContext<NavigationContextType>({
    prefetch: () => {
        // No-op by default (safe fallback if provider not used)
        // This prevents errors when components use the hook outside a provider
    },
});

/**
 * Hook to access navigation prefetch functionality
 *
 * @returns A function to prefetch routes
 *
 * @example
 * const prefetchRoute = useNavigationPrefetch();
 * prefetchRoute('/dashboard/tasks'); // Prefetches the route
 */
export const useNavigationPrefetch = () => {
    const context = useContext(NavigationContext);
    return context.prefetch;
};

/**
 * Provider component that wraps the app with navigation functionality
 *
 * @param prefetch - Function to prefetch routes (e.g., Next.js router.prefetch)
 * @param children - Child components
 *
 * @example
 * <NavigationProvider prefetch={(href) => router.prefetch(href)}>
 *   <App />
 * </NavigationProvider>
 */
export const NavigationProvider = ({
    children,
    prefetch,
}: {
    children: ReactNode;
    prefetch: (href: string) => void;
}) => {
    // Memoize the provider value to prevent unnecessary re-renders
    // and maintain Next.js RSC caching
    const value = useMemo(() => ({ prefetch }), [prefetch]);

    return (
        <NavigationContext.Provider value={value}>
            {children}
        </NavigationContext.Provider>
    );
};
