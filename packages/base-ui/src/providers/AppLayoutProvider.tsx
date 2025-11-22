"use client";

import {
    createContext,
    useContext,
    useState,
    ReactNode,
    useCallback,
} from "react";

interface AppLayoutState {
    isMobileNavOpen: boolean;
    // Future: Add other UI state here
    // isQuickActionsOpen: boolean;
    // isSidebarCollapsed: boolean;
}

interface AppLayoutContextType {
    state: AppLayoutState;
    toggleMobileNav: () => void;
    setMobileNavOpen: (isOpen: boolean) => void;
    // Future: Add other actions here
    // toggleQuickActions: () => void;
}

const AppLayoutContext = createContext<AppLayoutContextType | undefined>(
    undefined
);

interface AppLayoutProviderProps {
    children: ReactNode;
}

export function AppLayoutProvider({ children }: AppLayoutProviderProps) {
    const [state, setState] = useState<AppLayoutState>({
        isMobileNavOpen: false,
    });

    const toggleMobileNav = useCallback(() => {
        setState((prev) => ({
            ...prev,
            isMobileNavOpen: !prev.isMobileNavOpen,
        }));
    }, []);

    const setMobileNavOpen = useCallback((isOpen: boolean) => {
        setState((prev) => ({
            ...prev,
            isMobileNavOpen: isOpen,
        }));
    }, []);

    return (
        <AppLayoutContext.Provider
            value={{
                state,
                toggleMobileNav,
                setMobileNavOpen,
            }}
        >
            {children}
        </AppLayoutContext.Provider>
    );
}

export function useAppLayout() {
    const context = useContext(AppLayoutContext);
    if (context === undefined) {
        throw new Error(
            "useAppLayout must be used within an AppLayoutProvider"
        );
    }
    return context;
}
