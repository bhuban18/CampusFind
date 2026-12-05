import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { AuthModal, InfoModal, ZoomModal } from './components/Modals';
import { INITIAL_STATE } from './data/mockData';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { DashboardPage } from './pages/DashboardPage';
import { DirectoryPage } from './pages/DirectoryPage';
import { HomePage } from './pages/HomePage';
import { ItemDetailsPage } from './pages/ItemDetailsPage';
import { MatchReviewPage } from './pages/MatchReviewPage';
import { ReportItemPage } from './pages/ReportItemPage';
import { SubmitReportResult } from './services/aiMatching';
import {
  changeInstitutionalEmail,
  logoutTezuAccount,
  verifyEmailChangeOtp,
} from './services/auth';
import {
  adminResolveReportItem,
  deleteReportItem,
  loadAppState,
  markMatchReturned,
  markNotificationReadOnServer,
  replyToContactRequest,
  sendMatchContactRequest,
  submitMatchDecision,
  updateReportItem,
} from './services/storage';
import {
  CampusItem,
  PageRoute,
  PersistedAppState,
  UserAccount,
} from './types';

const GUEST_USER: UserAccount = {
  id: 'guest',
  name: 'Guest Visitor',
  initials: 'TU',
  rollNo: 'GUEST',
  department: 'Tezpur University',
  hostel: 'Campus Visitor',
  email: 'guest@tezu.ac.in',
  emailVerified: false,
  role: 'student',
  stewardPoints: 0,
};

