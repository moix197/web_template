import { reportApiResponse } from "./sessionInvalidation";

/*
 * `getCall` / `postCall` resolve to the parsed JSON body as `unknown`: nothing
 * validates it here, so callers read it with `readProperty` (or narrow it)
 * instead of trusting a declared shape.
 */

async function getCall(
	url: string,
	params: Record<string, unknown> | null = null,
	method: "GET" | "DELETE" = "GET",
	contentType = { "Content-Type": "application/json" }
): Promise<unknown> {
	let queryString = "";

	if (params) {
		queryString = new URLSearchParams(
			Object.entries(params).map(([key, value]) => [key, String(value)])
		).toString();
		queryString = `?${queryString}`;
	}
	try {
		const response = await fetch(url + queryString, {
			method,
			headers: {
				...contentType,
			},
		});

		const data: unknown = await response.json();
		reportApiResponse(response.status, data);
		return data;
	} catch (error) {
		return {
			err: true,
			error: "We couldn't proceed the call to the api",
		};
	}
}

async function postCall(
	url: string,
	content: Record<string, unknown> | string,
	type = "json",
	contentType = { "Content-Type": "application/json" }
): Promise<unknown> {
	try {
		const response = await fetch(url, {
			method: "POST",
			headers: {
				...contentType,
			},
			body: type === "json" ? JSON.stringify(content) : String(content),
		});

		const data: unknown = await response.json();
		reportApiResponse(response.status, data);
		return data;
	} catch (error) {
		return {
			err: true,
			error: "We couldn't complete the call to the api",
		};
	}
}

function mergeObjects<T extends object, U extends object>(
	obj1: T,
	obj2: U
): T & U {
	// Unchecked: starts as U; the loop below adds T's keys that obj2 lacks.
	const merged = { ...obj2 } as T & U;

	for (const key in obj1) {
		if (!(key in obj2)) {
			Reflect.set(merged, key, obj1[key]);
		}
	}

	return merged;
}

function delay(time: number = 0): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, time);
	});
}

function debounce(
	valueWhenChecked: { current: unknown },
	valueNow: string | number,
	delay = 300,
	cb: () => void,
	prevDebounce: { timeoutId?: ReturnType<typeof setTimeout> }
) {
	clearTimeout(prevDebounce.timeoutId);
	prevDebounce.timeoutId = undefined;

	valueWhenChecked.current = valueNow;

	prevDebounce.timeoutId = setTimeout(function () {
		if (valueNow == "" || parseFloat(String(valueNow)) == 0) return;
		if (valueNow == valueWhenChecked.current) {
			cb();
		}
	}, delay);
}

export { getCall, postCall, mergeObjects, delay, debounce };
