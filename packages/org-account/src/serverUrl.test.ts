import { expect, it } from "vite-plus/test";

import { readServerUrl } from "./serverUrl.ts";

it("accepts HTTPS, or HTTP on this computer, and refuses the rest", () => {
  expect(readServerUrl(undefined)).toBeNull();
  expect(readServerUrl("https://rolegate.example.com")?.host).toBe("rolegate.example.com");
  expect(readServerUrl("http://127.0.0.1:4000")?.port).toBe("4000");
  for (const url of [
    "http://rolegate.example.com",
    "http://127.0.0.1.evil.example",
    "file:///x",
    "x",
  ]) {
    expect(() => readServerUrl(url)).toThrow("ROLEGATE_SERVER_URL");
  }
});
