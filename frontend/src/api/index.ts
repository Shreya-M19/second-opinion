import type { ApiClient } from "./client";
import { createLiveClient } from "./live";
import { createMockClient } from "./mock";

export function getApiMode(): "mock" | "live" {
  return import.meta.env.VITE_API_MODE === "live" ? "live" : "mock";
}

export function isDemoModeEnabled(): boolean {
  if (import.meta.env.VITE_DEMO_MODE === "true") return true;
  if (import.meta.env.VITE_DEMO_MODE === "false") return false;
  return getApiMode() === "mock";
}

export function isPoweredByVisible(): boolean {
  return import.meta.env.VITE_SHOW_POWERED_BY === "true";
}

export function createApiClient(): ApiClient {
  return getApiMode() === "live" ? createLiveClient() : createMockClient();
}

export let api: ApiClient = createApiClient();

export function setApiClientForTests(client: ApiClient): void {
  api = client;
}

export { createMockClient, createLiveClient };
