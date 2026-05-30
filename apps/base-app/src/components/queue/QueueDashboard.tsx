"use client";

// Pure presentation component for the queue management dashboard. Accepts
// callbacks only — no business logic, no direct fetch, no redirects.
// Destructive actions are dispatched via `onAction`, which the page wires to
// a confirmation dialog before issuing the request.

import { SolidButton } from "@moix197/base-ui";
import type { SanitizedJobSummary } from "@moix197/queue";
import type { QueuePollingData } from "@/hooks/useQueuePolling";
import { interpolate, uiStrings, useLocale } from "@moix197/i18n";

export type QueueActionKind = "drain" | "retry" | "remove";

export interface QueueActionRequest {
    action: QueueActionKind;
    queueName: string;
    jobId?: string;
}

interface QueueDashboardProps {
    data: QueuePollingData | null;
    loading: boolean;
    error: string | null;
    onAction: (req: QueueActionRequest) => void;
    onRefresh: () => void;
}

function QueueDashboard({
    data,
    loading,
    error,
    onAction,
    onRefresh,
}: QueueDashboardProps) {
    const { locale } = useLocale();
    const available = data?.available !== false;
    const activeCount = data?.activeCount ?? 0;
    const queues = data?.queues ?? [];
    const queueNames = data?.queueNames ?? [];

    return (
        <div className="p-6 space-y-6">
            <div className="flex items-center justify-between">
                <div>
                    <h1 className="text-2xl font-semibold">{uiStrings.queue.queueManagement[locale]}</h1>
                    <p className="text-sm text-gray-500">
                        {uiStrings.queue.liveView[locale]}
                    </p>
                </div>
                <div className="flex items-center gap-3">
                    <HealthBadge available={available} error={error} />
                    <SolidButton onClick={onRefresh}>{uiStrings.common.refresh[locale]}</SolidButton>
                </div>
            </div>

            <ActiveCounter
                activeCount={activeCount}
                loading={loading}
                available={available}
            />

            {!available && (
                <div className="border border-yellow-300 bg-yellow-50 text-yellow-800 rounded-md p-4 text-sm">
                    {uiStrings.queue.redisUnavailableMessage[locale]}
                </div>
            )}

            {error && (
                <div className="border border-red-300 bg-red-50 text-red-800 rounded-md p-4 text-sm">
                    {interpolate(uiStrings.queue.lastPollFailed[locale], { error })}
                </div>
            )}

            <QueueActions
                queueNames={queueNames}
                onAction={onAction}
                disabled={!available}
            />

            <JobsTable jobs={queues} onAction={onAction} disabled={!available} />
        </div>
    );
}

