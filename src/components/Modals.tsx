import React, { useCallback, useEffect, useState } from 'react';
import {
  DEFAULT_REGISTRATION_HOSTEL,
  MENS_HOSTELS,
  WOMENS_HOSTELS,
} from '../data/campusZones';
import {
  completeRegistration,
  confirmPasswordReset,
  fetchRegisterChallenge,
  loginTezuAccount,
  requestPasswordResetOtp,
  requestRegistrationOtp,
  verifyRegistrationOtp,
} from '../services/auth';
import { UserAccount } from '../types';
import { TEZU_EMAIL_ERROR_MESSAGE, validateTezuEmail } from '../utils/emailValidation';

interface ZoomModalProps {
  image: { url: string; caption: string } | null;
  onClose: () => void;
}

export const ZoomModal: React.FC<ZoomModalProps> = ({ image, onClose }) => {
  if (!image) return null;
  return (
    <div
      className="fixed inset-0 z-50 bg-on-surface/80 backdrop-blur-sm flex items-center justify-center p-4"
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
    </div>
  );
};

interface AuthModalProps {
  open: boolean;
  initialTab?: 'login' | 'register';
  currentUser: UserAccount | null;
  onClose: () => void;
  onAuthenticated: (
    token: string,
    user: UserAccount,
    message?: string,
    refreshToken?: string
  ) => void;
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
  const [tab, setTab] = useState<'login' | 'register'>(initialTab);
  const [loginMode, setLoginMode] = useState<'signin' | 'forgot-request' | 'forgot-confirm'>(
    'signin'
  );

  // Login & Password Reset state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [resetEmail, setResetEmail] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');

  // Verified-First 3-Step Registration state
  const [regStep, setRegStep] = useState<'email' | 'otp' | 'profile'>('email');
  const [regEmail, setRegEmail] = useState('');
  const [regOtp, setRegOtp] = useState('');
  const [verifiedEmailGrant, setVerifiedEmailGrant] = useState('');
  const [regName, setRegName] = useState('');
  const [regRollNo, setRegRollNo] = useState('');
  const [regDepartment, setRegDepartment] = useState('B.Tech Computer Science & Engineering');
  const [regHostel, setRegHostel] = useState(DEFAULT_REGISTRATION_HOSTEL);
  const [regPassword, setRegPassword] = useState('');
  const [honeypotWebsite, setHoneypotWebsite] = useState('');
  const [challengeToken, setChallengeToken] = useState('');
  const [challengeQuestion, setChallengeQuestion] = useState('');
  const [challengeAnswer, setChallengeAnswer] = useState('');
  const [challengeLoading, setChallengeLoading] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadChallenge = useCallback(async () => {
    setChallengeLoading(true);
    try {
      const ch = await fetchRegisterChallenge();
      setChallengeToken(ch.challengeToken);
      setChallengeQuestion(ch.question);
      setChallengeAnswer('');
    } catch {
      setChallengeToken('');
      setChallengeQuestion('Unable to load verification check');
    } finally {
      setChallengeLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setLoginMode('signin');
      setErrorMsg(null);
      setInfoMsg(null);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (open && tab === 'register' && regStep === 'email') {
      void loadChallenge();
    }
  }, [open, tab, regStep, loadChallenge]);

  if (!open) return null;

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const check = validateTezuEmail(loginEmail);
    if (!check.valid) {
      setErrorMsg(TEZU_EMAIL_ERROR_MESSAGE);
      return;
    }

    setBusy(true);
    try {
      const res = await loginTezuAccount(check.normalizedEmail, loginPassword);
      onAuthenticated(
        res.token,
        res.user,
        `Signed in as ${res.user.name} (${res.user.email})`,
        res.refreshToken
      );
      setLoginPassword('');
      onClose();
    } catch (err: unknown) {
      const typed = err as Error & { code?: string };
      setErrorMsg(typed.message || 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const check = validateTezuEmail(resetEmail);
    if (!check.valid) {
      setErrorMsg(TEZU_EMAIL_ERROR_MESSAGE);
      return;
    }

    setBusy(true);
    try {
      const res = await requestPasswordResetOtp(check.normalizedEmail);
      setResetEmail(res.email);
      setInfoMsg(res.message);
      setLoginMode('forgot-confirm');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send password recovery OTP.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmPasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!/^\d{6,8}$/.test(resetOtp.trim())) {
      setErrorMsg('Please enter the 6-digit recovery OTP sent to your @tezu.ac.in email.');
      return;
    }
    if (resetNewPassword.length < 8) {
      setErrorMsg('New password must be at least 8 characters long.');
      return;
    }

    setBusy(true);
    try {
      const res = await confirmPasswordReset(resetEmail, resetOtp.trim(), resetNewPassword);
      setInfoMsg(res.message);
      setLoginEmail(resetEmail);
      setResetOtp('');
      setResetNewPassword('');
      setLoginMode('signin');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setBusy(false);
    }
  };

  // Registration Step 1: Send OTP to @tezu.ac.in email BEFORE password creation
  const handleRequestRegOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    const check = validateTezuEmail(regEmail);
    if (!check.valid) {
      setErrorMsg(TEZU_EMAIL_ERROR_MESSAGE);
      return;
    }
    if (!challengeToken || !challengeAnswer.trim()) {
      setErrorMsg('Please answer the human verification question.');
      return;
    }

    setBusy(true);
    try {
      const res = await requestRegistrationOtp({
        email: check.normalizedEmail,
        challengeToken,
        challengeAnswer: challengeAnswer.trim(),
        website: honeypotWebsite,
      });
      setRegEmail(res.email);
      setRegOtp('');
      setVerifiedEmailGrant('');
      setRegStep('otp');
      setInfoMsg(res.message);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send verification code.');
      void loadChallenge();
    } finally {
      setBusy(false);
    }
  };

  // Registration Step 2: Verify OTP ownership BEFORE unlocking password & profile fields
  const handleVerifyRegOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!/^\d{6,8}$/.test(regOtp.trim())) {
      setErrorMsg('Please enter the 6-digit verification code sent to your @tezu.ac.in inbox.');
      return;
    }

