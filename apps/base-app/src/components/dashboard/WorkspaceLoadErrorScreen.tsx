"use client";
import { SolidButton } from "@moix197/base-ui";
import { uiStrings, useLocale } from "@moix197/i18n";
import type { AvailableTenant } from "@/DashboardContext";
import { WorkspaceLoadErrorAlert } from "@/components/WorkspaceLoadErrorAlert";

/** Shown instead of the whole dashboard, menu included, so it brings its own ways out. */
export function WorkspaceLoadErrorScreen({
  error,
  otherWorkspaces,
  onOpenWorkspace,
  onSignOut,
}: {
  error: string;
  otherWorkspaces: AvailableTenant[];
  onOpenWorkspace: (workspace: AvailableTenant) => void;
  onSignOut: () => Promise<void>;
}) {
  const { locale } = useLocale();
  return (
    <div className="flex h-screen bg-primary items-center justify-center p-6">
      <div className="flex w-full max-w-xl flex-col gap-4">
        <WorkspaceLoadErrorAlert error={error} />
        {otherWorkspaces.length > 0 && (
          <section className="flex flex-col gap-2">
            <h2 className="text-sm font-medium text-secondary">{uiStrings.workspace.openAnother[locale]}</h2>
            <ul className="flex max-h-[40vh] flex-col gap-2 overflow-y-auto">
              {otherWorkspaces.map((workspace) => (
                <li key={String(workspace._id)}>
                  <SolidButton className="normal-case" onClick={() => onOpenWorkspace(workspace)}>
                    {workspace.name}
                  </SolidButton>
                </li>
              ))}
            </ul>
          </section>
        )}
        <SolidButton onClick={onSignOut}>{uiStrings.auth.logOut[locale]}</SolidButton>
      </div>
    </div>
  );
}
