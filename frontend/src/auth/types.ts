export interface AuthUser {
  name: string;
  firstName: string;
  email: string | null;
  isDemo: boolean;
}

export interface AuthAdapter {
  restoreSession(): Promise<AuthUser | null>;
  signInWithEmail(email: string, password: string): Promise<AuthUser>;
  signInWithGoogle(): Promise<AuthUser>;
  signInDemo(): Promise<AuthUser>;
  signOut(): Promise<void>;
}
