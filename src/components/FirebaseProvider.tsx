import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  Timestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  formatUserFacingFirestoreError,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import { UserAccount, UserRole } from '../types';
import {
  FOUNDER_ADMIN_EMAIL,
  TEZU_EMAIL_ERROR_MESSAGE,
  validateTezuEmail,
} from '../utils/emailValidation';

export interface ProfileCompletionPayload {
  name: string;
  rollNo: string;
  department: string;
  hostel: string;
}

interface FirebaseAuthContextValue {
  authReady: boolean;
  firebaseUser: FirebaseUser | null;
  profile: UserAccount | null;
  needsProfileCompletion: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<{
    ok: boolean;
    needsProfile?: boolean;
    profile?: UserAccount;
    error?: string;
  }>;
  completeStudentProfile: (payload: ProfileCompletionPayload) => Promise<UserAccount>;
  refreshProfile: () => Promise<UserAccount | null>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
}

const FirebaseAuthContext = createContext<FirebaseAuthContextValue | null>(null);

function makeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'TU';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function formatFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string })?.code || '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'The Google sign-in window was closed before completing. Please click "Continue with Google" to try again.';
    case 'auth/cancelled-popup-request':
      return 'A previous sign-in window was cancelled. Please try again.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups for this site (or open the app in a new browser tab) and try again.';
    case 'auth/unauthorized-domain':
      return `Sign-in is not yet authorized for this domain (${typeof window !== 'undefined' ? window.location.hostname : 'unknown'}). Please open CampusFind on an authorized domain.`;
    case 'auth/operation-not-allowed':
      return 'Google Sign-In is not enabled in the Firebase project configuration.';
    case 'auth/network-request-failed':
      return 'Network error while connecting to Google Sign-In. Please check your internet connection and try again.';
    case 'auth/web-storage-unsupported':
      return 'Your browser is blocking storage/cookies required for Google Sign-In. Please enable third-party cookies or open in a standard browser tab.';
    case 'auth/internal-error':
      return 'Google Sign-In could not open inside this view. Please allow popups or open the app in a new browser tab and try again.';
    default:
      return formatUserFacingFirestoreError(err) || 'Google sign-in failed. Please try again.';
  }
}

async function resolveAdminRole(
  uid: string,
  email: string,
  emailVerified: boolean
): Promise<{ role: UserRole; isFounder: boolean; permissions: string[] }> {
  const normalizedEmail = email.toLowerCase();
  if (emailVerified && normalizedEmail === FOUNDER_ADMIN_EMAIL.toLowerCase()) {
    return {
      role: 'super_admin',
      isFounder: true,
      permissions: ['manage_reports', 'manage_students', 'manage_admins', 'view_audit_logs'],
    };
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', uid));
    if (adminSnap.exists()) {
      const data = adminSnap.data() as {
        role?: string;
        isFounder?: boolean;
        permissions?: string[];
      };
      return {
        role: data.role === 'super_admin' ? 'super_admin' : 'admin',
        isFounder: Boolean(data.isFounder),
        permissions: Array.isArray(data.permissions) ? data.permissions : ['manage_reports'],
      };
    }
  } catch {
    // Non-admins get denied reading other docs; self read returns missing/allowed.
  }
  return { role: 'student', isFounder: false, permissions: [] };
}

