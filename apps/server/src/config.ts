export const DEFAULT_PORT = 44000;
export const MCP_SERVER_NAME = "minutiae";

export interface ServerSettings {
  port: number;
  token: string;
}

export const DEFAULT_SETTINGS: ServerSettings = { port: DEFAULT_PORT, token: "" };

const TOKEN_PATTERN = /^[0-9a-f]{64}$/;

export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Also takes a whole `Bearer <token>` value, which is what an MCP client config holds. */
export function parseToken(value: string): string | null {
  const token = value.trim().replace(/^Bearer\s+/i, "");
  return TOKEN_PATTERN.test(token) ? token : null;
}

/** Accepts only unprivileged ports so the server never needs elevated rights. */
export function parsePort(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const port = Number(trimmed);
  return port >= 1024 && port <= 65535 ? port : null;
}

/**
 * `data.json` may be edited by hand or synced from elsewhere; the token is pasted into client
 * configs and shell lines, so anything but our own hex format is replaced.
 */
export function normalizeSettings(raw: Record<string, unknown>): {
  settings: ServerSettings;
  changed: boolean;
} {
  const port =
    typeof raw.port === "number" && parsePort(String(raw.port)) !== null ? raw.port : DEFAULT_PORT;
  const token =
    typeof raw.token === "string" && TOKEN_PATTERN.test(raw.token) ? raw.token : generateToken();
  return { settings: { port, token }, changed: port !== raw.port || token !== raw.token };
}