export default function App() {
  const [appState, setAppState] = useState<PersistedAppState>(INITIAL_STATE);
  const [backendConfigured, setBackendConfigured] = useState<boolean>(true);
  const [backendError, setBackendError] = useState<string | null>(null);

  // Session Bearer & refresh tokens held strictly in React memory (never localStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [, setRefreshToken] = useState<string | null>(null);
  const [authenticatedUser, setAuthenticatedUser] = useState<UserAccount | null>(null);
  const [pendingReverifyEmail, setPendingReverifyEmail] = useState<string | null>(null);

  const [route, setRoute] = useState<PageRoute>('home');
  const [scrollToHowItWorks, setScrollToHowItWorks] = useState(false);
  const [activeMatchId, setActiveMatchId] = useState<string>('');
  const [activeItemId, setActiveItemId] = useState<string>('');
  const [dirSearch, setDirSearch] = useState('');
  const [dirCategory, setDirCategory] = useState('all');

  const [zoomImage, setZoomImage] = useState<{ url: string; caption: string } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalTab, setAuthModalTab] = useState<'login' | 'register'>('login');
  const [infoTopic, setInfoTopic] = useState<string | null>(null);

  const openAuthModal = useCallback((initialTab: 'login' | 'register' = 'login') => {
    setAuthModalTab(initialTab);
    setAuthModalOpen(true);
  }, []);

  const [toast, setToast] = useState<{
    message: string;
    tone: 'success' | 'info' | 'error';
  } | null>(null);

  const showToast = useCallback(
    (message: string, tone: 'success' | 'info' | 'error' = 'info') => {
      setToast({ message, tone });
    },
    []
  );

  const reloadDatabaseState = useCallback(async (token: string | null) => {
    const result = await loadAppState(token);
    setAppState(result.state);
    setBackendConfigured(result.backendConfigured);
    setBackendError(result.errorMessage || null);
  }, []);

  useEffect(() => {
    let active = true;
    async function bootstrap() {
      const result = await loadAppState(null);
      if (!active) return;
      setAppState(result.state);
      setBackendConfigured(result.backendConfigured);
      setBackendError(result.errorMessage || null);
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

  const currentUser: UserAccount | null = useMemo(() => {
    if (!authenticatedUser || !authenticatedUser.emailVerified || !sessionToken) {
      return null;
    }
    return authenticatedUser;
  }, [authenticatedUser, sessionToken]);

  const unreadNotifications = useMemo(() => {
    if (!currentUser) return 0;
    return appState.notifications.filter(
      (n) => n.recipientUserId === currentUser.id && !n.read
    ).length;
  }, [appState.notifications, currentUser]);

  const handleNavigate = useCallback(
    (
      nextRoute: PageRoute,
      opts?: { matchId?: string; itemId?: string; search?: string; category?: string }
    ) => {
      if (opts?.matchId) {
        setActiveMatchId(opts.matchId);
      }
      if (opts?.itemId) {
        setActiveItemId(opts.itemId);
      }
      if (opts?.search !== undefined) {
        setDirSearch(opts.search);
      } else if (nextRoute !== 'lost-items' && nextRoute !== 'found-items') {
        setDirSearch('');
      }
      if (opts?.category !== undefined) {
        setDirCategory(opts.category);
      } else if (nextRoute !== 'lost-items' && nextRoute !== 'found-items') {
        setDirCategory('all');
      }

      if (nextRoute === 'how-it-works') {
        setRoute('home');
        setScrollToHowItWorks(true);
        return;
      }

      setRoute(nextRoute);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    []
  );

  const handleReportCreated = useCallback(
    (result: SubmitReportResult) => {
      setAppState((prev) => ({
        ...result.state,
        users: prev.users,
        currentUserId: prev.currentUserId,
      }));

      if (result.matches.length > 0) {
        setActiveMatchId(result.matches[0].id);
        showToast(
          `${result.matches[0].scoreSummary}! ${result.matches.length} candidate(s) identified by Gemini AI (${result.matches[0].overallScore}% candidate-ranking score). Notification sent to the finder for review.`,
          'success'
        );
      } else if (result.matchingStatus === 'error') {
        showToast(
          `Report saved, but AI matching failed: ${result.matchingError || 'AI matching unavailable.'}`,
          'error'
        );
      } else {
        showToast(
          'Report saved to CampusFind. No opposite-category matches detected yet.',
          'success'
        );
      }

      handleNavigate('item-details', { itemId: result.item.id });
    },
    [handleNavigate, showToast]
  );

  const handleAcceptMatch = useCallback(
    async (matchId: string) => {
      if (!sessionToken) {
        openAuthModal('login');
        return;
      }
      try {
        const nextState = await submitMatchDecision(matchId, 'accept', sessionToken);
        setAppState(nextState);
        showToast('Match accepted! Compose a safe campus handover message below.', 'success');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Unable to accept match.', 'error');
      }
    },
    [openAuthModal, sessionToken, showToast]
  );

  const handleRejectMatch = useCallback(
    async (matchId: string) => {
      if (!sessionToken) {
        openAuthModal('login');
        return;
      }
      try {
        const nextState = await submitMatchDecision(matchId, 'reject', sessionToken);
        setAppState(nextState);
        showToast('Match dismissed and removed from repeated suggestions.', 'info');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Unable to dismiss match.', 'error');
      }
    },
    [openAuthModal, sessionToken, showToast]
  );

  const handleSendContactRequest = useCallback(
    async (matchId: string, meetingLocation: string, messageText: string) => {
      if (!currentUser || !sessionToken) {
        openAuthModal('login');
        return;
      }
      try {
        const nextState = await sendMatchContactRequest(
          matchId,
          meetingLocation,
          messageText,
          sessionToken
        );
        setAppState(nextState);
        showToast('Contact request sent to the owner via the CampusFind portal.', 'success');
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : 'Unable to send contact request.',
          'error'
        );
      }
    },
    [currentUser, openAuthModal, sessionToken, showToast]
  );

  const completeReturnForMatch = useCallback(
    async (matchId: string) => {
      if (!sessionToken) {
        openAuthModal('login');
        return;
      }
      try {
        const nextState = await markMatchReturned(matchId, sessionToken);
        setAppState(nextState);
        showToast(
          'Both lost and found items marked as Returned and archived from active listings.',
          'success'
        );
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : 'Unable to complete item handover.',
          'error'
        );
      }
    },
    [openAuthModal, sessionToken, showToast]
  );

  const handleMarkRequestReturned = useCallback(
    (requestId: string) => {
      const req = appState.contactRequests.find((r) => r.id === requestId);
      if (req) {
        void completeReturnForMatch(req.matchId);
      }
    },
    [appState.contactRequests, completeReturnForMatch]
  );

  const handleReplyContactRequest = useCallback(
    async (requestId: string, text: string) => {
      if (!currentUser || !sessionToken) return;
      try {
        const nextState = await replyToContactRequest(requestId, text, sessionToken);
        setAppState(nextState);
        showToast('Reply sent.', 'success');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Unable to send reply.', 'error');
      }
    },
    [currentUser, sessionToken, showToast]
  );

  const handleUpdateItem = useCallback(
    async (updated: CampusItem) => {
      if (!sessionToken) return;
      try {
        const nextState = await updateReportItem(updated.id, updated, sessionToken);
        setAppState(nextState);
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Unable to update report.', 'error');
      }
    },
    [sessionToken, showToast]
  );

  const handleDeleteItem = useCallback(
    async (itemId: string) => {
      if (!sessionToken) return;
      try {
        const nextState = await deleteReportItem(itemId, sessionToken);
        setAppState(nextState);
        showToast('Listing removed.', 'info');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Unable to delete report.', 'error');
      }
    },
    [sessionToken, showToast]
  );

  const handleMarkItemResolved = useCallback(
    async (itemId: string) => {
      if (!sessionToken) return;
      try {
        const nextState = await adminResolveReportItem(itemId, sessionToken);
        setAppState(nextState);
        showToast('Item marked as Returned by Admin.', 'success');
      } catch (err: unknown) {
        showToast(err instanceof Error ? err.message : 'Unable to resolve report.', 'error');
      }
    },
    [sessionToken, showToast]
  );

  const handleMarkNotificationRead = useCallback(
    async (notifId: string) => {
      setAppState((prev) => ({
        ...prev,
        notifications: prev.notifications.map((n) =>
          n.id === notifId ? { ...n, read: true } : n
        ),
      }));
      if (sessionToken) {
        await markNotificationReadOnServer(notifId, sessionToken).catch(() => undefined);
      }
    },
    [sessionToken]
  );

  const handleChangeEmail = useCallback(
    async (newEmail: string) => {
      if (!sessionToken) {
        throw new Error('Please sign in with a verified @tezu.ac.in account first.');
      }
      const res = await changeInstitutionalEmail(sessionToken, newEmail);
      setSessionToken(null);
      setRefreshToken(null);
      setAuthenticatedUser((prev) =>
        prev ? { ...prev, email: res.email, emailVerified: false } : null
      );
      setPendingReverifyEmail(res.email);
      showToast(res.message, 'info');
      return {
        email: res.email,
        message: res.message,
      };
    },
    [sessionToken, showToast]
  );

  const handleVerifyEmailChangeOtp = useCallback(
    async (email: string, otp: string) => {
      const res = await verifyEmailChangeOtp(email, otp);
      setSessionToken(res.token);
      setRefreshToken(res.refreshToken || null);
      setAuthenticatedUser(res.user);
      setPendingReverifyEmail(null);
      await reloadDatabaseState(res.token);
      showToast(res.message || 'Institutional email verified.', 'success');
    },
    [reloadDatabaseState, showToast]
  );

  const activeItem = useMemo(
    () => appState.items.find((i) => i.id === activeItemId) || null,
    [appState.items, activeItemId]
  );

  const renderToast = () =>
    toast && (
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-[60]">
        <div
          className={`rounded-2xl px-4 py-3 shadow-xl flex items-center gap-3 font-body-sm font-medium ${
            toast.tone === 'error'
              ? 'bg-error text-on-error'
              : toast.tone === 'success'
              ? 'bg-primary text-on-primary'
              : 'bg-inverse-surface text-inverse-on-surface'
          }`}
        >
          <span className="material-symbols-outlined text-[20px] shrink-0">
            {toast.tone === 'error'
              ? 'error'
              : toast.tone === 'success'
              ? 'check_circle'
              : 'info'}
          </span>
          <span className="flex-1 min-w-0 break-words">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            aria-label="Dismiss notification"
            className="opacity-80 hover:opacity-100 cursor-pointer min-w-[32px] min-h-[32px] flex items-center justify-center shrink-0"
          >
            <span className="material-symbols-outlined text-[16px]">close</span>
          </button>
        </div>
      </div>
    );

  const renderVerifiedAccessGate = (title: string) => (
    <div className="max-w-2xl mx-auto px-4 py-16 text-center space-y-4">
      <div className="w-16 h-16 rounded-full bg-secondary-container/50 text-primary mx-auto flex items-center justify-center">
        <span className="material-symbols-outlined text-[32px]">verified_user</span>
      </div>
      <h2 className="font-headline-md text-primary font-bold">{title}</h2>
      <p className="font-body-md text-on-surface-variant">
        {pendingReverifyEmail
          ? `Your updated institutional email (${pendingReverifyEmail}) must be verified before continuing.`
          : 'CampusFind requires a verified @tezu.ac.in Tezpur University institutional email account to submit reports or access your dashboard.'}
      </p>
      <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
        >
          Sign In / Register (@tezu.ac.in)
        </button>
      </div>
    </div>
  );

  const sharedModals = (
    <>
      <ZoomModal image={zoomImage} onClose={() => setZoomImage(null)} />
      <AuthModal
        open={authModalOpen}
        initialTab={authModalTab}
        currentUser={currentUser}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(token, user, message, nextRefreshToken) => {
          setSessionToken(token);
          setRefreshToken(nextRefreshToken || null);
          setAuthenticatedUser(user);
          setPendingReverifyEmail(null);
          void reloadDatabaseState(token);
          if (message) showToast(message, 'success');
        }}
        onSignOut={() => {
          const prevToken = sessionToken;
          setSessionToken(null);
          setRefreshToken(null);
          setAuthenticatedUser(null);
          setPendingReverifyEmail(null);
          void logoutTezuAccount(prevToken);
          void reloadDatabaseState(null);
          showToast('Signed out of CampusFind.', 'info');
        }}
      />
      <InfoModal topic={infoTopic} onClose={() => setInfoTopic(null)} />
      {renderToast()}
    </>
  );

  const backendConfigNotice =
    !backendConfigured && backendError ? (
      <div className="bg-error-container text-on-error-container px-4 py-2.5 text-center font-body-sm font-medium">
        {backendError}
      </div>
    ) : null;

  if (route === 'dashboard') {
    if (!currentUser) {
      return (
        <div className="min-h-screen flex flex-col bg-surface overflow-x-clip">
          <Header
            currentRoute={route}
            onNavigate={handleNavigate}
            currentUser={currentUser}
            unreadNotifications={0}
            onOpenAuth={openAuthModal}
          />
          <main className="w-full pt-[92px] sm:pt-[106px] flex-grow bg-surface">
            {backendConfigNotice}
            {renderVerifiedAccessGate('Verified @tezu.ac.in Account Required')}
          </main>
          <Footer onNavigate={handleNavigate} onOpenInfoModal={setInfoTopic} />
          {sharedModals}
        </div>
      );
    }

    return (
      <>
        <DashboardPage
          currentUser={currentUser}
          items={appState.items}
          matches={appState.matches}
          notifications={appState.notifications}
          contactRequests={appState.contactRequests}
          onNavigate={handleNavigate}
          onMarkNotificationRead={handleMarkNotificationRead}
          onReplyContactRequest={handleReplyContactRequest}
          onMarkRequestReturned={handleMarkRequestReturned}
          onDeleteItem={handleDeleteItem}
          onChangeEmail={handleChangeEmail}
          onVerifyEmailChangeOtp={handleVerifyEmailChangeOtp}
          onOpenAuth={() => openAuthModal('login')}
          onOpenInfoModal={setInfoTopic}
        />
        {sharedModals}
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-surface overflow-x-clip">
      <Header
        currentRoute={route}
        onNavigate={handleNavigate}
        currentUser={currentUser}
        unreadNotifications={unreadNotifications}
        onOpenAuth={openAuthModal}
      />

      <main className="w-full pt-[92px] sm:pt-[106px] flex-grow bg-surface">
        {backendConfigNotice}
        {route === 'home' && (
          <HomePage
            items={appState.items}
            scrollToHowItWorks={scrollToHowItWorks}
            onScrolledToHowItWorks={() => setScrollToHowItWorks(false)}
            onNavigate={handleNavigate}
            onOpenInfoModal={setInfoTopic}
          />
        )}

        {route === 'lost-items' && (
          <DirectoryPage
            mode="lost"
            items={appState.items}
            initialSearch={dirSearch}
            initialCategory={dirCategory}
            onNavigate={handleNavigate}
          />
        )}

        {route === 'found-items' && (
          <DirectoryPage
            mode="found"
            items={appState.items}
            initialSearch={dirSearch}
            initialCategory={dirCategory}
            onNavigate={handleNavigate}
          />
        )}

        {route === 'report-lost' &&
          (currentUser && sessionToken ? (
            <ReportItemPage
              mode="lost"
              currentUser={currentUser}
              sessionToken={sessionToken}
              allItems={appState.items}
              onNavigate={handleNavigate}
              onReportCreated={handleReportCreated}
              onShowToast={showToast}
            />
          ) : (
            renderVerifiedAccessGate('Sign In with @tezu.ac.in to Report a Lost Item')
          ))}

        {route === 'report-found' &&
          (currentUser && sessionToken ? (
            <ReportItemPage
              mode="found"
              currentUser={currentUser}
              sessionToken={sessionToken}
              allItems={appState.items}
              onNavigate={handleNavigate}
              onReportCreated={handleReportCreated}
              onShowToast={showToast}
            />
          ) : (
            renderVerifiedAccessGate('Sign In with @tezu.ac.in to Report a Found Item')
          ))}

        {route === 'item-details' && (
          <ItemDetailsPage
            item={activeItem}
            allItems={appState.items}
            matches={appState.matches}
            currentUser={currentUser || GUEST_USER}
            onNavigate={handleNavigate}
            onUpdateItem={handleUpdateItem}
            onDeleteItem={handleDeleteItem}
            onZoomImage={(url, caption) => setZoomImage({ url, caption })}
            onShowToast={showToast}
          />
        )}

        {route === 'ai-matches' && (
          <MatchReviewPage
            matches={appState.matches}
            items={appState.items}
            users={appState.users}
            contactRequests={appState.contactRequests}
            activeMatchId={activeMatchId}
            currentUser={currentUser || GUEST_USER}
            sessionToken={sessionToken}
            onSelectMatchId={setActiveMatchId}
            onNavigate={handleNavigate}
            onAcceptMatch={handleAcceptMatch}
            onRejectMatch={handleRejectMatch}
            onSendContactRequest={handleSendContactRequest}
            onMarkMatchReturned={completeReturnForMatch}
            onUpdateMatch={(updated) =>
              setAppState((prev) => ({
                ...prev,
                matches: prev.matches.map((m) => (m.id === updated.id ? updated : m)),
              }))
            }
            onOpenAuth={() => openAuthModal('login')}
            onZoomImage={(url, caption) => setZoomImage({ url, caption })}
            onShowToast={showToast}
          />
        )}

        {route === 'admin' && (
          <AdminDashboardPage
            currentUser={currentUser || GUEST_USER}
            sessionToken={sessionToken}
            items={appState.items}
            matches={appState.matches}
            onNavigate={handleNavigate}
            onMarkItemResolved={handleMarkItemResolved}
            onDeleteItem={handleDeleteItem}
            onOpenAuth={() => setAuthModalOpen(true)}
            onShowToast={showToast}
          />
        )}
      </main>

      <Footer onNavigate={handleNavigate} onOpenInfoModal={setInfoTopic} />
      {sharedModals}
    </div>
  );
}
