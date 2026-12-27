interface Updates {
  readonly mode: "auto" | "off";
  readonly feedUrl?: string;
}

/** The part of T3 Code's managed policy document that we set. */
interface PolicyDocument {
  readonly schemaVersion: 1;
  readonly organization: string;
  readonly limits?: { readonly updates?: Updates };
}

const OWN_POLICY = { schemaVersion: 1, organization: "Rolarium" } as const;

/**
 * Turns off the services that belong to T3: usage data, and updates, which would put T3 Code in our
 * place. An administrator's policy still applies, and can name its own update feed. T3 Connect
 * needs no limit: it exists only in builds made with T3's keys.
 */
export function withoutT3Services<Document extends PolicyDocument>(document: Document | undefined) {
  const updates = document?.limits?.updates;
  return {
    ...(document ?? OWN_POLICY),
    limits: {
      ...(document?.limits as Document["limits"]),
      telemetry: false,
      updates: updates?.feedUrl ? updates : ({ mode: "off" } as const),
    },
  };
}
