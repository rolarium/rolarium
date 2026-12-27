const LOOPBACK = new Set(["127.0.0.1", "[::1]", "localhost"]);

/** HTTPS, or HTTP on this computer: the session token travels on this address. */
export function readServerUrl(value: string | undefined): URL | null {
  if (!value) return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  if (url?.protocol === "https:" || (url?.protocol === "http:" && LOOPBACK.has(url.hostname))) {
    return url;
  }
  // Falling back to the demo roles would hide the mistake.
  throw new Error(`L'indirizzo del server Rolegate deve iniziare con https://: ${value}`);
}
