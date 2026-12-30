import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Footer } from './components/Footer';
import { useFirebaseAuth } from './components/FirebaseProvider';
import { Header } from './components/Header';
import { AuthModal, InfoModal, ZoomModal } from './components/Modals';
import { INITIAL_STATE } from './data/mockData';
import { formatUserFacingFirestoreError } from './firebase';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { DashboardPage } from './pages/DashboardPage';
import { DirectoryPage } from './pages/DirectoryPage';
import { HomePage } from './pages/HomePage';
import { ItemDetailsPage } from './pages/ItemDetailsPage';
import { MatchReviewPage } from './pages/MatchReviewPage';
import { FirestoreSubmitReportResult, ReportItemPage } from './pages/ReportItemPage';
import {
  adminResolveItemInFirestore,
  deleteReportItemInFirestore,
  loadCampusAppStateFromFirestore,
  markMatchReturnedInFirestore,
  markNotificationReadInFirestore,
  replyContactRequestInFirestore,
  sendContactRequestInFirestore,
  updateMatchDecisionInFirestore,
  updateReportItemInFirestore,
} from './services/firestoreCampus';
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
  const { authReady, profile, needsProfileCompletion, signOutUser } = useFirebaseAuth();

  const [appState, setAppState] = useState<PersistedAppState>(INITIAL_STATE);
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

  // Prompt first-time Google sign-in users to finish their student profile
  useEffect(() => {
    if (needsProfileCompletion) {
      setAuthModalOpen(true);
    }
  }, [needsProfileCompletion]);

  const currentUser: UserAccount | null = useMemo(() => {
    if (!profile || !profile.emailVerified) return null;
    return profile;
  }, [profile]);

  const reloadDatabaseState = useCallback(
    async (user: UserAccount | null) => {
      try {
        const nextState = await loadCampusAppStateFromFirestore(user);
        setAppState(nextState);
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [showToast]
  );

  useEffect(() => {
    if (!authReady) return;
    void reloadDatabaseState(currentUser);
  }, [authReady, currentUser, reloadDatabaseState]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(timer);
  }, [toast]);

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
    (result: FirestoreSubmitReportResult) => {
      setAppState(result.state);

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
      if (!currentUser) {
        openAuthModal('login');
        return;
      }
      try {
        const nextState = await updateMatchDecisionInFirestore(matchId, 'accept', currentUser);
        setAppState(nextState);
        showToast('Match accepted! Compose a safe campus handover message below.', 'success');
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [currentUser, openAuthModal, showToast]
  );

  const handleRejectMatch = useCallback(
    async (matchId: string) => {
      if (!currentUser) {
        openAuthModal('login');
        return;
      }
      try {
        const nextState = await updateMatchDecisionInFirestore(matchId, 'reject', currentUser);
        setAppState(nextState);
        showToast('Match dismissed and removed from repeated suggestions.', 'info');
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [currentUser, openAuthModal, showToast]
  );

  const handleSendContactRequest = useCallback(
    async (matchId: string, meetingLocation: string, messageText: string) => {
      if (!currentUser) {
        openAuthModal('login');
        return;
      }
      const match = appState.matches.find((m) => m.id === matchId);
      const lostItem = match ? appState.items.find((i) => i.id === match.lostItemId) : undefined;
      if (!match || !lostItem) {
        showToast('Unable to locate the matched item details.', 'error');
        return;
      }
      try {
        const nextState = await sendContactRequestInFirestore(
          match,
          lostItem,
          meetingLocation,
          messageText,
          currentUser
        );
        setAppState(nextState);
        showToast('Contact request sent to the owner via the CampusFind portal.', 'success');
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [appState.items, appState.matches, currentUser, openAuthModal, showToast]
  );

  const completeReturnForMatch = useCallback(
    async (matchId: string) => {
      if (!currentUser) {
        openAuthModal('login');
        return;
      }
      const match = appState.matches.find((m) => m.id === matchId);
      if (!match) return;
      const req = appState.contactRequests.find((r) => r.matchId === matchId);
      try {
        const nextState = await markMatchReturnedInFirestore(
          match,
          req?.meetingLocation || 'Campus Security Gate 1',
          currentUser,
          Boolean(req)
        );
        setAppState(nextState);
        showToast(
          'Both lost and found items marked as Returned and archived from active listings.',
          'success'
        );
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [appState.contactRequests, appState.matches, currentUser, openAuthModal, showToast]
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
      if (!currentUser) return;
      const req = appState.contactRequests.find((r) => r.id === requestId);
      try {
        const nextState = await replyContactRequestInFirestore(
          requestId,
          text,
          currentUser,
          req?.status
        );
        setAppState(nextState);
        showToast('Reply sent.', 'success');
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [appState.contactRequests, currentUser, showToast]
  );

  const handleUpdateItem = useCallback(
    async (updated: CampusItem) => {
      if (!currentUser) return;
      try {
        const nextState = await updateReportItemInFirestore(updated, currentUser);
        setAppState(nextState);
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [currentUser, showToast]
  );

  const handleDeleteItem = useCallback(
    async (itemId: string) => {
      if (!currentUser) return;
      const item = appState.items.find((i) => i.id === itemId);
      if (!item) return;
      try {
        const nextState = await deleteReportItemInFirestore(item, currentUser);
        setAppState(nextState);
        showToast('Listing removed.', 'info');
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [appState.items, currentUser, showToast]
  );

  const handleMarkItemResolved = useCallback(
    async (itemId: string) => {
      if (!currentUser) return;
      const item = appState.items.find((i) => i.id === itemId);
      if (!item) return;
      try {
        const nextState = await adminResolveItemInFirestore(item, currentUser);
        setAppState(nextState);
        showToast('Item marked as Returned by Admin.', 'success');
      } catch (err: unknown) {
        showToast(formatUserFacingFirestoreError(err), 'error');
      }
    },
    [appState.items, currentUser, showToast]
  );

  const handleMarkNotificationRead = useCallback(async (notifId: string) => {
    setAppState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notifId ? { ...n, read: true } : n
      ),
    }));
    await markNotificationReadInFirestore(notifId).catch(() => undefined);
  }, []);

  const handleChangeEmail = useCallback(async (_newEmail: string) => {
    throw new Error(
      'Your email is verified via Google Sign-In. To switch to another @tezu.ac.in account, use Switch Account.'
    );
  }, []);

  const handleVerifyEmailChangeOtp = useCallback(async (_email: string, _otp: string) => {
    throw new Error('Use Switch Account to sign in with a different verified Google account.');
  }, []);

  const activeItem = useMemo(
    () => appState.items.find((i) => i.id === activeItemId) || null,
    [appState.items, activeItemId]
  );

  const renderToast = () =>
    toast && (
      <div className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-sm z-[110]">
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
        CampusFind requires a verified <strong>@tezu.ac.in</strong> Tezpur University Google
        account to submit reports or access your dashboard.
      </p>
      <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
        <button
          type="button"
          onClick={() => openAuthModal('login')}
          className="px-5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
        >
          Continue with Google (@tezu.ac.in)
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
        onAuthenticated={(user, message) => {
          void reloadDatabaseState(user);
          if (message) showToast(message, 'success');
        }}
        onSignOut={() => {
          void signOutUser().then(() => reloadDatabaseState(null));
          showToast('Signed out of CampusFind.', 'info');
        }}
      />
      <InfoModal topic={infoTopic} onClose={() => setInfoTopic(null)} />
      {renderToast()}
    </>
  );

  // Use a clean token flag for existing child components that expect sessionToken truthiness
  const authSessionMarker = currentUser ? currentUser.id : null;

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
          (currentUser ? (
            <ReportItemPage
              mode="lost"
              currentUser={currentUser}
              allItems={appState.items}
              onNavigate={handleNavigate}
              onReportCreated={handleReportCreated}
              onShowToast={showToast}
            />
          ) : (
            renderVerifiedAccessGate('Sign In with @tezu.ac.in to Report a Lost Item')
          ))}

        {route === 'report-found' &&
          (currentUser ? (
            <ReportItemPage
              mode="found"
              currentUser={currentUser}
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
            sessionToken={authSessionMarker}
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
            sessionToken={authSessionMarker}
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
