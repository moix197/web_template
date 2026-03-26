import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { withTrustLabel } from "../utils/trustLabel.js";
import {
    getPackageRegistry,
    getPackageExports,
    getComponentProps,
} from "../loaders/packageLoader.js";

export function registerPackageResources(server: McpServer): void {
    // -------------------------------------------------------------------------
    // packages://registry — all packages: name, path, description, top exports
    // -------------------------------------------------------------------------
    server.resource("package-registry", "packages://registry", async (_uri) => {
        const payload = withTrustLabel(
            { packages: getPackageRegistry() },
            "static-curated",
            "high"
        );
        return {
            contents: [
                {
                    uri: "packages://registry",
                    text: JSON.stringify(payload, null, 2),
                    mimeType: "application/json",
                },
            ],
        };
    });

    // -------------------------------------------------------------------------
    // packages://helpers — all helpers exports with AST signatures
    // -------------------------------------------------------------------------
    server.resource("package-helpers", "packages://helpers", async (_uri) => {
        const result = getPackageExports("helpers");
        return {
            contents: [
                {
                    uri: "packages://helpers",
                    text: JSON.stringify(result, null, 2),
                    mimeType: "application/json",
                },
            ],
        };
    });

    // -------------------------------------------------------------------------
    // packages://base-ui/components — first-party component exports (shadcn excluded)
    // -------------------------------------------------------------------------
    server.resource(
        "package-base-ui-components",
        "packages://base-ui/components",
        async (_uri) => {
            const result = getPackageExports("base-ui", { group: "first-party" });
            return {
                contents: [
                    {
                        uri: "packages://base-ui/components",
                        text: JSON.stringify(result, null, 2),
                        mimeType: "application/json",
                    },
                ],
            };
        }
    );

    // -------------------------------------------------------------------------
    // packages://base-ui/component/{name} — full prop interface for one component
    // -------------------------------------------------------------------------
    server.resource(
        "package-base-ui-component",
        new ResourceTemplate("packages://base-ui/component/{name}", { list: undefined }),
        async (_uri, params) => {
            const name = params.name as string;
            const props = getComponentProps("base-ui", name);

            const payload =
                props === null
                    ? withTrustLabel(
                          {
                              component: name,
                              error: `COMPONENT_NOT_FOUND: "${name}" not found in @moix197/base-ui first-party exports. If it is a shadcn primitive, use the shadcn MCP tools instead.`,
                          },
                          "ast-parsed",
                          "high"
                      )
                    : withTrustLabel(
                          { component: name, props },
                          "ast-parsed",
                          "high"
                      );

            return {
                contents: [
                    {
                        uri: `packages://base-ui/component/${name}`,
                        text: JSON.stringify(payload, null, 2),
                        mimeType: "application/json",
                    },
                ],
            };
        }
    );

    // -------------------------------------------------------------------------
    // packages://dashboard/hooks — hook exports with signatures
    // -------------------------------------------------------------------------
    server.resource(
        "package-dashboard-hooks",
        "packages://dashboard/hooks",
        async (_uri) => {
            const result = getPackageExports("base-dashboard");
            // Filter to hooks only (exports whose name starts with "use")
            const hooks = result.exports.filter((e) => e.name.startsWith("use"));
            const payload = withTrustLabel(
                {
                    package: result.package,
                    hooks,
                    totalExports: result.exports.length,
                    note: `${hooks.length} hook exports shown (all exports with "use" prefix).`,
                },
                "ast-parsed",
                "high"
            );
            return {
                contents: [
                    {
                        uri: "packages://dashboard/hooks",
                        text: JSON.stringify(payload, null, 2),
                        mimeType: "application/json",
                    },
                ],
            };
        }
    );
}
