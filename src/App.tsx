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
import {
  changeInstitutionalEmail,
  demoSignIn,
  fetchAuthStatus,
  verifyInstitutionalEmail,
} from './services/auth';
import { loadAppState, resetAppState, saveAppState } from './services/storage';
import {
  CampusItem,
  ContactRequest,
  MatchNotification,
  PageRoute,
  PersistedAppState,
  PotentialMatchPair,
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
  isDemoAccount: false,
};

export default function App() {
  const [appState, setAppState] = useState<PersistedAppState>(INITIAL_STATE);
  const [hydrated, setHydrated] = useState(false);

  // Session Bearer token held strictly in React memory (never localStorage)
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [authenticatedUser, setAuthenticatedUser] = useState<UserAccount | null>(null);
  const [adminSetupRequired, setAdminSetupRequired] = useState(false);
  const [pendingReverifyLink, setPendingReverifyLink] = useState<string | null>(null);

  const [route, setRoute] = useState<PageRoute>('home');
  const [scrollToHowItWorks, setScrollToHowItWorks] = useState(false);
  const [activeMatchId, setActiveMatchId] = useState<string>('TU-8841');
  const [activeItemId, setActiveItemId] = useState<string>(INITIAL_STATE.items[0]?.id || '');
  const [dirSearch, setDirSearch] = useState('');
  const [dirCategory, setDirCategory] = useState('all');

  const [zoomImage, setZoomImage] = useState<{ url: string; caption: string } | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [infoTopic, setInfoTopic] = useState<string | null>(null);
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

  const handleVerifyEmailToken = useCallback(
    async (token: string) => {
      try {
        const res = await verifyInstitutionalEmail(token);
        setSessionToken(res.token);
        setAuthenticatedUser(res.user);
        setPendingReverifyLink(null);
        setAppState((prev) => ({
          ...prev,
          users: res.users,
          currentUserId: res.user.id,
        }));
        showToast(res.message, 'success');
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : 'Unable to verify institutional email.',
          'error'
        );
      }
    },
    [showToast]
  );

  useEffect(() => {
    let active = true;

    async function bootstrap() {
      const [{ state }, authStatus] = await Promise.all([
        loadAppState(),
        fetchAuthStatus(null).catch(() => null),
      ]);
      if (!active) return;

      setAppState((prev) => ({
        ...state,
        users: authStatus?.users || state.users || prev.users,
      }));
      if (authStatus) {
        setAdminSetupRequired(authStatus.adminSetupRequired);
      }
      setHydrated(true);

      // Check for email verification token in query string (?verifyToken=...)
      const params = new URLSearchParams(window.location.search);
      const verifyToken = params.get('verifyToken');
      if (verifyToken) {
        window.history.replaceState({}, document.title, window.location.pathname);
        await handleVerifyEmailToken(verifyToken);
        return;
      }

      // Initialize default verified @tezu.ac.in preview student session via server
      try {
        const demoRes = await demoSignIn('user-ananya');
        if (!active) return;
        setSessionToken(demoRes.token);
        setAuthenticatedUser(demoRes.user);
        setAppState((prev) => ({
          ...prev,
          users: demoRes.users,
          currentUserId: demoRes.user.id,
        }));
      } catch {
        // Leave signed out if demo sign-in unavailable
      }
    }

    void bootstrap();
    return () => {
      active = false;
    };
  }, [handleVerifyEmailToken]);

  useEffect(() => {
    if (!hydrated) return;
    void saveAppState(appState);
  }, [appState, hydrated]);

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
    (
      newItem: CampusItem,
      discoveredPairs: PotentialMatchPair[],
      aiMode: 'gemini-ai' | 'demo-metadata',
      aiNotice?: string
    ) => {
      setAppState((prev) => {
        const matchedCandidateIds = new Set(
          discoveredPairs.map((p) =>
            newItem.type === 'lost' ? p.foundItemId : p.lostItemId
          )
        );

        const updatedExistingItems = prev.items.map((item) => {
          if (!matchedCandidateIds.has(item.id)) return item;
          const matchingPair = discoveredPairs.find((p) =>
            newItem.type === 'lost' ? p.foundItemId === item.id : p.lostItemId === item.id
          );
          return {
            ...item,
            status: 'Potential Match' as const,
            matchId: matchingPair?.id || item.matchId,
            matchScore: matchingPair?.overallScore || item.matchScore,
          };
        });

        const newNotifications: MatchNotification[] = discoveredPairs.map((pair, idx) => {
          const lostTitle =
            newItem.type === 'lost'
              ? newItem.title
              : prev.items.find((i) => i.id === pair.lostItemId)?.title || 'Lost Item';
          const foundTitle =
            newItem.type === 'found'
              ? newItem.title
              : prev.items.find((i) => i.id === pair.foundItemId)?.title || 'Found Item';
          return {
            id: `notif-${Date.now()}-${idx}`,
            recipientUserId: pair.finderUserId,
            matchId: pair.id,
            lostItemId: pair.lostItemId,
            foundItemId: pair.foundItemId,
            title: 'Possible match found!',
            message: `A lost item ("${lostTitle}") may match your found report ("${foundTitle}") at ${pair.overallScore}% similarity. Please review the comparison to decide whether to contact the owner.`,
            createdAt: 'Just now',
            read: false,
          };
        });

        return {
          ...prev,
          items: [newItem, ...updatedExistingItems],
          matches: [...discoveredPairs, ...prev.matches],
          notifications: [...newNotifications, ...prev.notifications],
        };
      });

      if (discoveredPairs.length > 0) {
        setActiveMatchId(discoveredPairs[0].id);
        showToast(
          `Report saved! ${discoveredPairs.length} potential match(es) identified via ${
            aiMode === 'gemini-ai' ? 'Gemini AI' : 'Demo Metadata Matching'
          }. Notification sent to the finder for review.`,
          'success'
        );
      } else {
        showToast(
          aiNotice
            ? `Report saved (${aiNotice}). No potential matches found yet.`
            : 'Report saved to the CampusFind directory.',
          'success'
        );
      }

      handleNavigate('item-details', { itemId: newItem.id });
    },
    [handleNavigate, showToast]
  );

  const handleAcceptMatch = useCallback(
    (matchId: string) => {
      setAppState((prev) => ({
        ...prev,
        matches: prev.matches.map((m) =>
          m.id === matchId ? { ...m, status: 'accepted' } : m
        ),
      }));
      showToast('Match accepted! Compose a safe campus handover message below.', 'success');
    },
    [showToast]
  );

  const handleRejectMatch = useCallback(
    (matchId: string) => {
      setAppState((prev) => {
        const target = prev.matches.find((m) => m.id === matchId);
        const remainingMatches = prev.matches.map((m) =>
          m.id === matchId ? { ...m, status: 'rejected' as const } : m
        );

        const hasOtherActiveMatch = (itemId: string) =>
          remainingMatches.some(
            (m) =>
              m.status !== 'rejected' &&
              m.status !== 'returned' &&
              (m.lostItemId === itemId || m.foundItemId === itemId)
          );

        const updatedItems = prev.items.map((item) => {
          if (!target) return item;
          if (item.id !== target.lostItemId && item.id !== target.foundItemId) return item;
          if (item.status === 'Returned') return item;
          if (hasOtherActiveMatch(item.id)) return item;
          return { ...item, status: 'Active' as const, matchId: undefined, matchScore: undefined };
        });

        return {
          ...prev,
          matches: remainingMatches,
          items: updatedItems,
        };
      });
      showToast('Match dismissed and removed from repeated suggestions.', 'info');
    },
    [showToast]
  );

  const handleSendContactRequest = useCallback(
    (matchId: string, meetingLocation: string, messageText: string) => {
      if (!currentUser) return;
      setAppState((prev) => {
        const match = prev.matches.find((m) => m.id === matchId);
        if (!match) return prev;
        const finder = prev.users.find((u) => u.id === match.finderUserId);
        const lostItem = prev.items.find((i) => i.id === match.lostItemId);
        const finderName = finder?.name || currentUser.name;
        const ownerName = lostItem?.reporterName || 'Item Owner';

        const newReq: ContactRequest = {
          id: `req-${Date.now()}`,
          matchId: match.id,
          lostItemId: match.lostItemId,
          foundItemId: match.foundItemId,
          finderUserId: match.finderUserId,
          finderName,
          ownerUserId: match.ownerUserId,
          ownerName,
          meetingLocation,
          status: 'Sent',
          createdAt: 'Just now',
          messages: [
            {
              id: `msg-${Date.now()}`,
              senderId: currentUser.id,
              senderName: `${finderName} (Finder)`,
              text: messageText,
              time: 'Just now',
            },
          ],
        };

        return {
          ...prev,
          matches: prev.matches.map((m) =>
            m.id === matchId ? { ...m, status: 'contacted' } : m
          ),
          items: prev.items.map((i) =>
            i.id === match.lostItemId || i.id === match.foundItemId
              ? { ...i, status: 'Contacted' }
              : i
          ),
          contactRequests: [newReq, ...prev.contactRequests],
        };
      });
      showToast('Contact request sent to the owner via the CampusFind portal.', 'success');
    },
    [currentUser, showToast]
  );

  const completeReturnForMatch = useCallback(
    (matchId: string) => {
      setAppState((prev) => {
        const match = prev.matches.find((m) => m.id === matchId);
        if (!match) return prev;

        const closedIds = new Set([match.lostItemId, match.foundItemId]);

        return {
          ...prev,
          matches: prev.matches.map((m) => {
            if (m.id === matchId) return { ...m, status: 'returned' };
            if (
              m.status !== 'returned' &&
              (closedIds.has(m.lostItemId) || closedIds.has(m.foundItemId))
            ) {
              return { ...m, status: 'rejected' };
            }
            return m;
          }),
          items: prev.items.map((i) =>
            closedIds.has(i.id) ? { ...i, status: 'Returned' } : i
          ),
          contactRequests: prev.contactRequests.map((r) =>
            r.matchId === matchId ? { ...r, status: 'Returned' } : r
          ),
          users: prev.users.map((u) =>
            u.id === match.finderUserId || u.id === match.ownerUserId
              ? { ...u, stewardPoints: u.stewardPoints + 10 }
              : u
          ),
        };
      });
      showToast(
        'Both lost and found items marked as Returned and archived from active listings.',
        'success'
      );
    },
    [showToast]
  );

  const handleMarkRequestReturned = useCallback(
    (requestId: string) => {
      const req = appState.contactRequests.find((r) => r.id === requestId);
      if (req) {
        completeReturnForMatch(req.matchId);
      }
    },
    [appState.contactRequests, completeReturnForMatch]
  );

  const handleReplyContactRequest = useCallback(
    (requestId: string, text: string) => {
      if (!currentUser) return;
      setAppState((prev) => ({
        ...prev,
        contactRequests: prev.contactRequests.map((r) =>
          r.id === requestId
            ? {
                ...r,
                status: r.status === 'Sent' ? 'Acknowledged' : r.status,
                messages: [
                  ...r.messages,
                  {
                    id: `msg-${Date.now()}`,
                    senderId: currentUser.id,
                    senderName: currentUser.name,
                    text,
                    time: 'Just now',
                  },
                ],
              }
            : r
        ),
      }));
      showToast('Reply sent.', 'success');
    },
    [currentUser, showToast]
  );

  const handleUpdateItem = useCallback((updated: CampusItem) => {
    setAppState((prev) => ({
      ...prev,
      items: prev.items.map((i) => (i.id === updated.id ? updated : i)),
    }));
  }, []);

  const handleDeleteItem = useCallback(
    (itemId: string) => {
      setAppState((prev) => ({
        ...prev,
        items: prev.items.filter((i) => i.id !== itemId),
        matches: prev.matches.filter(
          (m) => m.lostItemId !== itemId && m.foundItemId !== itemId
        ),
        notifications: prev.notifications.filter(
          (n) => n.lostItemId !== itemId && n.foundItemId !== itemId
        ),
      }));
      showToast('Listing removed.', 'info');
    },
    [showToast]
  );

  const handleMarkItemResolved = useCallback(
    (itemId: string) => {
      setAppState((prev) => ({
        ...prev,
        items: prev.items.map((i) => (i.id === itemId ? { ...i, status: 'Returned' } : i)),
      }));
      showToast('Item marked as Returned by Admin.', 'success');
    },
    [showToast]
  );

  const handleMarkNotificationRead = useCallback((notifId: string) => {
    setAppState((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === notifId ? { ...n, read: true } : n
      ),
    }));
  }, []);

  const handleChangeEmail = useCallback(
    async (newEmail: string) => {
      if (!sessionToken) {
        throw new Error('Please sign in with a verified @tezu.ac.in account first.');
      }
      const res = await changeInstitutionalEmail(sessionToken, newEmail);
      // Require verification of the new @tezu.ac.in email before active access continues
      setSessionToken(null);
      setAuthenticatedUser(res.user);
      setPendingReverifyLink(res.previewVerificationLink || null);
      showToast(res.message, 'info');
      return {
        previewVerificationLink: res.previewVerificationLink,
        message: res.message,
      };
    },
    [sessionToken, showToast]
  );

  const handleResetDemoData = useCallback(() => {
    const fresh = resetAppState();
    setAppState((prev) => ({
      ...fresh,
      users: prev.users,
    }));
    setActiveMatchId('TU-8841');
    showToast('Prototype demo data reset to initial seed state.', 'info');
  }, [showToast]);

  const activeItem = useMemo(
    () => appState.items.find((i) => i.id === activeItemId) || null,
    [appState.items, activeItemId]
  );

  const renderToast = () =>
    toast && (
      <div className="fixed bottom-5 right-5 z-[60] max-w-sm">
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
          <span className="flex-1">{toast.message}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="opacity-80 hover:opacity-100 cursor-pointer"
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
        {authenticatedUser && !authenticatedUser.emailVerified
          ? `Your updated institutional email (${authenticatedUser.email}) must be verified before continuing.`
          : 'CampusFind requires a verified @tezu.ac.in Tezpur University institutional email account to submit reports or access your dashboard.'}
      </p>
      <div className="flex items-center justify-center gap-3 pt-2 flex-wrap">
        {pendingReverifyLink && (
          <button
            type="button"
            onClick={() => {
              try {
                const token = new URL(pendingReverifyLink).searchParams.get('verifyToken');
                if (token) void handleVerifyEmailToken(token);
              } catch {
                // ignore
              }
            }}
            className="px-5 py-2.5 rounded-xl bg-secondary text-on-secondary font-label-md font-semibold cursor-pointer"
          >
            Verify New @tezu.ac.in Email Now
          </button>
        )}
        <button
          type="button"
          onClick={() => setAuthModalOpen(true)}
          className="px-5 py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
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
        users={appState.users}
        currentUser={currentUser}
        adminSetupRequired={adminSetupRequired}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(token, user, allUsers, message) => {
          setSessionToken(token);
          setAuthenticatedUser(user);
          setPendingReverifyLink(null);
          if (user.role === 'admin') {
            setAdminSetupRequired(false);
          }
          setAppState((prev) => ({
            ...prev,
            users: allUsers,
            currentUserId: user.id,
          }));
          if (message) showToast(message, 'success');
        }}
        onSignOut={() => {
          setSessionToken(null);
          setAuthenticatedUser(null);
          setPendingReverifyLink(null);
          showToast('Signed out of CampusFind.', 'info');
        }}
      />
      <InfoModal topic={infoTopic} onClose={() => setInfoTopic(null)} />
      {renderToast()}
    </>
  );

  if (route === 'dashboard') {
    if (!currentUser) {
      return (
        <div className="min-h-screen flex flex-col bg-surface">
          <Header
            currentRoute={route}
            onNavigate={handleNavigate}
            currentUser={currentUser}
            unreadNotifications={0}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
          <main className="w-full pt-[106px] flex-grow bg-surface">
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
          onVerifyEmailToken={handleVerifyEmailToken}
          onResetDemoData={handleResetDemoData}
          onOpenAuth={() => setAuthModalOpen(true)}
          onOpenInfoModal={setInfoTopic}
        />
        {sharedModals}
      </>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <Header
        currentRoute={route}
        onNavigate={handleNavigate}
        currentUser={currentUser}
        unreadNotifications={unreadNotifications}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <main className="w-full pt-[106px] flex-grow bg-surface">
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
            onOpenAuth={() => setAuthModalOpen(true)}
            onZoomImage={(url, caption) => setZoomImage({ url, caption })}
            onShowToast={showToast}
          />
        )}

        {route === 'admin' && (
          <AdminDashboardPage
            currentUser={currentUser || GUEST_USER}
            items={appState.items}
            matches={appState.matches}
            onNavigate={handleNavigate}
            onMarkItemResolved={handleMarkItemResolved}
            onDeleteItem={handleDeleteItem}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        )}
      </main>

      <Footer onNavigate={handleNavigate} onOpenInfoModal={setInfoTopic} />
      {sharedModals}
    </div>
  );
}
