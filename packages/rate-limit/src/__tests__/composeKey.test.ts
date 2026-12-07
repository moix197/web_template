import { describe, it, expect } from "vitest";
import { composeKey } from "../composeKey";

const fixedPolicy = { strategy: "fixed-window" as const, limit: 10, windowMs: 60_000 };
const slidingPolicy = { strategy: "sliding-window" as const, limit: 10, windowMs: 60_000 };

describe("composeKey", () => {
  it("produces the canonical key format: rl:v1:<strategy>:<prefix>:<parts>", () => {
    const key = composeKey({ strategy: "fixed-window", prefix: "myapi" }, ["user123", "tenant456"]);
    expect(key).toBe("rl:v1:fixed-window:myapi:user123:tenant456");
  });

  it("uses 'default' as prefix when none is supplied", () => {
    const key = composeKey(fixedPolicy, ["abc"]);
    expect(key).toBe("rl:v1:fixed-window:default:abc");
  });

  it("URL-encodes colons in parts to prevent key-space collisions", () => {
    const key = composeKey(fixedPolicy, ["user:evil"]);
    expect(key).toBe("rl:v1:fixed-window:default:user%3Aevil");
  });

  it("strips null bytes from parts", () => {
    const key = composeKey(fixedPolicy, ["user\x00name"]);
    expect(key).toBe("rl:v1:fixed-window:default:username");
  });

  it("replaces empty parts with '_' preserving position", () => {
    const key = composeKey(fixedPolicy, ["tenant1", "", "route"]);
    expect(key).toBe("rl:v1:fixed-window:default:tenant1:_:route");
  });

  it("preserves position of null-byte-only part (becomes '_')", () => {
    const key = composeKey(fixedPolicy, ["\x00\x00"]);
    expect(key).toBe("rl:v1:fixed-window:default:_");
  });

  it("two distinct part arrays with embedded colons do NOT produce the same key", () => {
    // Without sanitization: ["a:b","c"] and ["a","b:c"] would both join to "a:b:c".
    // With sanitization the colons are encoded, so the keys diverge.
    const key1 = composeKey(fixedPolicy, ["a:b", "c"]);
    const key2 = composeKey(fixedPolicy, ["a", "b:c"]);
    expect(key1).not.toBe(key2);
    expect(key1).toBe("rl:v1:fixed-window:default:a%3Ab:c");
    expect(key2).toBe("rl:v1:fixed-window:default:a:b%3Ac");
  });

  it("a literal '%3A' in a part does NOT collide with an encoded colon", () => {
    const encoded = composeKey(fixedPolicy, ["a:b"]);
    const literal = composeKey(fixedPolicy, ["a%3Ab"]);
    expect(literal).not.toBe(encoded);
    expect(literal).toBe("rl:v1:fixed-window:default:a%253Ab");
  });

  it("works with sliding-window strategy name", () => {
    const key = composeKey(slidingPolicy, ["t1"]);
    expect(key).toBe("rl:v1:sliding-window:default:t1");
  });
});