    setBusy(true);
    try {
      const res = await verifyRegistrationOtp(regEmail, regOtp.trim());
      setVerifiedEmailGrant(res.verifiedEmailGrant);
      setRegStep('profile');
      setInfoMsg(res.message);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Verification failed. Check your OTP and try again.'
      );
    } finally {
      setBusy(false);
    }
  };

  // Registration Step 3: Complete student profile + set password ONLY after email OTP verified
  const handleCompleteRegistration = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!verifiedEmailGrant) {
      setErrorMsg('Institutional email must be verified first.');
      setRegStep('email');
      return;
    }
    if (!regName.trim() || !regRollNo.trim()) {
      setErrorMsg('Please provide your full name and Tezpur University Roll No.');
      return;
    }
    if (regPassword.length < 8) {
      setErrorMsg('Password must be at least 8 characters long.');
      return;
    }

    setBusy(true);
    try {
      const res = await completeRegistration({
        verifiedEmailGrant,
        name: regName.trim(),
        rollNo: regRollNo.trim(),
        department: regDepartment.trim(),
        hostel: regHostel.trim(),
        password: regPassword,
      });
      setRegPassword('');
      setVerifiedEmailGrant('');
      setRegStep('email');
      onAuthenticated(res.token, res.user, res.message, res.refreshToken);
      onClose();
    } catch (err: unknown) {
      const typed = err as Error & { code?: string };
      if (typed.code === 'EMAIL_VERIFICATION_REQUIRED') {
        setVerifiedEmailGrant('');
        setRegStep('email');
      }
      setErrorMsg(typed.message || 'Unable to complete registration.');
    } finally {
      setBusy(false);
    }
  };

  const resetRegistrationFlow = () => {
    setRegStep('email');
    setVerifiedEmailGrant('');
    setRegOtp('');
    setRegPassword('');
    setErrorMsg(null);
    setInfoMsg(null);
  };

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/40 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 overflow-y-auto">
      <div className="bg-surface-container-lowest rounded-2xl max-w-lg w-full max-h-[92dvh] overflow-y-auto p-4 sm:p-6 shadow-xl space-y-4 my-auto">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="material-symbols-outlined text-secondary shrink-0">verified_user</span>
            <h3 className="font-headline-sm text-primary font-bold truncate">
              Tezpur University Portal Access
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
          <strong>Tezpur University Exclusive:</strong> Only verified institutional email addresses
          ending in <strong>@tezu.ac.in</strong> are permitted to register and access CampusFind.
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

        <div className="flex items-center gap-1 p-1 bg-surface-container-low rounded-xl">
          {[
            { id: 'login' as const, label: 'Sign In' },
            { id: 'register' as const, label: 'Register' },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                setLoginMode('signin');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`flex-1 py-2 rounded-lg font-label-md transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-primary text-on-primary font-semibold'
                  : 'text-on-surface-variant hover:text-on-surface'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="rounded-xl bg-error-container text-on-error-container px-3.5 py-2.5 font-body-sm font-medium flex items-start gap-2"
          >
            <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">error</span>
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && (
          <div className="rounded-xl bg-secondary-container/50 text-on-secondary-container px-3.5 py-2.5 font-body-sm font-medium">
            {infoMsg}
          </div>
        )}

        {tab === 'login' && loginMode === 'signin' && (
          <form onSubmit={handleLoginSubmit} noValidate className="space-y-3">
            <div>
              <label className="font-label-sm text-on-surface block mb-1">
                Institutional Email (@tezu.ac.in) *
              </label>
              <input
                type="email"
                required
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="studentname@tezu.ac.in"
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
              />
            </div>
            <div>
              <label className="font-label-sm text-on-surface block mb-1">Password *</label>
              <input
                type="password"
                required
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="Enter password"
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
              />
            </div>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <button
                type="button"
                onClick={() => {
                  setResetEmail(loginEmail);
                  setLoginMode('forgot-request');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className="font-label-sm text-primary hover:underline cursor-pointer min-h-[36px] text-left"
              >
                Forgot password? Reset via @tezu.ac.in OTP
              </button>
              <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
                >
                  {busy ? 'Signing In...' : 'Sign In'}
                </button>
              </div>
            </div>
          </form>
        )}

        {tab === 'login' && loginMode === 'forgot-request' && (
          <form onSubmit={handleRequestPasswordReset} noValidate className="space-y-3">
            <h4 className="font-title-md text-primary font-bold">Reset Password via Email OTP</h4>
            <p className="font-body-sm text-on-surface-variant">
              Enter your registered <strong>@tezu.ac.in</strong> email address to receive a
              6-digit verification code.
            </p>
            <div>
              <label className="font-label-sm text-on-surface block mb-1">
                Institutional Email (@tezu.ac.in) *
              </label>
              <input
                type="email"
                required
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
                placeholder="studentname@tezu.ac.in"
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setLoginMode('signin');
                  setErrorMsg(null);
                  setInfoMsg(null);
                }}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
              >
                Back to Sign In
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Sending OTP...' : 'Send Recovery OTP'}
              </button>
            </div>
          </form>
        )}

        {tab === 'login' && loginMode === 'forgot-confirm' && (
          <form onSubmit={handleConfirmPasswordReset} noValidate className="space-y-3">
            <h4 className="font-title-md text-primary font-bold">Enter Recovery OTP</h4>
            <p className="font-body-sm text-on-surface-variant">
              Verify the 6-digit code emailed to <strong>{resetEmail}</strong> and choose a new
              password.
            </p>
            <div>
              <label className="font-label-sm text-on-surface block mb-1">
                6-Digit Recovery OTP *
              </label>
              <input
                type="text"
                inputMode="numeric"
                required
                value={resetOtp}
                onChange={(e) => setResetOtp(e.target.value)}
                placeholder="123456"
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-mono font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
              />
            </div>
            <div>
              <label className="font-label-sm text-on-surface block mb-1">
                New Password (min 8 characters) *
              </label>
              <input
                type="password"
                required
                minLength={8}
                value={resetNewPassword}
                onChange={(e) => setResetNewPassword(e.target.value)}
                placeholder="Create a new secure password"
                className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
              />
            </div>
            <div className="flex flex-col-reverse sm:flex-row justify-between gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setLoginMode('forgot-request');
                  setErrorMsg(null);
                }}
                className="px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
              >
                {busy ? 'Updating...' : 'Reset Password'}
              </button>
            </div>
          </form>
        )}

        {tab === 'register' && (
          <div className="space-y-4">
            {/* 3-Step Verified-First Progress Indicator */}
            <div className="grid grid-cols-3 gap-1.5 text-center font-label-sm">
              {[
                { id: 'email', label: '1. @tezu.ac.in' },
                { id: 'otp', label: '2. Verify OTP' },
                { id: 'profile', label: '3. Password' },
              ].map((stepItem, idx) => {
                const active = regStep === stepItem.id;
                const completed =
                  (regStep === 'otp' && idx === 0) || (regStep === 'profile' && idx < 2);
                return (
                  <div
                    key={stepItem.id}
                    className={`py-1.5 px-2 rounded-lg font-semibold ${
                      active
                        ? 'bg-primary text-on-primary'
                        : completed
                        ? 'bg-secondary-container text-on-secondary-container'
                        : 'bg-surface-container-low text-on-surface-variant'
                    }`}
                  >
                    {stepItem.label}
                  </div>
                );
              })}
            </div>

            {regStep === 'email' && (
              <form onSubmit={handleRequestRegOtp} noValidate className="space-y-3">
                <div>
                  <label className="font-label-sm text-on-surface block mb-1">
                    Official University Email (@tezu.ac.in only) *
                  </label>
                  <input
                    type="email"
                    required
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="studentname@tezu.ac.in"
                    className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
                  />
                </div>

                {/* Anti-bot honeypot field hidden from real users */}
                <div className="sr-only" aria-hidden="true">
                  <label htmlFor="reg-website-field">Website</label>
                  <input
                    id="reg-website-field"
                    type="text"
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={honeypotWebsite}
                    onChange={(e) => setHoneypotWebsite(e.target.value)}
                  />
                </div>

                <div className="rounded-xl bg-surface-container-low p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="font-label-sm text-on-surface font-semibold">
                      Human Verification:{' '}
                      {challengeLoading ? 'Loading...' : challengeQuestion || 'Loading...'} *
                    </label>
                    <button
                      type="button"
                      onClick={() => void loadChallenge()}
                      disabled={challengeLoading}
                      className="text-xs text-primary font-semibold hover:underline cursor-pointer"
                    >
                      New Question
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={challengeAnswer}
                    onChange={(e) => setChallengeAnswer(e.target.value)}
                    placeholder="Enter the numeric answer"
                    className="w-full h-10 px-3 rounded-lg bg-surface-container-lowest text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
                  />
                </div>

                <p className="font-body-sm text-on-surface-variant text-xs">
                  You must verify ownership of your <strong>@tezu.ac.in</strong> email via a
                  6-digit code before creating your password or student profile.
                </p>

                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={onClose}
                    className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !challengeToken}
                    className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'Sending OTP...' : 'Send 6-Digit Email OTP'}
                  </button>
                </div>
              </form>
            )}

            {regStep === 'otp' && (
              <form onSubmit={handleVerifyRegOtp} noValidate className="space-y-3">
                <div className="rounded-xl bg-surface-container-low p-3.5 font-body-sm text-on-surface-variant">
                  A 6-digit verification code was emailed to <strong className="text-on-surface">{regEmail}</strong>.
                  Enter it below to prove email ownership.
                </div>

                <div>
                  <label className="font-label-sm text-on-surface block mb-1">
                    6-Digit Institutional Email OTP *
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    required
                    value={regOtp}
                    onChange={(e) => setRegOtp(e.target.value)}
                    placeholder="Enter 6-digit OTP"
                    className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-mono font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
                  />
                </div>

                <div className="flex flex-col-reverse sm:flex-row justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={resetRegistrationFlow}
                    className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
                  >
                    Change Email / Resend
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'Verifying...' : 'Verify Institutional Email'}
                  </button>
                </div>
              </form>
            )}

            {regStep === 'profile' && (
              <form onSubmit={handleCompleteRegistration} noValidate className="space-y-3">
                <div className="rounded-xl bg-secondary-container/40 text-on-secondary-container px-3.5 py-2.5 font-body-sm flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] shrink-0">check_circle</span>
                  <span className="truncate">
                    Verified: <strong>{regEmail}</strong>
                  </span>
                </div>

                <div>
                  <label className="font-label-sm text-on-surface block mb-1">Full Name *</label>
                  <input
                    type="text"
                    required
                    value={regName}
                    onChange={(e) => setRegName(e.target.value)}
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
                      value={regRollNo}
                      onChange={(e) => setRegRollNo(e.target.value)}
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
                      value={regHostel}
                      onChange={(e) => setRegHostel(e.target.value)}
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
                    value={regDepartment}
                    onChange={(e) => setRegDepartment(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
                  />
                </div>
                <div>
                  <label className="font-label-sm text-on-surface block mb-1">
                    Create Password (min 8 characters) *
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Create a secure password"
                    className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm focus:outline-none focus:shadow-[0_0_0_2px_#134e3f]"
                  />
                </div>

                <div className="flex flex-col-reverse sm:flex-row justify-between gap-2 pt-2">
                  <button
                    type="button"
                    onClick={resetRegistrationFlow}
                    className="w-full sm:w-auto px-4 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
                  >
                    Start Over
                  </button>
                  <button
                    type="submit"
                    disabled={busy}
                    className="w-full sm:w-auto px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {busy ? 'Creating Account...' : 'Complete Registration'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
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

  return (
    <div className="fixed inset-0 z-50 bg-on-surface/40 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-surface-container-lowest rounded-2xl max-w-lg w-full max-h-[90dvh] overflow-y-auto p-5 sm:p-6 shadow-xl space-y-4 my-auto">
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
    </div>
  );
};
