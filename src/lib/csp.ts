// Content Security Policy for HTML responses, built per request by src/proxy.ts.

// Cloudflare Web Analytics: when enabled on the zone, Cloudflare injects its beacon script into HTML responses
// and the beacon posts to cloudflareinsights.com.
const CLOUDFLARE_BEACON_SCRIPT_HOST = "https://static.cloudflareinsights.com";
const CLOUDFLARE_BEACON_CONNECT_HOST = "https://cloudflareinsights.com";

function originOf(url: string | undefined): string | undefined {
  try {
    return url ? new URL(url).origin : undefined;
  } catch {
    return undefined;
  }
}

export function generateNonce(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
}

export function buildCsp(options: { nonce: string; keycloakIssuer?: string; production: boolean }): string {
  const { nonce, keycloakIssuer, production } = options;
  const keycloakOrigin = originOf(keycloakIssuer);

  // No 'strict-dynamic': CSP3 browsers would then ignore host sources and block the beacon Cloudflare injects.
  const scriptSrc = ["'self'", `'nonce-${nonce}'`, CLOUDFLARE_BEACON_SCRIPT_HOST];
  // React uses eval() for debugging in development only.
  if (!production) scriptSrc.push("'unsafe-eval'");

  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": scriptSrc,
    // Emotion (Chakra UI) injects <style> tags at runtime, which cannot be nonced.
    "style-src": ["'self'", "'unsafe-inline'"],
    // https: because Keycloak `picture` claims (avatars) can point at any host.
    "img-src": ["'self'", "data:", "blob:", "https:"],
    "font-src": ["'self'"],
    "connect-src": ["'self'", CLOUDFLARE_BEACON_CONNECT_HOST],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    // Sign-in and sign-out forms redirect to Keycloak.
    "form-action": keycloakOrigin ? ["'self'", keycloakOrigin] : ["'self'"],
    "frame-ancestors": ["'none'"],
  };

  const policy = Object.entries(directives).map(([name, sources]) => `${name} ${sources.join(" ")}`);
  if (production) policy.push("upgrade-insecure-requests");
  return policy.join("; ");
}
