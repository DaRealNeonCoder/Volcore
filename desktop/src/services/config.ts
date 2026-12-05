/** The Volcore website that hosts swarm tasks. Local AI sends its work here. */
export const volcoreSiteUrl: string = import.meta.env.VITE_VOLCORE_SITE_URL ||
  (import.meta.env.DEV ? "http://localhost:3000" : "https://volcore.vercel.app");

/** The Volcore coordination server for marketplace sharing. */
export const volcoreServerUrl: string =
  (import.meta.env.VITE_VOLCORE_SERVER_URL as string | undefined)?.trim() ||
  (import.meta.env.DEV ? "http://localhost:3001" : "");

export const appVersion = "0.1.0";

/** Returns a user-facing error if the coordination server URL is missing or insecure for production. */
export function serverConfigError(): string | null {
  if (!volcoreServerUrl) {
    return "This build has no Volcore marketplace server configured (VITE_VOLCORE_SERVER_URL).";
  }
  if (import.meta.env.PROD && !volcoreServerUrl.startsWith("https://")) {
    return "Marketplace sharing requires an HTTPS Volcore server URL in production builds.";
  }
  return null;
}
