"use client";

import { Avatar } from "../avatars/Avatar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { uiStrings, useLocale, interpolate } from "@moix197/i18n";

interface UserMenuProps {
    /** Session user fields; Auth.js leaves any of them `null` / unset when unknown. */
    user: {
        name?: string | null;
        email?: string | null;
        image?: string | null;
    };
    onSettingsClick?: () => void;
    onLogout: () => void;
}

function UserMenu({ user, onSettingsClick, onLogout }: UserMenuProps) {
    const { locale } = useLocale();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    aria-label={interpolate(uiStrings.nav.userMenuFor[locale], { name: user.name })}
                    className="cursor-pointer rounded-full p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-third"
                >
                    <Avatar
                        img={user.image ?? undefined}
                        name={user.name ?? undefined}
                        className="h-8 w-8 ring-2 ring-third-darker"
                    />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" side="bottom" sideOffset={8} className="w-56 cursor-pointer">
                <DropdownMenuLabel className="font-normal">
                    <div className="flex items-center gap-2.5">
                        <Avatar
                            img={user.image ?? undefined}
                            name={user.name ?? undefined}
                            className="h-9 w-9 ring-2 ring-third-darker"
                        />
                        <div className="flex flex-col gap-0.5 min-w-0">
                            <span className="text-sm font-medium text-primary dark:text-secondary truncate">
                                {user.name}
                            </span>
                            <span className="text-xs text-muted-foreground truncate">
                                {user.email}
                            </span>
                        </div>
                    </div>
                </DropdownMenuLabel>
                {onSettingsClick && (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={onSettingsClick}>
                            {uiStrings.nav.accountSettings[locale]}
                        </DropdownMenuItem>
                    </>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={onLogout}>
                    {uiStrings.auth.logOut[locale]}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

export { UserMenu };
