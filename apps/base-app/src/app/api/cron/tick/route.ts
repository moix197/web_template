import { NextResponse } from "next/server";
import { readPropertyStrict, timingSafeEqual } from "@moix197/helpers";
import { getInternalSecret } from "@moix197/helpers/src/server/appSecrets";
import { QueueManager, isInlineQueueDriver } from "@moix197/queue/server";
import { ensureWorkersReady } from "@/config/setupWorkers";
import { ensureSystemBootstrap } from "@/lib/systemBootstrap";

/**
 * Scheduler entry point for QUEUE_DRIVER=inline (serverless).
 *
 * Runs every registered recurring job whose cron schedule fired in the last
 * `window` minutes. Call it every 5 minutes from an external scheduler
 * (QStash, cron-job.org) and once a day from the Vercel cron backstop
 * (vercel.json, window=1440). Overlapping windows are safe: each cron
 * occurrence is claimed once in Mongo (recurringjobruns) before it runs.
 *
 * Auth: `Authorization: Bearer ${CRON_SECRET}` (Vercel Cron sends it
 * automatically when CRON_SECRET is set). Off Vercel an unset CRON_SECRET is
 * derived from APP_SECRET; on Vercel it must be set explicitly.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_WINDOW_MINUTES = 1440;

function isAuthorized(req: Request): boolean {
    const secret = getInternalSecret("CRON_SECRET");
    if (!secret) {
        console.warn("[CronTick] CRON_SECRET is not set (nor derivable from APP_SECRET); rejecting request");
        return false;
    }

    return timingSafeEqual(req.headers.get("authorization") ?? "", `Bearer ${secret}`);
}

function getWindowMinutes(req: Request): number {
    const raw =
        new URL(req.url).searchParams.get("window") ??
        process.env.CRON_TICK_WINDOW_MINUTES ??
        "5";
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 1) return 5;
    return Math.min(parsed, MAX_WINDOW_MINUTES);
}

async function handleTick(req: Request) {
    if (!isAuthorized(req)) {
        return NextResponse.json({ err: true, message: "Unauthorized" }, { status: 401 });
    }

    if (!isInlineQueueDriver()) {
        return NextResponse.json(
            {
                err: true,
                message: "Cron tick requires QUEUE_DRIVER=inline; BullMQ schedules its own repeat jobs",
            },
            { status: 409 }
        );
    }

    // Detail only after auth (same as the worker-setup failure below)
    try {
        await ensureSystemBootstrap();
    } catch (error) {
        return NextResponse.json(
            { err: true, message: `System bootstrap failed: ${readPropertyStrict(error, "message")}` },
            { status: 500 }
        );
    }

    try {
        await ensureWorkersReady();
    } catch (error) {
        console.error("[CronTick] Worker setup failed:", error);
        return NextResponse.json(
            { err: true, message: `Worker setup failed: ${readPropertyStrict(error, "message")}` },
            { status: 500 }
        );
    }

    if (QueueManager.getWorkerStatus().length === 0) {
        return NextResponse.json(
            { err: true, message: "No job processors registered; check worker setup logs" },
            { status: 500 }
        );
    }

    const windowMinutes = getWindowMinutes(req);
    const results = await QueueManager.runDueRecurringJobs(new Date(), windowMinutes);
    const failed = results.filter((r) => r.status === "failed").length;

    console.log(`[CronTick] window=${windowMinutes}m ran=${results.length} failed=${failed}`);

    return NextResponse.json({
        err: false,
        windowMinutes,
        registered: QueueManager.getInlineRecurringJobs().length,
        ran: results.length,
        failed,
        results,
    });
}

export const GET = handleTick;
export const POST = handleTick;
