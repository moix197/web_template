// Loaded with `node -r` before the app under test, never by the app itself, so
// production has no switch that could point payments somewhere else.
//  - PayPal's addresses lead to the stand-in.
//  - Every other connection that is not one of the test's own ports is refused.
//  - The app stops when a settings file added a setting the test did not make up.
//  - The app stops when the test run that started it is gone.
"use strict";
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");

const LOCAL_HOSTS = ["127.0.0.1", "localhost", "::1"];
const PAYPAL_HOSTS = ["api.sandbox.paypal.com", "api-m.sandbox.paypal.com"];
const allowedPorts = process.env.E2E_ALLOWED_PORTS.split(",").map(Number);
const paypalPort = Number(process.env.E2E_PAYPAL_PORT);
const givenSettings = new Set(Object.keys(process.env));

/** `connect(options)`, `connect(port, host)` or Node's internal `connect([options, callback])`. */
function readTarget(args) {
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    if (typeof first === "object" && first !== null) return { path: first.path, port: Number(first.port), host: first.host ?? "localhost" };
    if (typeof first === "string" && !/^\d+$/.test(first)) return { path: first };
    return { port: Number(first), host: typeof args[1] === "string" ? args[1] : "localhost" };
}

const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function guardedConnect(...args) {
    const { path, port, host } = readTarget(args);
    if (!path && LOCAL_HOSTS.includes(host) && allowedPorts.includes(port)) return connect.apply(this, args);
    const target = path ?? `${host}:${port}`;
    console.error(`[e2e] refused a connection to ${target}`);
    process.nextTick(() => this.destroy(new Error(`The browser tests refuse connections to ${target}`)));
    return this;
};

const requestHttps = https.request;
https.request = function guardedRequest(...args) {
    const [options, ...rest] = args;
    if (!PAYPAL_HOSTS.includes(options?.hostname ?? options?.host)) return requestHttps.apply(this, args);
    return http.request({ ...options, protocol: "http:", host: "127.0.0.1", hostname: "127.0.0.1", port: paypalPort, agent: undefined }, ...rest);
};

const fetchAnywhere = globalThis.fetch;
globalThis.fetch = function guardedFetch(input, init) {
    const url = new URL(input instanceof Request ? input.url : input);
    if (!PAYPAL_HOSTS.includes(url.hostname)) return fetchAnywhere(input, init);
    const standIn = `http://127.0.0.1:${paypalPort}${url.pathname}${url.search}`;
    return fetchAnywhere(input instanceof Request ? new Request(standIn, input) : standIn, init);
};

const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function guardedListen(...args) {
    const added = Object.keys(process.env).filter((name) => !givenSettings.has(name) && !/^(__)?NEXT_/.test(name));
    if (added.length > 0) {
        console.error(`[e2e] these settings do not come from the test: ${added.join(", ")}`);
        process.exit(1);
    }
    return listen.apply(this, args);
};

process.stdin.on("end", () => process.exit(0)).on("error", () => process.exit(0)).resume();
