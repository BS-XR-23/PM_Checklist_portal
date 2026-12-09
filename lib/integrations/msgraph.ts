import "server-only";

// Microsoft Graph for the Phase 4 integrations. One Entra ID app registration
// does both jobs: staff sign-in (delegated, lib/auth.ts) and the app-only
// calls here (client credentials): creating Teams channels and SharePoint
// folders, and reading Outlook calendars for meeting evidence.
//
// Settings (environment, set by IT once for the whole portal):
//   AZURE_AD_TENANT_ID, AZURE_AD_CLIENT_ID, AZURE_AD_CLIENT_SECRET
//   MS_TEAMS_TEAM_ID        the team project channels are created in
//   MS_SHAREPOINT_SITE_ID   optional: a site for project folders (else the channel's own folder)
//   MS_SHAREPOINT_FOLDER    optional: parent folder in that site's documents (default "Projects")
// Graph application permissions: Channel.Create, ChannelSettings.Read.All,
// Files.ReadWrite.All (or Sites.Selected), Calendars.Read.

export type MicrosoftSettings = {
  tenantId: string;
  clientId: string;
  clientSecret: string;
  teamId: string | null;
  siteId: string | null;
  folder: string;
};

export function microsoftSettings(): MicrosoftSettings | null {
  const tenantId = process.env.AZURE_AD_TENANT_ID?.trim();
  const clientId = process.env.AZURE_AD_CLIENT_ID?.trim();
  const clientSecret = process.env.AZURE_AD_CLIENT_SECRET?.trim();
  if (!tenantId || !clientId || !clientSecret) return null;
  return {
    tenantId,
    clientId,
    clientSecret,
    teamId: process.env.MS_TEAMS_TEAM_ID?.trim() || null,
    siteId: process.env.MS_SHAREPOINT_SITE_ID?.trim() || null,
    folder: (process.env.MS_SHAREPOINT_FOLDER ?? "Projects").trim().replace(/^\/+|\/+$/g, ""),
  };
}

/** What's switched on, for settings pages (never the secret). */
export function microsoftStatus(): { configured: boolean; signIn: boolean; teams: boolean; sharepointSite: boolean; meetings: boolean } {
  const s = microsoftSettings();
  return { configured: !!s, signIn: !!s, teams: !!s?.teamId, sharepointSite: !!s?.siteId, meetings: !!s };
}

const graphBase = () => (process.env.MS_GRAPH_URL || "https://graph.microsoft.com/v1.0").replace(/\/+$/, "");
const loginBase = () => (process.env.MS_LOGIN_URL || "https://login.microsoftonline.com").replace(/\/+$/, "");

let cachedToken: { value: string; expires: number; key: string } | null = null;

export class GraphError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null
  ) {
    super(message);
  }
}

async function appToken(s: MicrosoftSettings): Promise<string> {
  const key = `${s.tenantId}:${s.clientId}`;
  if (cachedToken && cachedToken.key === key && cachedToken.expires > Date.now() + 60_000) return cachedToken.value;
  let res: Response;
  try {
    res = await fetch(`${loginBase()}/${encodeURIComponent(s.tenantId)}/oauth2/v2.0/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: s.clientId, client_secret: s.clientSecret, scope: "https://graph.microsoft.com/.default", grant_type: "client_credentials" }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
  } catch (err) {
    throw new GraphError(`Couldn't reach Microsoft sign-in: ${err instanceof Error ? err.message : String(err)}`, 0, null);
  }
  const body = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string; error_description?: string };
  if (!res.ok || !body.access_token) {
    throw new GraphError(`Microsoft refused the portal's app credentials (${body.error ?? res.status}). Ask IT to check the app registration and its secret.`, res.status, body.error ?? null);
  }
  cachedToken = { value: body.access_token, expires: Date.now() + (body.expires_in ?? 3600) * 1000, key };
  return body.access_token;
}

/** One Graph call as the portal's app. `path` starts with "/" (relative to v1.0) or is a full nextLink. */
export async function graph<T>(path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const s = microsoftSettings();
  if (!s) throw new GraphError("Microsoft 365 isn't set up for the portal yet (ask IT for the app registration).", 0, "not_configured");
  const url = path.startsWith("http") ? path : `${graphBase()}${path}`;
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(url, {
        method: init.method ?? "GET",
        headers: { Authorization: `Bearer ${await appToken(s)}`, Accept: "application/json", ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}), ...init.headers },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
        signal: AbortSignal.timeout(30_000),
        cache: "no-store",
      });
    } catch (err) {
      throw new GraphError(`Couldn't reach Microsoft Graph: ${err instanceof Error ? err.message : String(err)}`, 0, null);
    }
    // Throttled: wait as asked (capped) and try once more.
    if ((res.status === 429 || res.status === 503) && attempt === 0) {
      const wait = Math.min(Number(res.headers.get("Retry-After")) || 2, 10);
      await new Promise((r) => setTimeout(r, wait * 1000));
      continue;
    }
    if (res.status === 204) return undefined as T;
    const body = (await res.json().catch(() => ({}))) as { error?: { code?: string; message?: string } } & T;
    if (res.ok) return body as T;
    const code = body.error?.code ?? null;
    const msg = body.error?.message ?? "";
    if (res.status === 401 || res.status === 403) {
      throw new GraphError(`Microsoft says the portal's app isn't allowed to do this (${res.status}${code ? ` ${code}` : ""}). Ask IT to grant the Graph permission and admin consent.`, res.status, code);
    }
    throw new GraphError(`Microsoft Graph answered ${res.status}${code ? ` (${code})` : ""}${msg ? `: ${msg.slice(0, 300)}` : ""}`, res.status, code);
  }
}

/** For tests: forget the cached app token. */
export function resetGraphTokenForTests() {
  cachedToken = null;
}
