import { describe, expect, it } from "vitest";
import { createQueryClient } from "../../src/queryClient";

describe("query client", () => {
  const client = createQueryClient();
  const defaults = client.getDefaultOptions();

  it("does not pause queries while the browser reports no network", () => {
    expect(defaults.queries?.networkMode).toBe("always");
    expect(defaults.mutations?.networkMode).toBe("always");
  });

  it("does not retry a request that got no answer, retries other errors once", () => {
    const retry = defaults.queries?.retry as (n: number, e: unknown) => boolean;
    expect(retry(0, new TypeError("Failed to fetch"))).toBe(false);
    expect(retry(0, new Error("500"))).toBe(true);
    expect(retry(1, new Error("500"))).toBe(false);
  });
});
