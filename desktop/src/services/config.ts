export type AppMode = "demo" | "real";

export const appConfig = {
  mode: (import.meta.env.VITE_VOLCORE_MODE as AppMode) || "demo",
  backendBaseUrl: import.meta.env.VITE_VOLCORE_API_URL ?? null,
  version: "0.1.0",
};

export const unavailableBackendMessage =
  "The Volcore backend is not connected yet. This screen is powered by a local demo provider.";
