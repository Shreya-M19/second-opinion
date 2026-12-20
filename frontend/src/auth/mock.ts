import { api } from "../api";
import { getFirstName, LOGIN_ERRORS } from "../utils/copy";
import type { AuthAdapter, AuthUser, RegisterAccountInput } from "./types";

const STORAGE_KEY = "bioimagent_mock_user";
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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
      const session = await api.loginWithPassword({
        email: trimmedEmail,
        password,
      });
      const user: AuthUser = {
        name: session.reviewer_name,
        firstName: getFirstName(session.reviewer_name),
        email: session.email ?? trimmedEmail,
        role: session.role ?? "Thoracic Radiologist",
        institution: session.institution ?? "BioImAgent Thoracic Center",
        authMethod: session.auth_method ?? "password",
        isDemo: false,
      };
      saveUser(user);
      return user;
    },

    async registerWithEmail(input: RegisterAccountInput): Promise<AuthUser> {
      const trimmedEmail = input.email.trim();
      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        throw new Error(LOGIN_ERRORS.invalidEmail);
      }
      if (input.password.length < 6) {
        throw new Error(LOGIN_ERRORS.shortPassword);
      }
      const session = await api.registerAccount({
        email: trimmedEmail,
        password: input.password,
        reviewer_name: input.reviewerName.trim() || "Dr. Reviewer",
        role: input.role.trim() || "Thoracic Radiologist",
        institution: input.institution.trim() || "Clinical Imaging",
      });
      const user: AuthUser = {
        name: session.reviewer_name,
        firstName: getFirstName(session.reviewer_name),
        email: session.email ?? trimmedEmail,
        role: session.role ?? input.role,
        institution: session.institution ?? input.institution,
        authMethod: session.auth_method ?? "password",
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
        email: session.email ?? "demo@bioimagent.local",
        role: session.role ?? "Demo Clinician",
        institution: session.institution ?? "BioImAgent Sandbox",
        authMethod: "demo",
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
