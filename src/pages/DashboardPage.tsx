import React, { useMemo, useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import { BRAND_LOGO_URL } from '../data/mockData';
import {
  CampusItem,
  ContactRequest,
  DashboardTab,
  MatchNotification,
  PageRoute,
  PotentialMatchPair,
  UserAccount,
} from '../types';
import { TEZU_EMAIL_ERROR_MESSAGE, validateTezuEmail } from '../utils/emailValidation';

interface DashboardPageProps {
  currentUser: UserAccount;
  items: CampusItem[];
  matches: PotentialMatchPair[];
  notifications: MatchNotification[];
  contactRequests: ContactRequest[];
  onNavigate: (
    route: PageRoute,
    opts?: { matchId?: string; itemId?: string }
  ) => void;
  onMarkNotificationRead: (notifId: string) => void;
  onReplyContactRequest: (requestId: string, text: string) => void;
  onMarkRequestReturned: (requestId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onChangeEmail: (newEmail: string) => Promise<{ email: string; message: string }>;
  onVerifyEmailChangeOtp: (email: string, otp: string) => Promise<void>;
  onOpenAuth: () => void;
  onOpenInfoModal: (topic: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  currentUser,
  items,
  matches,
  notifications,
  contactRequests,
  onNavigate,
  onMarkNotificationRead,
  onReplyContactRequest,
  onMarkRequestReturned,
  onDeleteItem,
  onChangeEmail,
  onVerifyEmailChangeOtp,
  onOpenAuth,
  onOpenInfoModal,
}) => {
  const [activeTab, setActiveTab] = useState<DashboardTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [reportFilter, setReportFilter] = useState<'all' | 'lost' | 'found'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [previewEmpty, setPreviewEmpty] = useState(false);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [newEmailInput, setNewEmailInput] = useState('');
  const [emailChangeError, setEmailChangeError] = useState<string | null>(null);
  const [pendingChangedEmail, setPendingChangedEmail] = useState<string | null>(null);
  const [emailChangeOtp, setEmailChangeOtp] = useState('');
  const [emailChangeBusy, setEmailChangeBusy] = useState(false);

  const myItems = useMemo(
    () => items.filter((i) => i.reporterId === currentUser.id),
    [items, currentUser.id]
  );

  const myLostItems = myItems.filter((i) => i.type === 'lost' && i.status !== 'Returned');
  const myFoundItems = myItems.filter((i) => i.type === 'found' && i.status !== 'Returned');
  const myReturnedItems = myItems.filter((i) => i.status === 'Returned');

  const myMatches = useMemo(
    () =>
      matches.filter(
        (m) =>
          m.status !== 'rejected' &&
          (m.finderUserId === currentUser.id || m.ownerUserId === currentUser.id)
      ),
    [matches, currentUser.id]
  );

  const myNotifications = useMemo(
    () => notifications.filter((n) => n.recipientUserId === currentUser.id),
    [notifications, currentUser.id]
  );
  const unreadCount = myNotifications.filter((n) => !n.read).length;

  const myContactRequests = useMemo(
    () =>
      contactRequests.filter(
        (c) => c.finderUserId === currentUser.id || c.ownerUserId === currentUser.id
      ),
    [contactRequests, currentUser.id]
  );

  const filteredReports = useMemo(() => {
    return myItems.filter((item) => {
      if (reportFilter === 'lost' && item.type !== 'lost') return false;
      if (reportFilter === 'found' && item.type !== 'found') return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.title.toLowerCase().includes(q) ||
          item.location.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [myItems, reportFilter, searchQuery]);

  const sidebarItems: {
    id: DashboardTab;
    label: string;
    icon: string;
    badge?: number;
  }[] = [
    { id: 'overview', label: 'Overview', icon: 'grid_view' },
    { id: 'my-reports', label: 'My Lost & Found', icon: 'inventory_2', badge: myItems.length },
    {
      id: 'ai-matches',
      label: 'Potential Matches',
      icon: 'auto_awesome',
      badge: myMatches.filter((m) => m.status === 'pending').length || undefined,
    },
    {
      id: 'notifications',
      label: 'Notifications',
      icon: 'notifications',
      badge: unreadCount || undefined,
    },
    {
      id: 'contact-requests',
      label: 'Contact Requests',
      icon: 'chat',
      badge: myContactRequests.filter((c) => c.status !== 'Returned').length || undefined,
    },
    {
      id: 'returned-items',
      label: 'Returned Items',
      icon: 'task_alt',
      badge: myReturnedItems.length || undefined,
    },
    { id: 'preferences', label: 'Account Settings', icon: 'settings' },
  ];

  const activeTabItem = sidebarItems.find((item) => item.id === activeTab) || sidebarItems[0];

  const renderEmptyState = () => (
    <div className="bg-surface-container-lowest rounded-2xl p-6 sm:p-space-xl text-center shadow-sm flex flex-col items-center justify-center">
      <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-surface-container flex items-center justify-center text-primary mb-space-md">
        <span className="material-symbols-outlined text-[32px] sm:text-[36px]">inventory_2</span>
      </div>
      <span className="font-label-sm uppercase font-bold text-secondary tracking-widest">
        Your Workspace
      </span>
      <h3 className="font-headline-md text-on-surface font-bold mt-1">
        No lost or found reports to show here yet
      </h3>
      <p className="font-body-md text-on-surface-variant max-w-md mx-auto mt-space-xs mb-space-lg">
        Whether you misplaced a calculator in a lecture hall or found someone&apos;s keys at the
        canteen, report an item to activate AI matching across Tezpur University.
      </p>
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 w-full sm:w-auto">
        <button
          type="button"
          onClick={() => onNavigate('report-lost')}
          className="w-full sm:w-auto min-h-[44px] justify-center px-space-lg py-2.5 rounded-xl bg-primary-container text-on-primary font-label-md font-semibold hover:bg-primary transition-all flex items-center gap-2 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]">add_circle</span>
          <span>Report a Lost Item</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('report-found')}
          className="w-full sm:w-auto min-h-[44px] justify-center px-space-lg py-2.5 rounded-xl bg-surface-container text-on-surface font-label-md hover:bg-surface-container-high transition-colors flex items-center gap-2 cursor-pointer"
        >
          <span className="material-symbols-outlined text-[18px]">volunteer_activism</span>
          <span>Report a Found Item</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-surface flex flex-col lg:flex-row overflow-x-clip">
      {/* Desktop Left Workspace Sidebar */}
      <aside className="hidden lg:flex lg:fixed lg:left-0 lg:top-0 lg:h-full lg:w-64 bg-surface-container-low z-40 flex-col justify-between py-space-lg shadow-[0_1px_8px_rgba(19,78,63,0.06)]">
        <div className="flex flex-col gap-space-lg px-space-md">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="flex items-center gap-space-sm px-space-sm text-left cursor-pointer"
          >
            <div className="h-8 w-8 flex items-center justify-center">
              <ResilientImage
                src={BRAND_LOGO_URL}
                alt="CampusFind Logo"
                className="h-8 w-auto object-contain"
                fallbackIcon="school"
              />
            </div>
            <div className="flex flex-col">
              <span className="font-headline-sm text-primary font-bold">CampusFind</span>
              <span className="font-label-sm text-on-surface-variant">TU Workspace</span>
            </div>
          </button>

          <nav className="flex flex-col gap-1">
            {sidebarItems.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex items-center justify-between gap-space-sm px-space-md py-space-sm rounded-xl transition-all cursor-pointer whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-primary-container text-on-primary font-semibold'
                      : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface font-body-md'
                  }`}
                >
                  <span className="flex items-center gap-space-sm">
                    <span className="material-symbols-outlined text-[20px]">{tab.icon}</span>
                    <span>{tab.label}</span>
                  </span>
                  {tab.badge !== undefined && tab.badge > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums ${
                        active
                          ? 'bg-secondary-container text-on-secondary-container'
                          : 'bg-tertiary-fixed text-on-tertiary-fixed'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="px-space-md flex flex-col gap-space-sm">
          <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm">
            <div className="flex items-center gap-space-xs font-label-md text-primary font-bold">
              <span className="material-symbols-outlined text-[16px] text-secondary">shield</span>
              <span>Safety Zone</span>
            </div>
            <p className="font-label-sm text-on-surface-variant mt-1">
              Security Desk Gate 1 &amp; Central Library Desk active for verified handovers.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenAuth}
            className="flex items-center gap-space-sm px-space-sm py-2 rounded-xl hover:bg-surface-container text-left cursor-pointer"
          >
            <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary font-label-sm font-bold shrink-0">
              {currentUser.initials}
            </div>
            <div className="flex flex-col truncate">
              <span className="font-label-md text-on-surface font-semibold truncate">
                {currentUser.name}
              </span>
              <span className="font-label-sm text-on-surface-variant truncate">
                Verified Account ({currentUser.role})
              </span>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar (Desktop + Compact Collapsible Mobile Header) */}
        <header className="sticky top-0 bg-surface/95 backdrop-blur-xl shadow-[0_1px_8px_rgba(19,78,63,0.06)] z-30">
          <div className="h-16 flex items-center justify-between px-3 sm:px-6 lg:px-space-xl gap-2">
            {/* Mobile Menu Trigger + Brand */}
            <div className="flex lg:hidden items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setMobileNavOpen((prev) => !prev)}
                aria-expanded={mobileNavOpen}
                aria-label="Toggle workspace menu"
                className="min-w-[44px] min-h-[44px] -ml-1 rounded-xl flex items-center justify-center text-primary hover:bg-surface-container-low cursor-pointer shrink-0"
              >
                <span className="material-symbols-outlined text-[24px]">
                  {mobileNavOpen ? 'close' : 'menu'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="flex items-center gap-2 min-w-0 text-left cursor-pointer"
              >
                <ResilientImage
                  src={BRAND_LOGO_URL}
                  alt="CampusFind Logo"
                  className="h-7 w-7 object-contain shrink-0"
                  fallbackIcon="school"
                />
                <div className="min-w-0">
                  <span className="font-title-md text-primary font-bold block leading-tight truncate">
                    CampusFind
                  </span>
                  <span className="font-label-sm text-on-surface-variant block leading-tight truncate">
                    {activeTabItem.label}
                  </span>
                </div>
              </button>
            </div>

            {/* Desktop Portal Links */}
            <div className="hidden lg:flex items-center gap-space-md">
              <nav className="flex items-center gap-space-lg">
                <button
                  type="button"
                  onClick={() => onNavigate('home')}
                  className="font-body-sm text-on-surface-variant hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                >
                  Public Portal
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('lost-items')}
                  className="font-body-sm text-on-surface-variant hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                >
                  Lost Items
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('found-items')}
                  className="font-body-sm text-on-surface-variant hover:text-primary transition-colors cursor-pointer whitespace-nowrap"
                >
                  Found Items
                </button>
                {(currentUser.role === 'admin' || currentUser.role === 'super_admin') && (
                  <button
                    type="button"
                    onClick={() => onNavigate('admin')}
                    className="font-label-md text-secondary font-bold hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Admin Console
                  </button>
                )}
              </nav>
            </div>

            {/* Right Actions */}
            <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate('report-lost')}
                className="min-h-[40px] bg-primary-container text-on-primary hover:bg-primary transition-all px-3 sm:px-3.5 py-2 rounded-xl font-label-md flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[16px]">add</span>
                <span className="sm:hidden">Report</span>
                <span className="hidden sm:inline">Report Item</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab('notifications');
                  setMobileNavOpen(false);
                }}
                className="relative min-w-[40px] min-h-[40px] flex items-center justify-center text-on-surface-variant hover:text-primary rounded-lg cursor-pointer"
                title="View Match Notifications"
                aria-label="View Match Notifications"
              >
                <span className="material-symbols-outlined text-[20px]">notifications</span>
                {unreadCount > 0 && (
                  <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-tertiary-container" />
                )}
              </button>
              <button
                type="button"
                onClick={onOpenAuth}
                className="w-9 h-9 rounded-full bg-primary text-on-primary flex items-center justify-center font-label-sm font-bold cursor-pointer shrink-0"
                title="Account & Sign In"
                aria-label="Account & Sign In"
              >
                {currentUser.initials}
              </button>
            </div>
          </div>

          {/* Mobile & Tablet Collapsible Workspace Menu */}
          {mobileNavOpen && (
            <div className="lg:hidden bg-surface-container-low border-t border-outline-variant/20 px-3 py-3 max-h-[calc(100dvh-4rem)] overflow-y-auto space-y-3 shadow-lg">
              <div className="space-y-1">
                <span className="px-2 font-label-sm uppercase tracking-wider text-outline font-semibold">
                  Workspace Sections
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
                  {sidebarItems.map((tab) => {
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(tab.id);
                          setMobileNavOpen(false);
                        }}
                        className={`min-h-[44px] flex items-center justify-between gap-2 px-3 py-2 rounded-xl transition-all cursor-pointer ${
                          active
                            ? 'bg-primary-container text-on-primary font-semibold'
                            : 'bg-surface-container-lowest/70 text-on-surface hover:bg-surface-container'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <span className="material-symbols-outlined text-[20px] shrink-0">
                            {tab.icon}
                          </span>
                          <span className="truncate font-label-md">{tab.label}</span>
                        </span>
                        {tab.badge !== undefined && tab.badge > 0 && (
                          <span
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold tabular-nums shrink-0 ${
                              active
                                ? 'bg-secondary-container text-on-secondary-container'
                                : 'bg-tertiary-fixed text-on-tertiary-fixed'
                            }`}
                          >
                            {tab.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-outline-variant/20 pt-3 space-y-1.5">
                <span className="px-2 font-label-sm uppercase tracking-wider text-outline font-semibold">
                  Portal Navigation
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      onNavigate('home');
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-lowest text-on-surface font-label-md text-left hover:bg-surface-container cursor-pointer"
                  >
                    Public Portal
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      onNavigate('lost-items');
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-lowest text-on-surface font-label-md text-left hover:bg-surface-container cursor-pointer"
                  >
                    Lost Items
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      onNavigate('found-items');
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-lowest text-on-surface font-label-md text-left hover:bg-surface-container cursor-pointer"
                  >
                    Found Items
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMobileNavOpen(false);
                      onNavigate('report-found');
                    }}
                    className="min-h-[44px] px-3 py-2 rounded-xl bg-secondary-container text-on-secondary-container font-label-md font-semibold text-left cursor-pointer"
                  >
                    Report Found
                  </button>
                  {(currentUser.role === 'admin' || currentUser.role === 'super_admin') && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileNavOpen(false);
                        onNavigate('admin');
                      }}
                      className="col-span-2 min-h-[44px] px-3 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold text-center cursor-pointer"
                    >
                      Open Admin Console
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </header>

        <main className="w-full px-3 sm:px-6 lg:px-space-xl py-5 sm:py-space-lg space-y-5 sm:space-y-space-lg">
          {/* Profile Banner */}
          <div className="bg-surface-container-lowest rounded-2xl p-4 sm:p-space-lg shadow-sm relative overflow-hidden">
            <div className="absolute -right-16 -top-16 w-64 h-64 bg-secondary-container/20 rounded-full blur-3xl pointer-events-none" />
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md relative z-10">
              <div className="flex items-start sm:items-center gap-3 sm:gap-space-md min-w-0">
                <div className="relative shrink-0">
                  <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-primary-container text-on-primary flex items-center justify-center font-headline-md shadow-sm">
                    {currentUser.initials}
                  </div>
                  <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-secondary text-on-secondary flex items-center justify-center shadow-sm">
                    <span className="material-symbols-outlined text-[13px]">verified</span>
                  </span>
                </div>
                <div className="flex flex-col min-w-0 flex-1">
                  <div className="flex items-center gap-space-xs flex-wrap">
                    <h2 className="font-headline-sm text-on-surface font-bold break-words">
                      {currentUser.name}
                    </h2>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-label-sm font-semibold uppercase">
                      {currentUser.role}
                    </span>
                  </div>
                  <p className="font-body-sm text-on-surface-variant mt-0.5 break-words">
                    {currentUser.rollNo} • {currentUser.department}
                  </p>
                  <div className="flex items-center gap-space-md text-on-surface-variant font-label-sm mt-1 flex-wrap">
                    <span className="flex items-center gap-1 break-words">
                      <span className="material-symbols-outlined text-[14px] text-secondary shrink-0">
                        domain
                      </span>
                      {currentUser.hostel}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:flex items-center gap-2 sm:gap-space-sm flex-wrap">
                <button
                  type="button"
                  onClick={() => setPreviewEmpty((prev) => !prev)}
                  className="min-h-[44px] justify-center px-space-md py-2 rounded-xl bg-surface-container-high text-on-surface font-label-md hover:bg-surface-container transition-all flex items-center gap-1.5 cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[18px]">preview</span>
                  <span>{previewEmpty ? 'Exit Empty Preview' : 'Preview Empty State'}</span>
                </button>
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="min-h-[44px] justify-center px-space-md py-2 rounded-xl bg-surface-container-low text-primary font-label-md font-semibold hover:bg-surface-container transition-all cursor-pointer"
                >
                  Account / Sign Out
                </button>
              </div>
            </div>
          </div>

          {activeTab === 'overview' && (
            <>
              {/* Metrics Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-space-md tabular-nums">
                <div className="bg-surface-container-lowest p-3.5 sm:p-space-md rounded-2xl shadow-sm min-w-0">
                  <div className="flex items-start justify-between gap-1 text-on-surface-variant">
                    <span className="font-label-sm sm:font-label-md leading-snug">
                      My Active Lost Items
                    </span>
                    <span className="material-symbols-outlined text-tertiary-container text-[18px] sm:text-[20px] shrink-0">
                      search_off
                    </span>
                  </div>
                  <div className="mt-2 sm:my-space-sm flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-2xl sm:font-display-lg text-on-surface font-bold leading-none">
                      {previewEmpty ? 0 : myLostItems.length}
                    </span>
                    <span className="font-label-sm text-on-surface-variant">open searches</span>
                  </div>
                </div>

                <div className="bg-surface-container-lowest p-3.5 sm:p-space-md rounded-2xl shadow-sm min-w-0">
                  <div className="flex items-start justify-between gap-1 text-on-surface-variant">
                    <span className="font-label-sm sm:font-label-md leading-snug">
                      My Found Items
                    </span>
                    <span className="material-symbols-outlined text-secondary text-[18px] sm:text-[20px] shrink-0">
                      inventory_2
                    </span>
                  </div>
                  <div className="mt-2 sm:my-space-sm flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-2xl sm:font-display-lg text-on-surface font-bold leading-none">
                      {previewEmpty ? 0 : myFoundItems.length}
                    </span>
                    <span className="font-label-sm text-on-surface-variant">in custody</span>
                  </div>
                </div>

                <div className="bg-surface-container-lowest p-3.5 sm:p-space-md rounded-2xl shadow-sm min-w-0">
                  <div className="flex items-start justify-between gap-1 text-on-surface-variant">
                    <span className="font-label-sm sm:font-label-md leading-snug">
                      Potential Matches
                    </span>
                    <span className="material-symbols-outlined text-primary text-[18px] sm:text-[20px] shrink-0">
                      auto_awesome
                    </span>
                  </div>
                  <div className="mt-2 sm:my-space-sm flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-2xl sm:font-display-lg text-primary font-bold leading-none">
                      {previewEmpty ? 0 : myMatches.length}
                    </span>
                    <span className="font-label-sm text-on-surface-variant">
                      {unreadCount} unread alert(s)
                    </span>
                  </div>
                </div>

                <div className="bg-surface-container-lowest p-3.5 sm:p-space-md rounded-2xl shadow-sm min-w-0">
                  <div className="flex items-start justify-between gap-1 text-on-surface-variant">
                    <span className="font-label-sm sm:font-label-md leading-snug">
                      Returned Items
                    </span>
                    <span className="material-symbols-outlined text-secondary text-[18px] sm:text-[20px] shrink-0">
                      task_alt
                    </span>
                  </div>
                  <div className="mt-2 sm:my-space-sm flex items-baseline gap-1.5 flex-wrap">
                    <span className="text-2xl sm:font-display-lg text-on-surface font-bold leading-none">
                      {previewEmpty ? 0 : myReturnedItems.length}
                    </span>
                    <span className="font-label-sm text-secondary font-semibold">completed</span>
                  </div>
                </div>
              </div>

              {/* Finder Notification Alert Banner */}
              {!previewEmpty && myNotifications.length > 0 && (
                <div className="bg-tertiary-fixed/40 rounded-2xl p-4 sm:p-space-lg shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="flex items-start gap-3 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-tertiary-container text-on-tertiary flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined">notifications_active</span>
                    </div>
                    <div className="min-w-0">
                      <span className="font-label-sm uppercase font-bold text-tertiary">
                        Finder Match Alert
                      </span>
                      <h3 className="font-title-md text-on-surface font-bold break-words">
                        {myNotifications[0].title}
                      </h3>
                      <p className="font-body-sm text-on-surface-variant break-words">
                        {myNotifications[0].message}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onMarkNotificationRead(myNotifications[0].id);
                      onNavigate('ai-matches', { matchId: myNotifications[0].matchId });
                    }}
                    className="w-full md:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold hover:bg-primary-container cursor-pointer shrink-0"
                  >
                    Review Potential Match
                  </button>
                </div>
              )}

              {previewEmpty || myItems.length === 0 ? (
                renderEmptyState()
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-headline-sm text-on-surface font-bold">
                      My Recent Reports ({myItems.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => setActiveTab('my-reports')}
                      className="font-label-md text-secondary font-semibold hover:underline cursor-pointer"
                    >
                      Manage All →
                    </button>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-space-lg">
                    {myItems.slice(0, 6).map((item) => (
                      <div
                        key={item.id}
                        className="bg-surface-container-lowest rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between min-w-0"
                      >
                        <div>
                          <div className="relative h-44 bg-surface-container-high">
                            <ResilientImage
                              src={item.imageUrl}
                              alt={item.title}
                              className="w-full h-full object-cover object-center"
                              fallbackTitle={item.title}
                            />
                            <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-surface-container-lowest/90 font-label-sm font-semibold text-primary">
                              {item.status}
                            </span>
                            <span className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] truncate px-2.5 py-1 rounded-lg bg-on-surface/75 text-on-primary font-label-sm">
                              {item.type === 'lost' ? 'Lost' : 'Found'} • {item.refCode}
                            </span>
                          </div>
                          <div className="p-4 space-y-1 min-w-0">
                            <h4 className="font-title-md text-on-surface font-bold truncate">
                              {item.title}
                            </h4>
                            <p className="font-label-sm text-on-surface-variant truncate">
                              {item.location} • {item.reportedDate}
                            </p>
                          </div>
                        </div>
                        <div className="p-4 pt-0 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onNavigate('item-details', { itemId: item.id })}
                            className="flex-1 min-h-[44px] py-2 px-3 rounded-xl bg-surface-container-low hover:bg-surface-container text-primary font-label-md font-semibold cursor-pointer whitespace-nowrap"
                          >
                            View / Edit
                          </button>
                          {item.matchId && item.status !== 'Returned' && (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate('ai-matches', { matchId: item.matchId })
                              }
                              className="flex-1 min-h-[44px] py-2 px-3 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Match Review
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}

          {activeTab === 'my-reports' && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {(['all', 'lost', 'found'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setReportFilter(f)}
                      className={`min-h-[40px] px-3.5 sm:px-4 py-2 rounded-xl font-label-md font-semibold cursor-pointer capitalize ${
                        reportFilter === f
                          ? 'bg-primary text-on-primary'
                          : 'bg-surface-container-lowest text-on-surface-variant'
                      }`}
                    >
                      {f === 'all' ? 'All My Reports' : `My ${f} Items`}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search my reports..."
                  className="w-full sm:w-64 min-w-0 h-11 px-4 rounded-xl bg-surface-container-lowest text-on-surface font-body-sm shadow-sm"
                />
              </div>

              {filteredReports.length === 0 ? (
                renderEmptyState()
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                  {filteredReports.map((item) => (
                    <div
                      key={item.id}
                      className="bg-surface-container-lowest rounded-2xl overflow-hidden shadow-sm flex flex-col justify-between min-w-0"
                    >
                      <div>
                        <div className="relative h-48 bg-surface-container-high">
                          <ResilientImage
                            src={item.imageUrl}
                            alt={item.title}
                            className="w-full h-full object-cover object-center"
                            fallbackTitle={item.title}
                          />
                          <span className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-surface-container-lowest/90 font-label-sm font-semibold text-primary">
                            {item.status}
                          </span>
                        </div>
                        <div className="p-4 space-y-1.5 min-w-0">
                          <span className="font-label-sm text-secondary font-semibold uppercase block truncate">
                            {item.type} • {item.category}
                          </span>
                          <h4 className="font-title-md text-on-surface font-bold truncate">
                            {item.title}
                          </h4>
                          <p className="font-body-sm text-on-surface-variant line-clamp-2 break-words">
                            {item.description}
                          </p>
                          <p className="font-label-sm text-outline truncate">
                            {item.location} • {item.reportedDate}
                          </p>
                        </div>
                      </div>
                      <div className="p-4 pt-0 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onNavigate('item-details', { itemId: item.id })}
                          className="flex-1 min-h-[44px] py-2 px-3 rounded-xl bg-surface-container-low hover:bg-surface-container text-primary font-label-md font-semibold cursor-pointer"
                        >
                          Details / Edit
                        </button>
                        {item.status !== 'Returned' && (
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-error-container/40 text-error font-label-md font-semibold hover:bg-error-container/70 cursor-pointer"
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'ai-matches' && (
            <div className="space-y-4">
              <h3 className="font-headline-sm text-on-surface font-bold">
                Potential Matches Involving Your Reports ({myMatches.length})
              </h3>
              {myMatches.length === 0 ? (
                <div className="bg-surface-container-lowest rounded-2xl p-8 text-center font-body-md text-on-surface-variant">
                  No active potential matches currently linked to your account.
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {myMatches.map((m) => {
                    const mLost = items.find((i) => i.id === m.lostItemId);
                    const mFound = items.find((i) => i.id === m.foundItemId);
                    const isFinderRole = m.finderUserId === currentUser.id;
                    const statusLabel =
                      m.status === 'pending' ? 'Awaiting Finder Review' : m.status.toUpperCase();
                    return (
                      <div
                        key={m.id}
                        className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm space-y-3"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-label-sm px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-bold tabular-nums">
                            {m.overallScore}% Match • {statusLabel}
                          </span>
                          <span className="font-label-sm text-outline">
                            Your Role: {isFinderRole ? 'Finder' : 'Owner'}
                          </span>
                        </div>
                        <h4 className="font-title-md text-on-surface font-bold">
                          Potential Match Detected!
                        </h4>
                        <div className="bg-surface-container-low rounded-xl p-3 space-y-1 font-body-sm">
                          <div>
                            <strong>Lost Item:</strong> {mLost?.title || 'Lost Item'}
                          </div>
                          <div>
                            <strong>Found Item:</strong> {mFound?.title || 'Found Item'}
                          </div>
                          <div>
                            <strong>AI Explanation:</strong> {m.explanation}
                          </div>
                          <div>
                            <strong>Status:</strong> {statusLabel}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onNavigate('ai-matches', { matchId: m.id })}
                          className="w-full min-h-[44px] py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold hover:bg-primary-container cursor-pointer"
                        >
                          Open Side-by-Side Comparison
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="space-y-4">
              <h3 className="font-headline-sm text-on-surface font-bold">
                Finder Notifications ({myNotifications.length})
              </h3>
              {myNotifications.length === 0 ? (
                <div className="bg-surface-container-lowest rounded-2xl p-6 sm:p-8 text-center font-body-md text-on-surface-variant">
                  No match alerts for {currentUser.name}. Remember: under CampusFind workflow,
                  potential match notifications are sent specifically to the finder to review.
                </div>
              ) : (
                <div className="space-y-3">
                  {myNotifications.map((n) => {
                    const linkedMatch = matches.find((m) => m.id === n.matchId);
                    const nLost = items.find((i) => i.id === n.lostItemId);
                    const nFound = items.find((i) => i.id === n.foundItemId);
                    const statusLabel =
                      linkedMatch?.status === 'pending' || !linkedMatch
                        ? 'Awaiting Finder Review'
                        : linkedMatch.status.toUpperCase();
                    return (
                      <div
                        key={n.id}
                        className={`rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                          n.read
                            ? 'bg-surface-container-lowest'
                            : 'bg-tertiary-fixed/30 border border-tertiary-fixed'
                        }`}
                      >
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            {!n.read && (
                              <span className="w-2 h-2 rounded-full bg-tertiary-container shrink-0" />
                            )}
                            <h4 className="font-title-md font-bold text-on-surface">
                              Potential Match Detected!
                            </h4>
                            <span className="font-label-sm px-2 py-0.5 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-semibold">
                              Status: {statusLabel}
                            </span>
                            <span className="font-label-sm text-outline">{n.createdAt}</span>
                          </div>
                          {nLost && nFound ? (
                            <div className="font-body-sm text-on-surface-variant space-y-0.5 break-words">
                              <div>
                                <strong>Lost Item:</strong> {nLost.title} •{' '}
                                <strong>Found Item:</strong> {nFound.title}
                              </div>
                              {linkedMatch && (
                                <div>
                                  <strong>AI Explanation:</strong> {linkedMatch.explanation} (
                                  {linkedMatch.overallScore}%)
                                </div>
                              )}
                            </div>
                          ) : (
                            <p className="font-body-sm text-on-surface-variant break-words">
                              {n.message}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onMarkNotificationRead(n.id);
                            onNavigate('ai-matches', { matchId: n.matchId });
                          }}
                          className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold shrink-0 cursor-pointer"
                        >
                          Review Match
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'contact-requests' && (
            <div className="space-y-4">
              <h3 className="font-headline-sm text-on-surface font-bold">
                Contact Requests &amp; Handover Coordination ({myContactRequests.length})
              </h3>
              {myContactRequests.length === 0 ? (
                <div className="bg-surface-container-lowest rounded-2xl p-6 sm:p-8 text-center font-body-md text-on-surface-variant">
                  No handover contact requests yet. Contact requests appear after a finder accepts a
                  potential match and messages the owner.
                </div>
              ) : (
                <div className="space-y-4">
                  {myContactRequests.map((req) => {
                    const lost = items.find((i) => i.id === req.lostItemId);
                    const draft = replyDrafts[req.id] || '';
                    return (
                      <div
                        key={req.id}
                        className="bg-surface-container-lowest rounded-2xl p-4 sm:p-5 shadow-sm space-y-4"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-surface-container pb-3">
                          <div className="min-w-0">
                            <h4 className="font-title-md font-bold text-on-surface break-words">
                              {lost?.title || `Match #${req.matchId}`}
                            </h4>
                            <p className="font-label-sm text-on-surface-variant break-words">
                              Finder: {req.finderName} ↔ Owner: {req.ownerName} • Meeting Point:{' '}
                              <strong>{req.meetingLocation}</strong>
                            </p>
                          </div>
                          <span
                            className={`px-3 py-1 rounded-full font-label-sm font-bold shrink-0 ${
                              req.status === 'Returned'
                                ? 'bg-secondary-container text-on-secondary-container'
                                : 'bg-primary-fixed text-on-primary-fixed'
                            }`}
                          >
                            {req.status}
                          </span>
                        </div>

                        <div className="space-y-2">
                          {req.messages.map((m) => (
                            <div
                              key={m.id}
                              className={`p-3 rounded-xl font-body-sm ${
                                m.senderId === currentUser.id
                                  ? 'bg-primary-fixed/40 text-on-surface'
                                  : 'bg-surface-container-low text-on-surface'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 font-label-sm text-outline mb-1">
                                <strong>{m.senderName}</strong>
                                <span>{m.time}</span>
                              </div>
                              <p className="break-words">{m.text}</p>
                            </div>
                          ))}
                        </div>

                        {req.status !== 'Returned' && (
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 pt-1">
                            <input
                              type="text"
                              value={draft}
                              onChange={(e) =>
                                setReplyDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                              }
                              placeholder="Send a safe handover reply..."
                              className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                if (!draft.trim()) return;
                                onReplyContactRequest(req.id, draft.trim());
                                setReplyDrafts((prev) => ({ ...prev, [req.id]: '' }));
                              }}
                              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Send Reply
                            </button>
                            <button
                              type="button"
                              onClick={() => onMarkRequestReturned(req.id)}
                              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-secondary text-on-secondary font-label-md font-semibold cursor-pointer whitespace-nowrap"
                            >
                              Mark as Returned
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'returned-items' && (
            <div className="space-y-4">
              <h3 className="font-headline-sm text-on-surface font-bold">
                Returned Items Archive ({myReturnedItems.length})
              </h3>
              {myReturnedItems.length === 0 ? (
                <div className="bg-surface-container-lowest rounded-2xl p-6 sm:p-8 text-center font-body-md text-on-surface-variant">
                  No returned items archived under your account yet.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {myReturnedItems.map((item) => (
                    <div
                      key={item.id}
                      className="bg-surface-container-lowest rounded-2xl p-4 shadow-sm flex items-center gap-3 min-w-0"
                    >
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-surface-container shrink-0">
                        <ResilientImage
                          src={item.imageUrl}
                          alt={item.title}
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="font-label-sm px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-semibold">
                          Returned
                        </span>
                        <h4 className="font-title-md text-on-surface font-bold truncate mt-1">
                          {item.title}
                        </h4>
                        <p className="font-label-sm text-outline truncate">
                          {item.location} • {item.reportedDate}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'preferences' && (
            <div className="bg-surface-container-lowest rounded-2xl p-4 sm:p-space-lg shadow-sm space-y-6 max-w-2xl">
              <div>
                <h3 className="font-headline-sm text-on-surface font-bold">
                  Institutional Account &amp; Verification Status
                </h3>
                <p className="font-body-sm text-on-surface-variant mt-1">
                  CampusFind restricts all accounts to verified <strong>@tezu.ac.in</strong>{' '}
                  institutional email addresses.
                </p>
              </div>

              <div className="bg-surface-container-low rounded-xl p-4 space-y-2 font-body-sm">
                <div className="break-words">
                  <strong>Signed-in Account:</strong> {currentUser.name} ({currentUser.role})
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <strong>Institutional Email:</strong>{' '}
                  <span className="break-all">{currentUser.email}</span>
                  <span
                    className={`px-2 py-0.5 rounded-full font-label-sm font-bold ${
                      currentUser.emailVerified
                        ? 'bg-secondary-container text-on-secondary-container'
                        : 'bg-error-container text-on-error-container'
                    }`}
                  >
                    {currentUser.emailVerified ? 'Verified @tezu.ac.in' : 'Pending Verification'}
                  </span>
                </div>
                <div>
                  <strong>University Roll / Staff ID:</strong> {currentUser.rollNo}
                </div>
                <div>
                  <strong>Department:</strong> {currentUser.department}
                </div>
              </div>

              {currentUser.role !== 'super_admin' && (
                <div className="bg-surface-container-low rounded-xl p-4 space-y-3">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      setEmailChangeError(null);
                      const check = validateTezuEmail(newEmailInput);
                      if (!check.valid) {
                        setEmailChangeError(TEZU_EMAIL_ERROR_MESSAGE);
                        return;
                      }
                      setEmailChangeBusy(true);
                      try {
                        const res = await onChangeEmail(check.normalizedEmail);
                        setPendingChangedEmail(res.email);
                        setEmailChangeOtp('');
                        setNewEmailInput('');
                      } catch (err: unknown) {
                        setEmailChangeError(
                          err instanceof Error ? err.message : 'Unable to update email.'
                        );
                      } finally {
                        setEmailChangeBusy(false);
                      }
                    }}
                    noValidate
                    className="space-y-3"
                  >
                    <h4 className="font-title-md text-on-surface font-bold">
                      Update Institutional Email Address
                    </h4>
                    <p className="font-body-sm text-on-surface-variant">
                      Only <strong>@tezu.ac.in</strong> addresses are permitted. Updating your email
                      sends a 6-digit OTP to verify the new address before continuing.
                    </p>
                    {emailChangeError && (
                      <div
                        role="alert"
                        className="rounded-xl bg-error-container text-on-error-container px-3 py-2 font-body-sm font-medium"
                      >
                        {emailChangeError}
                      </div>
                    )}
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="email"
                        value={newEmailInput}
                        onChange={(e) => setNewEmailInput(e.target.value)}
                        placeholder="newname@tezu.ac.in"
                        className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-lowest text-on-surface font-body-sm"
                      />
                      <button
                        type="submit"
                        disabled={emailChangeBusy}
                        className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {emailChangeBusy ? 'Updating...' : 'Change & Send OTP'}
                      </button>
                    </div>
                  </form>
                  {pendingChangedEmail && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        setEmailChangeError(null);
                        setEmailChangeBusy(true);
                        try {
                          await onVerifyEmailChangeOtp(pendingChangedEmail, emailChangeOtp);
                          setPendingChangedEmail(null);
                          setEmailChangeOtp('');
                        } catch (err: unknown) {
                          setEmailChangeError(
                            err instanceof Error ? err.message : 'Unable to verify OTP.'
                          );
                        } finally {
                          setEmailChangeBusy(false);
                        }
                      }}
                      className="rounded-xl bg-tertiary-fixed/50 p-3 space-y-2"
                    >
                      <p className="font-body-sm text-on-tertiary-fixed font-medium">
                        Enter the 6-digit OTP sent to <strong>{pendingChangedEmail}</strong>:
                      </p>
                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          inputMode="numeric"
                          required
                          value={emailChangeOtp}
                          onChange={(e) => setEmailChangeOtp(e.target.value)}
                          placeholder="6-digit OTP"
                          className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-lowest text-on-surface font-mono font-body-sm"
                        />
                        <button
                          type="submit"
                          disabled={emailChangeBusy}
                          className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
                        >
                          Verify New Email
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
                >
                  Switch Account / Sign In
                </button>
              </div>
            </div>
          )}

          {/* Safety Strip */}
          <div className="bg-surface-container-lowest rounded-2xl p-4 sm:p-space-lg shadow-sm flex flex-col md:flex-row items-start md:items-center justify-between gap-space-md">
            <div className="flex items-start sm:items-center gap-3 sm:gap-space-md min-w-0">
              <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-secondary/10 text-secondary flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-[24px] sm:text-[26px]">gavel</span>
              </div>
              <div className="min-w-0">
                <h4 className="font-title-md text-on-surface font-bold">
                  Tezpur University Handover Protocols
                </h4>
                <p className="font-body-sm text-on-surface-variant">
                  Always perform handovers during daytime at designated campus points (Security Gate
                  1, Central Library Desk, or DSW Wing).
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenInfoModal('Campus Safety & Handovers')}
              className="w-full md:w-auto min-h-[44px] px-space-md py-2 rounded-xl bg-surface-container text-on-surface font-label-md hover:bg-surface-container-high transition-colors shrink-0 cursor-pointer"
            >
              Read Guidelines
            </button>
          </div>
        </main>
      </div>
    </div>
  );
};
