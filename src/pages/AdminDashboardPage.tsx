import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import type { AdminRoleSummary, RegisteredStudentsStats } from '../services/auth';
import {
  deleteAdminStudentFromFirestore,
  fetchAdminAuditLogsFromFirestore,
  fetchAdminRolesFromFirestore,
  fetchAdminStudentsFromFirestore,
  grantAdminRoleInFirestore,
  revokeAdminRoleInFirestore,
} from '../services/firestoreCampus';
import {
  AdminAuditLogEntry,
  CampusItem,
  PageRoute,
  PotentialMatchPair,
  UserAccount,
} from '../types';
import {
  FOUNDER_ADMIN_EMAIL,
  FOUNDER_ADMIN_NAME,
  TEZU_EMAIL_ERROR_MESSAGE,
  validateTezuEmail,
} from '../utils/emailValidation';

interface AdminDashboardPageProps {
  currentUser: UserAccount;
  sessionToken: string | null;
  items: CampusItem[];
  matches: PotentialMatchPair[];
  onNavigate: (
    route: PageRoute,
    opts?: { matchId?: string; itemId?: string }
  ) => void;
  onMarkItemResolved: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onOpenAuth: () => void;
  onShowToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  currentUser,
  sessionToken,
  items,
  matches,
  onNavigate,
  onMarkItemResolved,
  onDeleteItem,
  onOpenAuth,
  onShowToast,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found'>('all');

  // Admin-only registered students state
  const [students, setStudents] = useState<UserAccount[]>([]);
  const [studentStats, setStudentStats] = useState<RegisteredStudentsStats>({
    totalRegisteredStudents: 0,
    verifiedStudents: 0,
    pendingVerificationStudents: 0,
    recentRegistrations24h: 0,
  });
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState<string | null>(null);
  const [studentSearch, setStudentSearch] = useState('');
  const [studentStatusFilter, setStudentStatusFilter] = useState<'all' | 'verified' | 'pending'>(
    'all'
  );
  const [deletingStudentId, setDeletingStudentId] = useState<string | null>(null);
  const [mobileSectionMenuOpen, setMobileSectionMenuOpen] = useState(false);

  // Founder Super Admin delegation & audit logs
  const [adminRoles, setAdminRoles] = useState<AdminRoleSummary[]>([]);
  const [grantAdminEmail, setGrantAdminEmail] = useState('');
  const [grantAdminBusy, setGrantAdminBusy] = useState(false);
  const [revokingAdminId, setRevokingAdminId] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogEntry[]>([]);

  const isAdmin =
    (currentUser.role === 'admin' || currentUser.role === 'super_admin') &&
    Boolean(sessionToken);
  const isSuperAdmin =
    currentUser.role === 'super_admin' && Boolean(currentUser.isFounder) && Boolean(sessionToken);

  const loadRegisteredStudents = useCallback(async () => {
    if (!sessionToken || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
      return;
    }
    setStudentsLoading(true);
    setStudentsError(null);
    try {
      const data = await fetchAdminStudentsFromFirestore();
      setStudents(data.students);
      setStudentStats(data.stats);
    } catch (err: unknown) {
      setStudentsError(
        err instanceof Error ? err.message : 'Unable to load registered student numbers.'
      );
    } finally {
      setStudentsLoading(false);
    }
  }, [sessionToken, currentUser.role]);

  const loadGovernanceData = useCallback(async () => {
    if (!sessionToken || (currentUser.role !== 'admin' && currentUser.role !== 'super_admin')) {
      return;
    }
    try {
      const logs = await fetchAdminAuditLogsFromFirestore();
      setAuditLogs(logs);
    } catch {
      setAuditLogs([]);
    }

    if (currentUser.role === 'super_admin' && currentUser.isFounder) {
      try {
        const roles = await fetchAdminRolesFromFirestore();
        setAdminRoles(roles);
      } catch {
        setAdminRoles([]);
      }
    }
  }, [sessionToken, currentUser.role, currentUser.isFounder]);