async function fetchUserProfile(fbUser: FirebaseUser): Promise<UserAccount | null> {
  const userPath = `users/${fbUser.uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', fbUser.uid));
    if (!snap.exists()) return null;
    const d = snap.data() as Record<string, unknown>;
    const email = String(d.email || fbUser.email || '').toLowerCase();
    const roleMeta = await resolveAdminRole(fbUser.uid, email, fbUser.emailVerified);
    return {
      id: fbUser.uid,
      name: String(d.name || fbUser.displayName || 'TU Student'),
      initials: String(d.initials || makeInitials(String(d.name || 'TU'))),
      rollNo: String(d.rollNo || ''),
      department: String(d.department || 'Tezpur University'),
      hostel: String(d.hostel || "Kanchanjungha Men's Hostel"),
      email,
      emailVerified: Boolean(fbUser.emailVerified),
      role: roleMeta.role,
      isFounder: roleMeta.isFounder,
      permissions: roleMeta.permissions,
      stewardPoints: Number(d.stewardPoints || 0),
      registeredAt: timestampToIso(d.createdAt),
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }
}

export const FirebaseProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [profile, setProfile] = useState<UserAccount | null>(null);
  const [needsProfileCompletion, setNeedsProfileCompletion] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const signingInRef = useRef(false);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const loadSignedInProfile = useCallback(async (fbUser: FirebaseUser) => {
    const check = validateTezuEmail(fbUser.email || '');
    if (!check.valid || !fbUser.emailVerified) {
      setAuthError(
        !check.valid
          ? TEZU_EMAIL_ERROR_MESSAGE
          : 'Your Google account email must be verified before using CampusFind.'
      );
      setProfile(null);
      setNeedsProfileCompletion(false);
      await signOut(auth).catch(() => undefined);
      setFirebaseUser(null);
      return null;
    }
    try {
      const existing = await fetchUserProfile(fbUser);
      if (existing) {
        setProfile(existing);
        setNeedsProfileCompletion(false);
        return existing;
      }
      setProfile(null);
      setNeedsProfileCompletion(true);
      return null;
    } catch {
      setProfile(null);
      setNeedsProfileCompletion(true);
      return null;
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      if (signingInRef.current) {
        return;
      }
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setNeedsProfileCompletion(false);
        setAuthReady(true);
        return;
      }
      await loadSignedInProfile(user);
      setAuthReady(true);
    });
    return () => unsubscribe();
  }, [loadSignedInProfile]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    signingInRef.current = true;
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const fbUser = cred.user;
      const check = validateTezuEmail(fbUser.email || '');
      if (!check.valid || !fbUser.emailVerified) {
        const msg = !check.valid
          ? `${TEZU_EMAIL_ERROR_MESSAGE} (Signed in with ${fbUser.email || 'unknown email'})`
          : 'Please use a verified @tezu.ac.in Google account.';
        await signOut(auth).catch(() => undefined);
        setFirebaseUser(null);
        setProfile(null);
        setNeedsProfileCompletion(false);
        setAuthError(msg);
        return { ok: false, error: msg };
      }

      setFirebaseUser(fbUser);
      const existing = await fetchUserProfile(fbUser);
      if (existing) {
        setProfile(existing);
        setNeedsProfileCompletion(false);
        return { ok: true, needsProfile: false, profile: existing };
      }
      setProfile(null);
      setNeedsProfileCompletion(true);
      return { ok: true, needsProfile: true };
    } catch (err: unknown) {
      const msg = formatFirebaseAuthError(err);
      setAuthError(msg);
      return { ok: false, error: msg };
    } finally {
      signingInRef.current = false;
      setAuthReady(true);
    }
  }, []);

  const completeStudentProfile = useCallback(
    async (payload: ProfileCompletionPayload): Promise<UserAccount> => {
      const fbUser = auth.currentUser;
      if (!fbUser || !fbUser.email) {
        throw new Error('Please sign in with your @tezu.ac.in Google account first.');
      }
      const check = validateTezuEmail(fbUser.email);
      if (!check.valid || !fbUser.emailVerified) {
        throw new Error(TEZU_EMAIL_ERROR_MESSAGE);
      }

      const name = payload.name.trim().slice(0, 120);
      const rollNo = payload.rollNo.trim().slice(0, 40);
      const department = payload.department.trim().slice(0, 120);
      const hostel = payload.hostel.trim().slice(0, 120);
      if (name.length < 2 || rollNo.length < 2 || department.length < 2 || hostel.length < 2) {
        throw new Error('Please enter valid name, roll number, department, and hostel.');
      }
      const initials = makeInitials(name);
      const userPath = `users/${fbUser.uid}`;
      try {
        await setDoc(doc(db, 'users', fbUser.uid), {
          id: fbUser.uid,
          name,
          initials,
          rollNo,
          department,
          hostel,
          email: check.normalizedEmail,
          emailVerified: true,
          stewardPoints: 0,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, userPath);
      }

      const roleMeta = await resolveAdminRole(fbUser.uid, check.normalizedEmail, true);
      const created: UserAccount = {
        id: fbUser.uid,
        name,
        initials,
        rollNo,
        department,
        hostel,
        email: check.normalizedEmail,
        emailVerified: true,
        role: roleMeta.role,
        isFounder: roleMeta.isFounder,
        permissions: roleMeta.permissions,
        stewardPoints: 0,
        registeredAt: new Date().toISOString(),
      };
      setProfile(created);
      setNeedsProfileCompletion(false);
      return created;
    },
    []
  );

  const refreshProfile = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) return null;
    return loadSignedInProfile(fbUser);
  }, [loadSignedInProfile]);

  const signOutUser = useCallback(async () => {
    await signOut(auth).catch(() => undefined);
    setFirebaseUser(null);
    setProfile(null);
    setNeedsProfileCompletion(false);
    setAuthError(null);
  }, []);

  return (
    <FirebaseAuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        needsProfileCompletion,
        authError,
        signInWithGoogle,
        completeStudentProfile,
        refreshProfile,
        signOutUser,
        clearAuthError,
      }}
    >
      {children}
    </FirebaseAuthContext.Provider>
  );
};

export function useFirebaseAuth() {
  const ctx = useContext(FirebaseAuthContext);
  if (!ctx) {
    throw new Error('useFirebaseAuth must be used inside FirebaseProvider.');
  }
  return ctx;
}
