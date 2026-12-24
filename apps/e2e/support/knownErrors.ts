import type { Response } from "@playwright/test";

/** An error the browser wrote to its console, or an exception of the page. */
export interface PageProblem {
    text: string;
    /** The address the message is about. */
    url: string;
}

/**
 * KNOWN ERROR, to delete with everything that uses it: until notifications work
 * for every role (version 1.2.0), the request for them on the dashboard is
 * refused (403) for everybody but the owner. It is the only page error the
 * tests accept: once from the browser and once from the app, for each refusal.
 */
export const isRefusedNotifications = (response: Response) =>
    response.status() === 403 && /\/api\/getData\?(.*&)?category=notifications(&|$)/.test(response.url());

const APP_MESSAGE = "Error fetching data: You don't have the required permissions to perform that action";

export function withoutRefusedNotifications(problems: PageProblem[], refusedUrls: string[]): PageProblem[] {
    const allowed = [...refusedUrls, ...refusedUrls.map(() => APP_MESSAGE)];
    return problems.filter(({ text, url }) => {
        const index = allowed.indexOf(text === APP_MESSAGE ? APP_MESSAGE : url);
        if (index < 0) return true;
        allowed.splice(index, 1);
        return false;
    });
}
