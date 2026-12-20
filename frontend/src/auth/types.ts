export interface AuthUser {
  name: string;
  firstName: string;
  email: string | null;
  role?: string | null;
  institution?: string | null;
  authMethod?: string | null;
  isDemo: boolean;
}

export interface RegisterAccountInput {
  email: string;
  password: string;
  reviewerName: string;
  role: string;
  institution: string;
}

export interface AuthAdapter {
  restoreSession(): Promise<AuthUser | null>;
  signInWithEmail(email: string, password: string): Promise<AuthUser>;
  registerWithEmail(input: RegisterAccountInput): Promise<AuthUser>;
  signInWithGoogle(): Promise<AuthUser>;
  signInDemo(): Promise<AuthUser>;
  signOut(): Promise<void>;
}
