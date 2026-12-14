export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function json(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Extracts the Supabase JWT `role` claim without verifying signature — used
 * solely as a fast hint before authenticating via `admin.auth.getUser(jwt)`
 * or comparing against the configured service-role token.
 */
export function jwtRole(authHeader: string | null): string | null {
  if (!authHeader?.toLowerCase().startsWith("bearer ")) return null;
  const token = authHeader.slice(7).trim();
  const payloadPart = token.split(".")[1];
  if (!payloadPart) return null;
  try {
    const padded = payloadPart.replace(/-/g, "+").replace(/_/g, "/");
    const pad = padded.length % 4;
    const withPad =
      pad === 2 ? `${padded}==` : pad === 3 ? `${padded}=` : padded;
    const payload = JSON.parse(atob(withPad)) as { role?: unknown };
    return typeof payload.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

export function bearerToken(authHeader: string | null): string {
  if (!authHeader) return "";
  return authHeader.replace(/^Bearer\s+/i, "").trim();
}

function constantTimeEqual(a: string, b: string): boolean {
  const aBytes = new TextEncoder().encode(a);
  const bBytes = new TextEncoder().encode(b);
  const len = Math.max(aBytes.length, bBytes.length);
  let diff = aBytes.length ^ bBytes.length;
  for (let i = 0; i < len; i += 1) {
    diff |= (aBytes[i] ?? 0) ^ (bBytes[i] ?? 0);
  }
  return diff === 0;
}

function projectRefsFrom(value: string): string[] {
  if (!value) return [];
  const refs = new Set<string>();
  for (const match of value.matchAll(/([a-z0-9]{20})\.supabase\.(?:co|in)/gi)) {
    refs.add(match[1].toLowerCase());
  }
  try {
    const label = new URL(value).hostname.split(".")[0] ?? "";
    if (/^[a-z0-9]{20}$/i.test(label)) refs.add(label.toLowerCase());
  } catch {
    // Not a URL.
  }
  return [...refs];
}

function configuredSecrets(serviceKey: string): string[] {
  const secrets: string[] = [];
  const add = (value: unknown, depth: number) => {
    if (depth > 4 || secrets.length > 20) return;
    if (typeof value === "string") {
      if (value.length >= 20) secrets.push(value);
      return;
    }
    if (value && typeof value === "object") {
      for (const nested of Object.values(value as Record<string, unknown>)) {
        add(nested, depth + 1);
      }
    }
  };
  add(serviceKey, 0);
  const raw = Deno.env.get("SUPABASE_SECRET_KEYS") ?? "";
  if (!raw) return secrets;
  try {
    add(JSON.parse(raw), 0);
  } catch {
    // Malformed secret map. The legacy key still applies.
  }
  return secrets;
}

/** Prefer a JWT for PostgREST. Fall back to the new secret key. */
export function adminKey(serviceKey: string): string {
  if (serviceKey.split(".").length === 3) return serviceKey;
  const secret = configuredSecrets(serviceKey).find((value) =>
    value.startsWith("sb_secret_")
  );
  return secret ?? serviceKey;
}

/**
 * True for this project's service-role JWT. The gateway has already verified
 * the signature. The project ref is taken from the function URL as well as
 * SUPABASE_URL, because that env value is not always `<ref>.supabase.co`.
 */
export function isProjectServiceJwt(
  token: string,
  supabaseUrl: string,
  requestUrl = "",
): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  try {
    const padded = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const pad = padded.length % 4 === 0 ? "" : "=".repeat(4 - (padded.length % 4));
    const payload = JSON.parse(atob(`${padded}${pad}`)) as {
      role?: unknown;
      ref?: unknown;
    };
    if (payload.role !== "service_role") return false;
    const tokenRef = typeof payload.ref === "string" ? payload.ref.toLowerCase() : "";
    if (!/^[a-z0-9]{20}$/.test(tokenRef)) return false;
    const expected = [
      ...projectRefsFrom(supabaseUrl),
      ...projectRefsFrom(requestUrl),
    ];
    if (expected.length === 0) return true;
    return expected.includes(tokenRef);
  } catch {
    return false;
  }
}

/** Webhook and other service calls: legacy JWT, current service key, or `apikey`. */
export function isServiceCredential(
  req: Request,
  serviceKey: string,
  supabaseUrl: string,
): boolean {
  const bearer = bearerToken(req.headers.get("Authorization"));
  const apiKey = (req.headers.get("apikey") ?? "").trim();
  const presented = [bearer, apiKey].filter((value) => value.length > 0);
  const known = configuredSecrets(serviceKey);
  if (
    presented.some((value) => known.some((secret) => constantTimeEqual(value, secret)))
  ) {
    return true;
  }
  return bearer.length > 0 && isProjectServiceJwt(bearer, supabaseUrl, req.url);
}
