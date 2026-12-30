import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  DEFAULT_REGISTRATION_HOSTEL,
  MENS_HOSTELS,
  WOMENS_HOSTELS,
} from '../data/campusZones';
import { UserAccount } from '../types';
import { useFirebaseAuth } from './FirebaseProvider';

interface ZoomModalProps {
  image: { url: string; caption: string } | null;
  onClose: () => void;
}

export const ZoomModal: React.FC<ZoomModalProps> = ({ image, onClose }) => {
  if (!image) return null;
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[100] bg-on-surface/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-lowest rounded-2xl max-w-3xl w-full overflow-hidden shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3 border-b border-surface-container">
          <span className="font-title-md text-on-surface font-semibold truncate">
            {image.caption}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image preview"
            className="text-on-surface-variant hover:text-on-surface cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <div className="bg-on-surface/5 max-h-[75dvh] flex items-center justify-center overflow-hidden">
          <img
            src={image.url}
            alt={image.caption}
            referrerPolicy="no-referrer"
            className="w-full max-h-[75dvh] object-contain"
          />
        </div>
      </div>
    </div>,
    document.body
  );
};

interface AuthModalProps {
  open: boolean;
  initialTab?: 'login' | 'register';
  currentUser: UserAccount | null;
  onClose: () => void;
  onAuthenticated: (user: UserAccount, message?: string) => void;
  onSignOut: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialTab = 'login',
  currentUser,
  onClose,
  onAuthenticated,
  onSignOut,
}) => {
  const {
    firebaseUser,
    needsProfileCompletion,
    authError,
    signInWithGoogle,
    completeStudentProfile,
    clearAuthError,
  } = useFirebaseAuth();

  const [name, setName] = useState('');
  const [rollNo, setRollNo] = useState('');
  const [department, setDepartment] = useState('B.Tech Computer Science & Engineering');
  const [hostel, setHostel] = useState<string>(DEFAULT_REGISTRATION_HOSTEL);
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const wasOpenRef = useRef(false);

  // Clear errors only when the modal transitions from closed -> open
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setLocalError(null);
      clearAuthError();
      setBusy(false);
    }
    wasOpenRef.current = open;
  }, [open, clearAuthError]);

  // Pre-fill display name once when Google profile loads
  useEffect(() => {
    if (open && firebaseUser?.displayName) {
      setName((prev) => prev || firebaseUser.displayName || '');
    }
  }, [open, firebaseUser?.displayName]);

  // Close modal with Escape key
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const displayedError = localError || authError;
  const isRegisterIntent = initialTab === 'register';

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    clearAuthError();
    setBusy(true);
    try {
      const res = await signInWithGoogle();
      if (!res.ok) {
        setLocalError(res.error || 'Unable to sign in with Google.');
        return;
      }
      if (res.profile) {
        onAuthenticated(res.profile, `Signed in as ${res.profile.name} (${res.profile.email})`);
        onClose();
      } else if (res.needsProfile) {
        setLocalError(null);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (name.trim().length < 2 || rollNo.trim().length < 2) {
      setLocalError('Please enter your full name and Tezpur University Roll No.');
      return;
    }
    setBusy(true);
    try {
      const created = await completeStudentProfile({
        name: name.trim(),
        rollNo: rollNo.trim(),
        department: department.trim(),
        hostel: hostel.trim(),
      });
      onAuthenticated(created, `Welcome to CampusFind, ${created.name}!`);
      onClose();
    } catch (err: unknown) {
      setLocalError(err instanceof Error ? err.message : 'Unable to save student profile.');
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-modal-title"
      className="fixed inset-0 z-[100] bg-on-surface/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-lowest rounded-2xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 shadow-2xl space-y-4 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-secondary shrink-0">verified_user</span>
            <h3 id="auth-modal-title" className="font-headline-sm text-primary font-bold truncate">
              {needsProfileCompletion
                ? 'Complete Student Registration'
                : isRegisterIntent
                ? 'Register with Tezpur University'
                : 'Tezpur University Portal Access'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close portal modal"
            className="text-on-surface-variant hover:text-on-surface cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>

        <div className="rounded-xl bg-secondary-container/35 text-on-secondary-container px-3.5 py-2.5 font-body-sm">
          <strong>Tezpur University Exclusive:</strong> Sign in with your verified institutional
          Google account ending in <strong>@tezu.ac.in</strong>.
        </div>

        {currentUser && (
          <div className="rounded-xl bg-surface-container-low px-3.5 py-2.5 flex items-center justify-between gap-2 font-body-sm">
            <div className="min-w-0">
              <div className="font-semibold text-on-surface truncate">
                Signed in: {currentUser.name} (
                {currentUser.role === 'super_admin'
                  ? 'Super Admin'
                  : currentUser.role === 'admin'
                  ? 'Admin'
                  : 'Student'}
                )
              </div>
              <div className="text-xs text-on-surface-variant truncate">{currentUser.email}</div>
            </div>
            <button
              type="button"
              onClick={() => {
                onSignOut();
                onClose();
              }}
              className="px-3 py-1.5 rounded-lg bg-surface-container text-error font-label-sm font-semibold hover:bg-error-container/40 cursor-pointer shrink-0"
            >
              Sign Out
            </button>
          </div>
        )}

        {displayedError && (
          <div
            role="alert"
            className="rounded-xl bg-error-container text-on-error-container px-3.5 py-2.5 font-body-sm font-medium flex items-start gap-2"
          >
            <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">error</span>
            <span className="break-words">{displayedError}</span>
          </div>
        )}

        {needsProfileCompletion && firebaseUser ? (
          <form onSubmit={handleCompleteProfile} noValidate className="space-y-3">
            <div className="rounded-xl bg-secondary-container/40 text-on-secondary-container px-3.5 py-2.5 font-body-sm flex items-center gap-2">
              <span className="material-symbols-outlined text-[18px] shrink-0">check_circle</span>
              <span className="truncate">
                Verified Google Account: <strong>{firebaseUser.email}</strong>
              </span>
            </div>
            <p className="font-body-sm text-on-surface-variant">
              Complete your student profile once to finish registering on CampusFind.
            </p>
            <div>
              <label className="font-label-sm text-on-surface block mb-1">Full Name *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Rituparna Das"
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="font-label-sm text-on-surface block mb-1">Roll No *</label>
                <input
                  type="text"
                  required
                  value={rollNo}
                  onChange={(e) => setRollNo(e.target.value)}
                  placeholder="CSB23045"
                  className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
                />
              </div>
              <div className="min-w-0">
                <label htmlFor="regHostel" className="font-label-sm text-on-surface block mb-1">
                  Hostel
                </label>
                <select
                  id="regHostel"
                  value={hostel}
                  onChange={(e) => setHostel(e.target.value)}
                  className="w-full min-w-0 h-11 px-3 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f] cursor-pointer"
                >
                  <optgroup label="Men's Hostels">
                    {MENS_HOSTELS.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Women's Hostels">
                    {WOMENS_HOSTELS.map((h) => (
                      <option key={h} value={h}>
                        {h}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Other">
                    <option value="Day Scholar / Off-Campus">Day Scholar / Off-Campus</option>
                    <option value="Faculty / Staff Quarters">Faculty / Staff Quarters</option>
                  </optgroup>
                </select>
              </div>
            </div>
            <div>
              <label className="font-label-sm text-on-surface block mb-1">Department</label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  setLocalError(null);
                }}
                className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
              >
                Use Different Account
              </button>
              <button
                type="submit"
                disabled={busy}
                className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Saving Profile...' : 'Complete Registration'}
              </button>
            </div>
          </form>
        ) : (
          <div className="space-y-4 py-2">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={busy}
              className="w-full min-h-[48px] px-5 py-3 rounded-xl bg-primary text-on-primary hover:bg-primary-container font-label-lg font-bold shadow-md flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 transition-colors"
            >
              <span className="material-symbols-outlined text-[20px]">login</span>
              <span>
                {busy ? 'Opening Google Sign-In...' : 'Continue with Google (@tezu.ac.in)'}
              </span>
            </button>

            {busy && (
              <p className="text-xs text-center text-on-surface-variant">
                If the Google sign-in window does not appear, allow popups for this site or open
                CampusFind in a new browser tab.
              </p>
            )}

            <div className="rounded-xl bg-surface-container-low p-3.5 font-body-sm text-on-surface-variant space-y-1.5">
              <div className="font-semibold text-on-surface flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] text-secondary">shield</span>
                <span>Verified Institutional Access</span>
              </div>
              <p className="text-xs leading-relaxed">
                New students are prompted to confirm their Roll Number, Department, and Hostel
                (default: {DEFAULT_REGISTRATION_HOSTEL}) immediately after verifying their Google
                account. Returning students sign in straight to their workspace.
              </p>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

interface InfoModalProps {
  topic: string | null;
  onClose: () => void;
}

const INFO_COPY: Record<string, { subtitle: string; details: string[] }> = {
  'Campus Safety & Handovers': {
    subtitle: 'Tezpur University Safe Exchange Protocol',
    details: [
      'All physical handovers should occur during daylight hours at CCTV-monitored campus desks: Central Library Circulation Desk, Main Security Gate 1 Outpost, or DSW Administrative Wing.',
      'The AI only identifies potential matches. The finder must review and initiate contact, and verify at least one distinguishing detail before handover.',
      'CampusFind never automatically exposes personal phone numbers or email addresses.',
    ],
  },
  'Safety Guidelines': {
    subtitle: 'Community Stewardship Guidelines',
    details: [
      'Deposit high-value found items (smartphones, laptops, bank cards, university IDs) at Security Gate 1 or the Central Library helpdesk within 2 hours.',
      'Never meet outside campus premises or in unlit pathways for item exchanges.',
      'Report suspicious claims immediately to the Proctor Office or Campus Security (Ext: 3001).',
    ],
  },
  'Security Desk Gate 1 & Gate 2': {
    subtitle: '24/7 Campus Security Outposts • Ext: 3001 / 3002',
    details: [
      'Main Security Gate 1 maintains a 24-hour physical Lost & Found custody register and sealed storage lockers.',
      'Emergency campus security helpline: 03712-267008 (Ext: 3001 / 3002).',
    ],
  },
  'Central Library Desk': {
    subtitle: 'Central Library Ground Floor Circulation • Ext: 3200',
    details: [
      'Open 9:00 AM – 6:00 PM (extended reading room desk hours during semester exams).',
      'Handles calculators, textbooks, laptops, chargers, and student ID cards found inside the Library complex.',
    ],
  },
  'Dean of Student Welfare (DSW)': {
    subtitle: 'DSW Administrative Wing (Physical Drop-Off Desk) • Ext: 3105',
    details: [
      'Open weekdays 9:30 AM – 5:00 PM. Recommended campus drop-off point for wallets, passports, and hostel keys.',
    ],
  },
};

export const InfoModal: React.FC<InfoModalProps> = ({ topic, onClose }) => {
  if (!topic) return null;
  const content = INFO_COPY[topic] || {
    subtitle: 'Tezpur University CampusFind Information',
    details: [
      `Information and support for ${topic} is coordinated through the Tezpur University CampusFind portal (Napaam, Assam 784028).`,
      'Contact lostfound@tezu.ac.in or call 03712-267008 for immediate assistance.',
    ],
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-[100] bg-on-surface/50 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="bg-surface-container-lowest rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-2xl space-y-4 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-primary font-headline-sm font-bold min-w-0">
            <span className="material-symbols-outlined text-secondary shrink-0">shield</span>
            <span className="truncate">{topic}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="text-on-surface-variant hover:text-on-surface cursor-pointer min-w-[40px] min-h-[40px] flex items-center justify-center shrink-0"
          >
            <span className="material-symbols-outlined">close</span>
          </button>
        </div>
        <p className="font-label-md text-secondary font-semibold">{content.subtitle}</p>
        <ul className="space-y-2.5 font-body-sm text-on-surface-variant">
          {content.details.map((line, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <span className="material-symbols-outlined text-secondary text-[18px] shrink-0 mt-0.5">
                check_circle
              </span>
              <span>{line}</span>
            </li>
          ))}
        </ul>
        <div className="flex justify-end pt-2">
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
