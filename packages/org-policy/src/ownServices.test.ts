import { expect, it } from "vite-plus/test";

import { withoutT3Services } from "./ownServices.ts";

const OFF = { telemetry: false, updates: { mode: "off" } };

it("turns off T3's services without an administrator's policy", () => {
  expect(withoutT3Services(undefined)).toEqual({
    schemaVersion: 1,
    organization: "Rolarium",
    limits: OFF,
  });
});

it("keeps an administrator's policy, which cannot turn them on again", () => {
  const document = {
    schemaVersion: 1,
    organization: "Example",
    limits: { telemetry: true, webhookTasks: false, updates: { mode: "auto" } },
  } as const;
  expect(withoutT3Services(document)).toEqual({
    ...document,
    limits: { ...OFF, webhookTasks: false },
  });
});

it("keeps an update feed that the administrator chose", () => {
  const updates = { mode: "auto", feedUrl: "https://updates.example.com" } as const;
  const document = { schemaVersion: 1, organization: "Example", limits: { updates } } as const;
  expect(withoutT3Services(document).limits.updates).toEqual(updates);
});
