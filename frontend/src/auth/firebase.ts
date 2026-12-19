import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut as firebaseSignOut,
  type Auth,
} from "firebase/auth";
import { api, isDemoModeEnabled } from "../api";
import { getFirstName, LOGIN_ERRORS } from "../utils/copy";
import type { AuthAdapter, AuthUser } from "./types";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function hasFirebaseConfig(): boolean {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  return Boolean(
    apiKey &&
      authDomain &&
      projectId &&
      !String(apiKey).startsWith("REPLACE_WITH_"),
  );
}

function getFirebaseAuth(): Auth {
  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  if (!hasFirebaseConfig()) {
    throw new Error(LOGIN_ERRORS.signInFailed);
  }
  const app: FirebaseApp =
    getApps().length > 0
      ? getApps()[0]
      : initializeApp({ apiKey, authDomain, projectId });
  return getAuth(app);
}

async function exchangeTokenForSession(idToken: string, fallbackEmail: string | null, isDemo: boolean): Promise<AuthUser> {
  const session = await api.createSession({ id_token: idToken });
  return {
    name: session.reviewer_name,
    firstName: getFirstName(session.reviewer_name),
    email: session.email ?? fallbackEmail,
    isDemo,
  };
}

export function createFirebaseAuthAdapter(): AuthAdapter {
  return {
    async restoreSession(): Promise<AuthUser | null> {
      try {
        const auth = getFirebaseAuth();
        const current = auth.currentUser;
        if (!current) return null;
        const idToken = await current.getIdToken();
        return await exchangeTokenForSession(idToken, current.email, current.isAnonymous);
      } catch {
        return null;
      }
    },

    async signInWithEmail(email: string, password: string): Promise<AuthUser> {
      const trimmedEmail = email.trim();
      if (!EMAIL_PATTERN.test(trimmedEmail)) {
        throw new Error(LOGIN_ERRORS.invalidEmail);
      }
      if (password.length < 6) {
        throw new Error(LOGIN_ERRORS.shortPassword);
      }
      if (!hasFirebaseConfig()) {
        try {
          const session = await api.createSession({ dev_user: trimmedEmail });
          return {
            name: session.reviewer_name,
            firstName: getFirstName(session.reviewer_name),
            email: session.email ?? trimmedEmail,
            isDemo: false,
          };
        } catch {
          throw new Error(LOGIN_ERRORS.signInFailed);
        }
      }
      try {
        const auth = getFirebaseAuth();
        const cred = await signInWithEmailAndPassword(auth, trimmedEmail, password);
        const idToken = await cred.user.getIdToken();
        return await exchangeTokenForSession(idToken, cred.user.email, false);
      } catch {
        throw new Error(LOGIN_ERRORS.signInFailed);
      }
    },

    async signInWithGoogle(): Promise<AuthUser> {
      try {
        const auth = getFirebaseAuth();
        const provider = new GoogleAuthProvider();
        const cred = await signInWithPopup(auth, provider);
        const idToken = await cred.user.getIdToken();
        return await exchangeTokenForSession(idToken, cred.user.email, false);
      } catch {
        throw new Error(LOGIN_ERRORS.googleFailed);
      }
    },

    async signInDemo(): Promise<AuthUser> {
      if (!isDemoModeEnabled()) {
        throw new Error(LOGIN_ERRORS.demoFailed);
      }
      if (!hasFirebaseConfig()) {
        try {
          const session = await api.createSession({ dev_user: "Dr. Meera Patel" });
          return {
            name: session.reviewer_name,
            firstName: getFirstName(session.reviewer_name),
            email: session.email ?? "demo@secondopinion.local",
            isDemo: true,
          };
        } catch {
          throw new Error(LOGIN_ERRORS.demoFailed);
        }
      }
      try {
        const auth = getFirebaseAuth();
        const cred = await signInAnonymously(auth);
        const idToken = await cred.user.getIdToken();
        return await exchangeTokenForSession(idToken, null, true);
      } catch {
        throw new Error(LOGIN_ERRORS.demoFailed);
      }
    },

    async signOut(): Promise<void> {
      await api.deleteSession().catch(() => {});
      if (hasFirebaseConfig()) {
        try {
          const auth = getFirebaseAuth();
          await firebaseSignOut(auth);
        } catch {
          // Ignore client sign-out error after server session cleared
        }
      }
    },
  };
}
