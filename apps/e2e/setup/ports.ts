import type { Server } from "node:http";
import net from "node:net";

/** Ports nobody uses now. All are held until the last is found, so none comes twice. */
export async function findFreePorts(count: number): Promise<number[]> {
    const servers = Array.from({ length: count }, () => net.createServer());
    const ports = await Promise.all(servers.map((server) => listenLocally(server)));
    await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    return ports;
}

/** Listens on this computer only and returns the port (0: any free one). */
export function listenLocally(server: net.Server | Server, port = 0): Promise<number> {
    return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => {
            const address = server.address();
            if (address === null || typeof address === "string") reject(new Error("The server has no port"));
            else resolve(address.port);
        });
    });
}
