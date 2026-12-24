import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { commitOf, git } from "../template/boundary.mjs";
import { createStartup } from "../template/new-startup.mjs";
import { isGreen, setUp } from "./gitRepos.mjs";

describe("a new startup", () => {
    it("is private, shares the history, and has nothing running before the deploys are off", () => {
        const { base, template } = setUp();
        const originUrl = path.join(base, "startup.git");
        const folder = path.join(base, "startup");
        const steps = [];
        const gh = (args) => {
            if (args[1] === "create") git(base, ["init", "--quiet", "--bare", "--initial-branch=main", originUrl]);
            steps.push(`${args.join(" ")} | pushed=${fs.existsSync(originUrl) && git(originUrl, ["branch"]).includes("main")}`);
            return "PRIVATE\n";
        };
        createStartup({ repo: "me/startup", folder }, { gh, log: vi.fn(), templateUrl: template, originUrl });
        expect(steps.map((step) => step.replace(/^(repo|workflow) (\w+).*\|/, "$1 $2 |").replace(/^api --method \w+ repos\/me\/startup\S* -F (\S+).*\|/, "$1 |"))).toEqual([
            "repo create | pushed=false", "repo view | pushed=false", "enabled=false | pushed=false", "allow_merge_commit=true | pushed=false",
            "workflow disable | pushed=true", "workflow disable | pushed=true", "enabled=true | pushed=true",
        ]);
        expect(git(folder, ["merge-base", "HEAD", "refs/template/tags/v1.0.0"]).trim()).toBe(commitOf(template, "v1.0.0"));
        expect(() => git(folder, ["push", "upstream", "HEAD"])).toThrow();
        expect(isGreen(folder)).toBe(true);
    });
    it("pushes nothing when the repository turns out public", () => {
        const { base, template } = setUp();
        const originUrl = path.join(base, "startup.git");
        git(base, ["init", "--quiet", "--bare", originUrl]);
        expect(() => createStartup({ repo: "me/startup", folder: path.join(base, "startup") }, { gh: () => "PUBLIC\n", log: vi.fn(), templateUrl: template, originUrl })).toThrow("not private");
        expect(git(originUrl, ["branch"])).toBe("");
    });
});
