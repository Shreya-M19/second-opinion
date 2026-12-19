import { getApiMode } from "../api";
import { createFirebaseAuthAdapter } from "./firebase";
import { createMockAuthAdapter } from "./mock";
import type { AuthAdapter } from "./types";

export type { AuthAdapter, AuthUser } from "./types";

export function createAuthAdapter(): AuthAdapter {
  return getApiMode() === "live" ? createFirebaseAuthAdapter() : createMockAuthAdapter();
}

export let authAdapter: AuthAdapter = createAuthAdapter();

export function setAuthAdapterForTests(adapter: AuthAdapter): void {
  authAdapter = adapter;
}