  useEffect(() => {
    if (isAdmin) {
      void loadRegisteredStudents();
      void loadGovernanceData();
    } else {
      setStudents([]);
      setAdminRoles([]);
      setAuditLogs([]);
      setStudentStats({
        totalRegisteredStudents: 0,
        verifiedStudents: 0,
        pendingVerificationStudents: 0,
        recentRegistrations24h: 0,
      });
    }
  }, [isAdmin, loadRegisteredStudents, loadGovernanceData]);

  const handleRemoveStudent = async (student: UserAccount) => {
    if (!sessionToken || !isAdmin) return;
    setDeletingStudentId(student.id);
    try {
      const res = await deleteAdminStudentFromFirestore(student.id, currentUser);
      setStudents(res.students);
      setStudentStats(res.stats);
      void loadGovernanceData();
      onShowToast(`Removed student registration (${student.email}).`, 'info');
    } catch (err: unknown) {
      onShowToast(
        err instanceof Error ? err.message : 'Unable to remove student registration.',
        'error'
      );
    } finally {
      setDeletingStudentId(null);
    }
  };

  const handleGrantAdmin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sessionToken || !isSuperAdmin) return;
    const validation = validateTezuEmail(grantAdminEmail);
    if (!validation.valid) {
      onShowToast(TEZU_EMAIL_ERROR_MESSAGE, 'error');
      return;
    }
    setGrantAdminBusy(true);
    try {
      const msg = await grantAdminRoleInFirestore(validation.normalizedEmail, currentUser);
      setGrantAdminEmail('');
      onShowToast(msg, 'success');
      await loadGovernanceData();
    } catch (err: unknown) {
      onShowToast(
        err instanceof Error ? err.message : 'Unable to grant administrator role.',
        'error'
      );
    } finally {
      setGrantAdminBusy(false);
    }
  };

  const handleRevokeAdmin = async (roleEntry: AdminRoleSummary) => {
    if (!sessionToken || !isSuperAdmin) return;
    setRevokingAdminId(roleEntry.user_id);
    try {
      await revokeAdminRoleInFirestore(roleEntry.user_id, currentUser);
      onShowToast(`Revoked administrator access for ${roleEntry.email}.`, 'info');
      await loadGovernanceData();
    } catch (err: unknown) {
      onShowToast(
        err instanceof Error ? err.message : 'Unable to revoke administrator role.',
        'error'
      );
    } finally {
      setRevokingAdminId(null);
    }
  };

  const stats = useMemo(() => {
    return {
      totalLost: items.filter((i) => i.type === 'lost').length,
      totalFound: items.filter((i) => i.type === 'found').length,
      potentialMatches: matches.filter((m) => m.status !== 'rejected').length,
      returnedItems: items.filter((i) => i.status === 'Returned').length,
    };
  }, [items, matches]);

  const filteredItems = useMemo(() => {
    return items.filter((i) => {
      if (typeFilter !== 'all' && i.type !== typeFilter) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          i.title.toLowerCase().includes(q) ||
          i.refCode.toLowerCase().includes(q) ||
          i.location.toLowerCase().includes(q) ||
          i.reporterName.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, typeFilter, search]);

  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      if (studentStatusFilter === 'verified' && !s.emailVerified) return false;
      if (studentStatusFilter === 'pending' && s.emailVerified) return false;
      if (studentSearch.trim()) {
        const q = studentSearch.toLowerCase();
        return (
          s.name.toLowerCase().includes(q) ||
          s.rollNo.toLowerCase().includes(q) ||
          s.email.toLowerCase().includes(q) ||
          s.department.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [students, studentStatusFilter, studentSearch]);

  if (!isAdmin) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-error-container/50 text-error mx-auto flex items-center justify-center">
          <span className="material-symbols-outlined text-[32px]">admin_panel_settings</span>
        </div>
        <h2 className="font-headline-md text-primary font-bold">Admin Console Restricted</h2>
        <p className="font-body-md text-on-surface-variant">
          Only Founder &amp; Super Administrator <strong>{FOUNDER_ADMIN_NAME}</strong> (
          <strong>{FOUNDER_ADMIN_EMAIL}</strong>) and authorized CampusFind administrators can
          access student registration numbers, moderation, and campus-wide resolution tools.
        </p>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
          >
            Sign In as Administrator
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-surface-container text-primary font-label-md font-semibold cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  const scrollToAdminSection = (id: string) => {
    setMobileSectionMenuOpen(false);
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="w-full py-6 sm:py-10 lg:py-14 bg-surface min-h-[75vh]">
      <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin space-y-6 sm:space-y-8">
        {/* Compact Collapsible Mobile Admin Quick-Jump Menu */}
        <div className="lg:hidden bg-surface-container-lowest rounded-2xl p-3 shadow-sm border border-primary/10">
          <button
            type="button"
            onClick={() => setMobileSectionMenuOpen((prev) => !prev)}
            aria-expanded={mobileSectionMenuOpen}
            className="w-full min-h-[44px] flex items-center justify-between gap-2 px-2 text-left cursor-pointer"
          >
            <span className="flex items-center gap-2 font-label-md text-primary font-bold">
              <span className="material-symbols-outlined text-[20px]">admin_panel_settings</span>
              <span>Admin Console Navigation</span>
            </span>
            <span className="material-symbols-outlined text-[20px] text-primary">
              {mobileSectionMenuOpen ? 'expand_less' : 'expand_more'}
            </span>
          </button>
          {mobileSectionMenuOpen && (
            <div className="mt-2 pt-2 border-t border-surface-container grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => scrollToAdminSection('admin-kpis')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-left cursor-pointer"
              >
                Overview Statistics
              </button>
              <button
                type="button"
                onClick={() => scrollToAdminSection('admin-students')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-left cursor-pointer"
              >
                Registered Students ({studentStats.totalRegisteredStudents})
              </button>
              <button
                type="button"
                onClick={() => scrollToAdminSection('admin-reports')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-left cursor-pointer"
              >
                Manage Reports ({filteredItems.length})
              </button>
              {isSuperAdmin && (
                <button
                  type="button"
                  onClick={() => scrollToAdminSection('admin-delegation')}
                  className="min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-left cursor-pointer"
                >
                  Admin Roles ({adminRoles.length})
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMobileSectionMenuOpen(false);
                  onNavigate('dashboard');
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-secondary-container/60 text-on-secondary-container font-label-md font-semibold text-left cursor-pointer"
              >
                Open Student Workspace
              </button>
            </div>
          )}
        </div>

        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex max-w-full items-center gap-1.5 px-3 py-1 rounded-full bg-primary-fixed text-on-primary-fixed font-label-sm font-bold">
              <span className="material-symbols-outlined text-[15px] shrink-0">
                admin_panel_settings
              </span>
              <span className="truncate">
                {isSuperAdmin
                  ? `CampusFind Founder & Super Administrator • ${FOUNDER_ADMIN_NAME}`
                  : 'CampusFind Delegated Administration Console'}
              </span>
            </div>
            <h1 className="font-display-lg text-primary font-bold tracking-tight">
              CampusFind Admin Dashboard
            </h1>
            <p className="font-body-md text-on-surface-variant">
              Monitor registered student counts, verify community access, resolve completed
              handovers, and moderate campus reports.
            </p>
          </div>
          <span className="font-label-md text-on-surface-variant break-words">
            Signed in as <strong>{currentUser.name}</strong> ({currentUser.email})
          </span>
        </div>

        {/* Item KPI Cards */}
        <div
          id="admin-kpis"
          className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 tabular-nums scroll-mt-24"
        >
          <div className="bg-surface-container-lowest rounded-2xl p-3.5 sm:p-5 shadow-sm min-w-0">
            <span className="font-label-sm sm:font-label-md text-on-surface-variant block">
              Total Lost Items
            </span>
            <strong className="text-2xl sm:font-display-lg text-on-surface font-bold block mt-1.5 sm:mt-2">
              {stats.totalLost}
            </strong>
          </div>
          <div className="bg-surface-container-lowest rounded-2xl p-3.5 sm:p-5 shadow-sm min-w-0">
            <span className="font-label-sm sm:font-label-md text-on-surface-variant block">
              Total Found Items
            </span>
            <strong className="text-2xl sm:font-display-lg text-secondary font-bold block mt-1.5 sm:mt-2">
              {stats.totalFound}
            </strong>
          </div>
          <div className="bg-surface-container-lowest rounded-2xl p-3.5 sm:p-5 shadow-sm min-w-0">
            <span className="font-label-sm sm:font-label-md text-on-surface-variant block">
              Potential Matches
            </span>
            <strong className="text-2xl sm:font-display-lg text-tertiary font-bold block mt-1.5 sm:mt-2">
              {stats.potentialMatches}
            </strong>
          </div>
          <div className="bg-surface-container-lowest rounded-2xl p-3.5 sm:p-5 shadow-sm min-w-0">
            <span className="font-label-sm sm:font-label-md text-on-surface-variant block">
              Returned Items
            </span>
            <strong className="text-2xl sm:font-display-lg text-primary font-bold block mt-1.5 sm:mt-2">
              {stats.returnedItems}
            </strong>
          </div>
        </div>

        {/* Admin-Only Registered Students Section */}
        <section
          id="admin-students"
          aria-label="Registered Students Overview"
          className="bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-5 sm:space-y-6 border border-primary/10 scroll-mt-24"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-secondary-container/60 text-on-secondary-container font-label-sm font-bold">
                <span className="material-symbols-outlined text-[14px]">lock</span>
                <span>Admin-Only Student Registry</span>
              </div>
              <h2 className="font-headline-sm text-on-surface font-bold">
                Registered Tezpur University Students
              </h2>
              <p className="font-body-sm text-on-surface-variant">
                Live count of verified student registrations stored securely in Cloud Firestore.
                Unverified and non-university accounts are excluded.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadRegisteredStudents()}
              disabled={studentsLoading}
              className="w-full sm:w-auto min-h-[44px] justify-center px-4 py-2 rounded-xl bg-surface-container-low text-primary font-label-md font-semibold hover:bg-surface-container transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-60 shrink-0"
            >
              <span
                className={`material-symbols-outlined text-[18px] ${
                  studentsLoading ? 'animate-spin' : ''
                }`}
              >
                refresh
              </span>
              <span>{studentsLoading ? 'Refreshing...' : 'Refresh Numbers'}</span>
            </button>
          </div>

          {studentsError && (
            <div
              role="alert"
              className="rounded-xl bg-error-container text-on-error-container px-4 py-3 font-body-sm font-medium"
            >
              {studentsError}
            </div>
          )}

          {/* Student Registration Numbers */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 tabular-nums">
            <div className="rounded-2xl bg-primary-fixed/40 p-3.5 sm:p-4 min-w-0">
              <span className="font-label-sm text-on-surface-variant uppercase block leading-snug">
                Total Registered Students
              </span>
              <strong className="text-2xl sm:font-display-lg text-primary font-bold block mt-1">
                {studentStats.totalRegisteredStudents}
              </strong>
            </div>
            <div className="rounded-2xl bg-secondary-container/40 p-3.5 sm:p-4 min-w-0">
              <span className="font-label-sm text-on-surface-variant uppercase block leading-snug">
                Verified @tezu.ac.in
              </span>
              <strong className="text-2xl sm:font-display-lg text-secondary font-bold block mt-1">
                {studentStats.verifiedStudents}
              </strong>
            </div>
            <div className="rounded-2xl bg-tertiary-fixed/40 p-3.5 sm:p-4 min-w-0">
              <span className="font-label-sm text-on-surface-variant uppercase block leading-snug">
                Pending Verification
              </span>
              <strong className="text-2xl sm:font-display-lg text-tertiary font-bold block mt-1">
                {studentStats.pendingVerificationStudents}
              </strong>
            </div>
            <div className="rounded-2xl bg-surface-container-low p-3.5 sm:p-4 min-w-0">
              <span className="font-label-sm text-on-surface-variant uppercase block leading-snug">
                Registered Last 24h
              </span>
              <strong className="text-2xl sm:font-display-lg text-on-surface font-bold block mt-1">
                {studentStats.recentRegistrations24h}
              </strong>
            </div>
          </div>

          {/* Filter & Search Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(['all', 'verified', 'pending'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setStudentStatusFilter(statusKey)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-xl font-label-md capitalize cursor-pointer ${
                    studentStatusFilter === statusKey
                      ? 'bg-primary text-on-primary'
                      : 'bg-surface-container-low text-on-surface-variant'
                  }`}
                >
                  {statusKey === 'all'
                    ? `All (${studentStats.totalRegisteredStudents})`
                    : statusKey === 'verified'
                    ? `Verified (${studentStats.verifiedStudents})`
                    : `Pending (${studentStats.pendingVerificationStudents})`}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={studentSearch}
              onChange={(e) => setStudentSearch(e.target.value)}
              placeholder="Search name, roll no, @tezu.ac.in..."
              className="w-full sm:w-64 min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
            />
          </div>

          {filteredStudents.length === 0 ? (
            <div className="rounded-2xl bg-surface-container-low/60 p-6 sm:p-8 text-center space-y-1">
              <p className="font-title-md text-on-surface font-semibold">
                {students.length === 0
                  ? 'No students have registered yet.'
                  : 'No student registrations match your current filter.'}
              </p>
              <p className="font-body-sm text-on-surface-variant">
                Verified Tezpur University students registering via @tezu.ac.in will appear here.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Student Cards */}
              <div className="md:hidden space-y-3">
                {filteredStudents.map((student) => (
                  <div
                    key={student.id}
                    className="rounded-2xl bg-surface-container-low/70 p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 className="font-title-md text-on-surface font-bold break-words">
                          {student.name}
                        </h3>
                        <p className="font-mono text-xs text-primary">{student.rollNo}</p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-label-sm font-semibold shrink-0 ${
                          student.emailVerified
                            ? 'bg-secondary-container text-on-secondary-container'
                            : 'bg-tertiary-fixed text-on-tertiary-fixed'
                        }`}
                      >
                        {student.emailVerified ? 'Verified' : 'Pending'}
                      </span>
                    </div>

                    <div className="space-y-1 text-xs text-on-surface-variant">
                      <div className="break-all font-mono text-on-surface">{student.email}</div>
                      <div>
                        {student.department} • {student.hostel}
                      </div>
                      <div className="text-outline">
                        Registered:{' '}
                        {student.registeredAt
                          ? new Date(student.registeredAt).toLocaleString('en-IN', {
                              dateStyle: 'medium',
                              timeStyle: 'short',
                            })
                          : 'Recorded'}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={deletingStudentId === student.id}
                      onClick={() => void handleRemoveStudent(student)}
                      className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-error-container/50 text-error font-label-md font-semibold hover:bg-error-container cursor-pointer disabled:opacity-60"
                    >
                      {deletingStudentId === student.id ? 'Removing...' : 'Remove Student'}
                    </button>
                  </div>
                ))}
              </div>

              {/* Desktop & Tablet Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-surface-container font-label-sm text-on-surface-variant uppercase">
                      <th className="py-3 pr-4">Student</th>
                      <th className="py-3 px-3">Roll No.</th>
                      <th className="py-3 px-3">Department &amp; Hostel</th>
                      <th className="py-3 px-3">Institutional Email</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 px-3">Registered</th>
                      <th className="py-3 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container font-body-sm">
                    {filteredStudents.map((student) => (
                      <tr key={student.id} className="hover:bg-surface-container-low/40">
                        <td className="py-3 pr-4 font-semibold text-on-surface">{student.name}</td>
                        <td className="py-3 px-3 font-mono text-xs text-primary">
                          {student.rollNo}
                        </td>
                        <td className="py-3 px-3">
                          <div className="text-on-surface">{student.department}</div>
                          <div className="text-xs text-outline">{student.hostel}</div>
                        </td>
                        <td className="py-3 px-3 font-mono text-xs">{student.email}</td>
                        <td className="py-3 px-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-label-sm font-semibold ${
                              student.emailVerified
                                ? 'bg-secondary-container text-on-secondary-container'
                                : 'bg-tertiary-fixed text-on-tertiary-fixed'
                            }`}
                          >
                            {student.emailVerified ? 'Verified' : 'Pending'}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-xs text-on-surface-variant">
                          {student.registeredAt
                            ? new Date(student.registeredAt).toLocaleString('en-IN', {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })
                            : 'Recorded'}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <button
                            type="button"
                            disabled={deletingStudentId === student.id}
                            onClick={() => void handleRemoveStudent(student)}
                            className="px-3 py-1.5 rounded-lg bg-error-container/50 text-error font-label-sm font-semibold hover:bg-error-container cursor-pointer disabled:opacity-60"
                          >
                            {deletingStudentId === student.id ? 'Removing...' : 'Remove'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        {/* Manage Reports Table / Mobile Cards */}
        <div
          id="admin-reports"
          className="bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-5 scroll-mt-24"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-headline-sm text-on-surface font-bold">
              Manage Campus Reports ({filteredItems.length})
            </h2>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 w-full sm:w-auto">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ref code, item, reporter..."
                className="w-full sm:w-64 min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
              />
              <div className="grid grid-cols-3 sm:flex items-center gap-1.5">
                {(['all', 'lost', 'found'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setTypeFilter(t)}
                    className={`min-h-[40px] px-3.5 py-2 rounded-xl font-label-md capitalize cursor-pointer ${
                      typeFilter === t
                        ? 'bg-primary text-on-primary'
                        : 'bg-surface-container-low text-on-surface-variant'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredItems.length === 0 ? (
            <div className="rounded-2xl bg-surface-container-low/60 p-6 sm:p-8 text-center font-body-sm text-on-surface-variant">
              No campus reports match your current filter.
            </div>
          ) : (
            <>
              {/* Mobile Report Cards */}
              <div className="md:hidden space-y-3">
                {filteredItems.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl bg-surface-container-low/70 p-4 space-y-3"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-surface-container shrink-0">
                        <ResilientImage
                          src={item.imageUrl}
                          alt={item.title}
                          className="w-full h-full object-cover object-center"
                        />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs text-outline">{item.refCode}</span>
                          <span className="px-2.5 py-0.5 rounded-full bg-surface-container text-primary font-label-sm font-semibold">
                            {item.status}
                          </span>
                        </div>
                        <h3 className="font-title-md text-on-surface font-bold break-words">
                          {item.title}
                        </h3>
                        <p className="text-xs text-on-surface-variant capitalize">
                          {item.type} • {item.category} • {item.location}
                        </p>
                      </div>
                    </div>

                    <div className="text-xs text-on-surface-variant">
                      Reporter: <strong className="text-on-surface">{item.reporterName}</strong> (
                      {item.reporterMeta})
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onNavigate('item-details', { itemId: item.id })}
                        className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-surface-container-lowest text-primary font-label-md font-semibold hover:bg-surface-container cursor-pointer"
                      >
                        View
                      </button>
                      {item.status !== 'Returned' && (
                        <button
                          type="button"
                          onClick={() => onMarkItemResolved(item.id)}
                          className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-secondary-container text-on-secondary-container font-label-md font-semibold hover:opacity-90 cursor-pointer"
                        >
                          Resolve
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteItem(item.id)}
                        className="flex-1 min-h-[44px] px-3 py-2 rounded-xl bg-error-container/50 text-error font-label-md font-semibold hover:bg-error-container cursor-pointer"
                      >
                        Remove
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop & Tablet Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-surface-container font-label-sm text-on-surface-variant uppercase">
                      <th className="py-3 pr-4">Item</th>
                      <th className="py-3 px-3">Type</th>
                      <th className="py-3 px-3">Category</th>
                      <th className="py-3 px-3">Location</th>
                      <th className="py-3 px-3">Reporter</th>
                      <th className="py-3 px-3">Status</th>
                      <th className="py-3 pl-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-surface-container font-body-sm">
                    {filteredItems.map((item) => (
                      <tr key={item.id} className="hover:bg-surface-container-low/40">
                        <td className="py-3 pr-4">
                          <div className="flex items-center gap-3">
                            <div className="w-11 h-11 rounded-lg overflow-hidden bg-surface-container shrink-0">
                              <ResilientImage
                                src={item.imageUrl}
                                alt={item.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold text-on-surface truncate max-w-[220px]">
                                {item.title}
                              </div>
                              <div className="font-mono text-xs text-outline">{item.refCode}</div>
                            </div>
                          </div>
                        </td>
                        <td className="py-3 px-3 capitalize font-medium">{item.type}</td>
                        <td className="py-3 px-3">{item.category}</td>
                        <td className="py-3 px-3">{item.location}</td>
                        <td className="py-3 px-3">
                          <div>{item.reporterName}</div>
                          <div className="text-xs text-outline">{item.reporterMeta}</div>
                        </td>
                        <td className="py-3 px-3">
                          <span className="px-2.5 py-0.5 rounded-full bg-surface-container text-primary font-label-sm font-semibold">
                            {item.status}
                          </span>
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => onNavigate('item-details', { itemId: item.id })}
                              className="px-3 py-1.5 rounded-lg bg-surface-container-low text-primary font-label-sm font-semibold hover:bg-surface-container cursor-pointer"
                            >
                              View
                            </button>
                            {item.status !== 'Returned' && (
                              <button
                                type="button"
                                onClick={() => onMarkItemResolved(item.id)}
                                className="px-3 py-1.5 rounded-lg bg-secondary-container text-on-secondary-container font-label-sm font-semibold hover:opacity-90 cursor-pointer"
                              >
                                Resolve
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeleteItem(item.id)}
                              className="px-3 py-1.5 rounded-lg bg-error-container/50 text-error font-label-sm font-semibold hover:bg-error-container cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Super Admin Only: Administrator Delegation */}
        {isSuperAdmin && (
          <section
            id="admin-delegation"
            className="bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-5 border border-primary/10 scroll-mt-24"
          >
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed font-label-sm font-bold">
                <span className="material-symbols-outlined text-[14px]">verified_user</span>
                <span>Super Administrator Authority ({FOUNDER_ADMIN_NAME})</span>
              </div>
              <h2 className="font-headline-sm text-on-surface font-bold">
                CampusFind Administrator Roles ({adminRoles.length})
              </h2>
              <p className="font-body-sm text-on-surface-variant">
                Only the Founder &amp; Super Administrator may authorize or revoke delegated
                administrators from verified <strong>@tezu.ac.in</strong> accounts.
              </p>
            </div>

            <form
              onSubmit={handleGrantAdmin}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-xl"
            >
              <input
                type="email"
                value={grantAdminEmail}
                onChange={(e) => setGrantAdminEmail(e.target.value)}
                placeholder="Verified @tezu.ac.in email to authorize..."
                className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
              />
              <button
                type="submit"
                disabled={grantAdminBusy}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer disabled:opacity-60"
              >
                {grantAdminBusy ? 'Authorizing...' : 'Grant Admin Role'}
              </button>
            </form>

            <div className="space-y-2.5">
              {adminRoles.map((entry) => (
                <div
                  key={entry.user_id}
                  className="rounded-2xl bg-surface-container-low/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-semibold text-on-surface break-all">
                        {entry.email}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm font-bold uppercase">
                        {entry.is_founder ? 'Founder Super Admin' : entry.role}
                      </span>
                    </div>
                    <div className="text-xs text-outline mt-1">
                      Permissions: {(entry.permissions || []).join(', ')}
                    </div>
                  </div>
                  {!entry.is_founder && (
                    <button
                      type="button"
                      disabled={revokingAdminId === entry.user_id}
                      onClick={() => void handleRevokeAdmin(entry)}
                      className="w-full sm:w-auto min-h-[40px] px-3.5 py-1.5 rounded-xl bg-error-container/50 text-error font-label-sm font-semibold hover:bg-error-container cursor-pointer disabled:opacity-60 shrink-0"
                    >
                      {revokingAdminId === entry.user_id ? 'Revoking...' : 'Revoke Access'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Administrator Audit Log */}
        <section
          id="admin-audit-logs"
          className="bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-4 sm:p-6 shadow-sm space-y-4 scroll-mt-24"
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-headline-sm text-on-surface font-bold">
                Administrator Audit Logs ({auditLogs.length})
              </h2>
              <p className="font-body-sm text-on-surface-variant">
                Server-recorded moderation, resolution, and access-control activity.
              </p>
            </div>
          </div>

          {auditLogs.length === 0 ? (
            <div className="rounded-2xl bg-surface-container-low/60 p-6 text-center font-body-sm text-on-surface-variant">
              No administrator actions recorded yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {auditLogs.map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl bg-surface-container-low/70 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="font-mono font-bold text-primary">{log.action}</div>
                    <div className="text-on-surface-variant break-all">
                      Actor: {log.actorEmail} • Target: {log.targetType} ({log.targetId})
                    </div>
                  </div>
                  <div className="text-outline shrink-0">
                    {new Date(log.createdAt).toLocaleString('en-IN', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
