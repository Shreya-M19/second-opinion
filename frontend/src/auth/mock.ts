import { api } from "../api";
import { getFirstName, LOGIN_ERRORS } from "../utils/copy";
import type { AuthAdapter, AuthUser } from "./types";

const STORAGE_KEY = "second_opinion_mock_user";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function displayNameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "Reviewer";
  const cleaned = local.replace(/[._-]+/g, " ").trim();
  if (!cleaned) return "Reviewer";
  return cleaned
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function saveUser(user: AuthUser | null) {
  try {
    if (!user) {
      sessionStorage.removeItem(STORAGE_KEY);
    } else {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    }
  } catch {
    // Ignore storage issues in restricted browsers
  }
}

function loadUser(): AuthUser | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AuthUser;
    if (!parsed || typeof parsed.name !== "string") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function createMockAuthAdapter(): AuthAdapter {
  return {
    async restoreSession(): Promise<AuthUser | null> {
      const existing = loadUser();
      if (existing) {
        await api.createSession({ dev_user: existing.name });
      }
      return existing;
    },

    async signInWithEmail(email: string, password: string): Promise<AuthUser> {
      const trimmedEmail = email.trim();
      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        throw new Error(LOGIN_ERRORS.invalidEmail);
      }
      if (password.length < 6) {
        throw new Error(LOGIN_ERRORS.shortPassword);
      }
      const name = displayNameFromEmail(trimmedEmail);
      const session = await api.createSession({ dev_user: name });
      const user: AuthUser = {
        name: session.reviewer_name,
        firstName: getFirstName(session.reviewer_name),
        email: trimmedEmail,
        isDemo: false,
      };
      saveUser(user);
      return user;
    },

    async signInWithGoogle(): Promise<AuthUser> {
      throw new Error(LOGIN_ERRORS.googleFailed);
    },

    async signInDemo(): Promise<AuthUser> {
      const session = await api.createSession({ dev_user: "Dr. Meera Patel" });
      const user: AuthUser = {
        name: session.reviewer_name,
        firstName: getFirstName(session.reviewer_name),
        email: session.email ?? "demo@secondopinion.local",
        isDemo: true,
      };
      saveUser(user);
      return user;
    },

    async signOut(): Promise<void> {
      saveUser(null);
      await api.deleteSession().catch(() => {});
    },
  };
}
