import type { Plugin } from "vite";

/**
 * A built page may only run its own scripts and talk to its own origin (the server sits behind the
 * same address), so an injected script can't load code or send anything elsewhere. Dev mode is left
 * out: Vite's hot reload needs an inline script. `scriptSources`: what an app needs on top of 'self'.
 */
export function contentSecurityPolicy({ scriptSources = [] }: { scriptSources?: string[] } = {}): Plugin {
  const content = [
    "default-src 'self'",
    ["script-src 'self'", ...scriptSources].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join("; ");
  return {
    name: "content-security-policy",
    apply: "build",
    transformIndexHtml: () => [
      { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content }, injectTo: "head-prepend" },
    ],
  };
}