function HealthBadge({
    available,
    error,
}: {
    available: boolean;
    error: string | null;
}) {
    const { locale } = useLocale();
    const label = !available
        ? uiStrings.queue.redisUnavailable[locale]
        : error
          ? uiStrings.queue.degraded[locale]
          : uiStrings.queue.healthy[locale];
    const color = !available
        ? "bg-red-100 text-red-800"
        : error
          ? "bg-yellow-100 text-yellow-800"
          : "bg-green-100 text-green-800";
    return (
        <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-medium ${color}`}
        >
            {label}
        </span>
    );
}

function ActiveCounter({
    activeCount,
    loading,
    available,
}: {
    activeCount: number;
    loading: boolean;
    available: boolean;
}) {
    const { locale } = useLocale();
    return (
        <div className="rounded-md border bg-white p-4 shadow-sm dark:bg-gray-800 dark:border-gray-700">
            <div className="text-sm text-gray-500 dark:text-gray-400">
                {uiStrings.queue.activeJobs[locale]}
            </div>
            <div className="mt-1 text-3xl font-semibold">
                {loading && !available ? "—" : activeCount}
            </div>
        </div>
    );
}

function QueueActions({
    queueNames,
    onAction,
    disabled,
}: {
    queueNames: readonly string[];
    onAction: (req: QueueActionRequest) => void;
    disabled: boolean;
}) {
    const { locale } = useLocale();
    if (queueNames.length === 0) return null;
    return (
        <div className="rounded-md border bg-white p-4 shadow-sm dark:bg-gray-800 dark:border-gray-700">
            <div className="text-sm font-medium mb-3">{uiStrings.queue.drainAQueue[locale]}</div>
            <div className="flex flex-wrap gap-2">
                {queueNames.map((name) => (
                    <SolidButton
                        key={name}
                        onClick={() =>
                            onAction({ action: "drain", queueName: name })
                        }
                        disabled={disabled}
                        className="!bg-orange-500 hover:!bg-orange-600 disabled:opacity-40"
                    >
                        {interpolate(uiStrings.queue.drainQueue[locale], { queueName: name })}
                    </SolidButton>
                ))}
            </div>
        </div>
    );
}

function JobsTable({
    jobs,
    onAction,
    disabled,
}: {
    jobs: SanitizedJobSummary[];
    onAction: (req: QueueActionRequest) => void;
    disabled: boolean;
}) {
    const { locale } = useLocale();
    if (jobs.length === 0) {
        return (
            <div className="rounded-md border bg-white p-6 text-center text-sm text-gray-500 dark:bg-gray-800 dark:border-gray-700">
                {uiStrings.queue.noJobsToDisplay[locale]}
            </div>
        );
    }
    return (
        <div className="overflow-x-auto rounded-md border bg-white shadow-sm dark:bg-gray-800 dark:border-gray-700">
            <table className="min-w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-900">
                    <tr>
                        <Th>{uiStrings.queue.queue[locale]}</Th>
                        <Th>{uiStrings.queue.jobId[locale]}</Th>
                        <Th>{uiStrings.queue.name[locale]}</Th>
                        <Th>{uiStrings.queue.state[locale]}</Th>
                        <Th>{uiStrings.queue.attempts[locale]}</Th>
                        <Th>{uiStrings.queue.failedReason[locale]}</Th>
                        <Th className="text-right">{uiStrings.queue.actions[locale]}</Th>
                    </tr>
                </thead>
                <tbody>
                    {jobs.map((job) => (
                        <tr
                            key={`${job.queueName}:${job.id}`}
                            className="border-t dark:border-gray-700"
                        >
                            <Td>{job.queueName}</Td>
                            <Td>
                                <code className="text-xs">{job.id}</code>
                            </Td>
                            <Td>{job.name}</Td>
                            <Td>
                                <StateBadge state={job.state} />
                            </Td>
                            <Td>{job.attemptsMade}</Td>
                            <Td>
                                <span className="text-xs text-gray-600 dark:text-gray-300">
                                    {job.failedReason ?? "—"}
                                </span>
                            </Td>
                            <Td className="text-right">
                                <div className="inline-flex gap-2">
                                    {job.state === "failed" && (
                                        <SolidButton
                                            onClick={() =>
                                                onAction({
                                                    action: "retry",
                                                    queueName: job.queueName,
                                                    jobId: job.id,
                                                })
                                            }
                                            disabled={disabled}
                                            className="!bg-blue-600 hover:!bg-blue-700 !text-xs !px-2 !py-1"
                                        >
                                            {uiStrings.queue.retryJob[locale]}
                                        </SolidButton>
                                    )}
                                    <SolidButton
                                        onClick={() =>
                                            onAction({
                                                action: "remove",
                                                queueName: job.queueName,
                                                jobId: job.id,
                                            })
                                        }
                                        disabled={disabled}
                                        className="!bg-red-600 hover:!bg-red-700 !text-xs !px-2 !py-1"
                                    >
                                        {uiStrings.queue.removeJob[locale]}
                                    </SolidButton>
                                </div>
                            </Td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function Th({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <th
            className={`px-4 py-2 text-left text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-300 ${className ?? ""}`}
        >
            {children}
        </th>
    );
}

function Td({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) {
    return (
        <td className={`px-4 py-2 align-middle ${className ?? ""}`}>
            {children}
        </td>
    );
}

function StateBadge({ state }: { state: string }) {
    const color =
        state === "completed"
            ? "bg-green-100 text-green-800"
            : state === "failed"
              ? "bg-red-100 text-red-800"
              : state === "active"
                ? "bg-blue-100 text-blue-800"
                : "bg-gray-100 text-gray-800";
    return (
        <span
            className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${color}`}
        >
            {state}
        </span>
    );
}

export { QueueDashboard };
