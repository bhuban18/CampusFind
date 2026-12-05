import React, { useEffect, useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import {
  CampusItem,
  ContactRequest,
  MatchConfidenceBand,
  MatchDiagnostic,
  MatchVisualComparison,
  PageRoute,
  PotentialMatchPair,
  UserAccount,
  VisualAnalysisProfile,
} from '../types';
import { safeFetchJson } from '../utils/safeFetchJson';

function getConfidenceBandMeta(score: number, band?: MatchConfidenceBand) {
  const resolved: MatchConfidenceBand =
    band || (score >= 85 ? 'strong' : score >= 65 ? 'possible' : 'low_priority');
  if (resolved === 'strong') {
    return {
      band: resolved,
      label: 'Strong potential match',
      badgeClass: 'bg-secondary-container text-on-secondary-container',
    };
  }
  if (resolved === 'possible') {
    return {
      band: resolved,
      label: 'Possible match',
      badgeClass: 'bg-tertiary-fixed text-on-tertiary-fixed',
    };
  }
  return {
    band: resolved,
    label: 'Low-priority candidate',
    badgeClass: 'bg-surface-container-high text-on-surface-variant',
  };
}

function renderVisualProfileBox(profile?: VisualAnalysisProfile) {
  if (!profile) return null;
  return (
    <div className="bg-surface-container-lowest p-space-sm rounded-xl space-y-1.5">
      <span className="font-label-sm text-secondary font-semibold block uppercase tracking-wider">
        AI Extracted Visual Traits
      </span>
      <div className="grid grid-cols-1 gap-1 font-body-sm text-on-surface-variant">
        <div>
          <strong className="text-on-surface">Item / Brand / Model:</strong>{' '}
          {[profile.objectName, profile.brand !== 'Unknown' ? profile.brand : '', profile.model !== 'Unknown' ? profile.model : '']
            .filter(Boolean)
            .join(' • ')}
        </div>
        <div>
          <strong className="text-on-surface">Appearance:</strong> {profile.colorAndAppearance}
        </div>
        <div>
          <strong className="text-on-surface">Buttons / Labels:</strong>{' '}
          {profile.buttonsLabelsFeatures}
        </div>
        <div>
          <strong className="text-on-surface">Distinguishing Marks:</strong>{' '}
          {profile.distinguishingMarks}
        </div>
      </div>
    </div>
  );
}

interface MatchReviewPageProps {
  matches: PotentialMatchPair[];
  items: CampusItem[];
  users: UserAccount[];
  contactRequests: ContactRequest[];
  activeMatchId: string;
  currentUser: UserAccount;
  sessionToken: string | null;
  onSelectMatchId: (id: string) => void;
  onNavigate: (
    route: PageRoute,
    opts?: { matchId?: string; itemId?: string }
  ) => void;
  onAcceptMatch: (matchId: string) => void;
  onRejectMatch: (matchId: string) => void;
  onSendContactRequest: (
    matchId: string,
    meetingLocation: string,
    messageText: string
  ) => void;
  onMarkMatchReturned: (matchId: string) => void;
  onUpdateMatch: (updated: PotentialMatchPair) => void;
  onOpenAuth: () => void;
  onZoomImage: (url: string, caption: string) => void;
  onShowToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

const MEETING_LOCATIONS = [
  'Central Library Ground Desk',
  'Main Security Gate 1',
  'DSW Administrative Wing',
  'Students Activity Centre (SAC)',
  'Department Office Counter',
];

export const MatchReviewPage: React.FC<MatchReviewPageProps> = ({
  matches,
  items,
  users,
  contactRequests,
  activeMatchId,
  currentUser,
  sessionToken,
  onSelectMatchId,
  onNavigate,
  onAcceptMatch,
  onRejectMatch,
  onSendContactRequest,
  onMarkMatchReturned,
  onUpdateMatch,
  onOpenAuth,
  onZoomImage,
  onShowToast,
}) => {
  const visibleMatches = matches.filter((m) => m.status !== 'rejected');
  const rejectedCount = matches.filter((m) => m.status === 'rejected').length;

  const activeMatch =
    visibleMatches.find((m) => m.id === activeMatchId) || visibleMatches[0] || null;

  const lostItem = activeMatch ? items.find((i) => i.id === activeMatch.lostItemId) : null;
  const foundItem = activeMatch ? items.find((i) => i.id === activeMatch.foundItemId) : null;

  const finderUser = activeMatch
    ? users.find((u) => u.id === activeMatch.finderUserId)
    : undefined;

  const existingRequest = activeMatch
    ? contactRequests.find((r) => r.matchId === activeMatch.id)
    : undefined;

  const [verifiedCheck, setVerifiedCheck] = useState(false);
  const [meetingLocation, setMeetingLocation] = useState(MEETING_LOCATIONS[0]);
  const [messageText, setMessageText] = useState('');
  const [isEvaluating, setIsEvaluating] = useState(false);

  useEffect(() => {
    setVerifiedCheck(false);
    if (lostItem && foundItem) {
      setMessageText(
        `Hi ${lostItem.reporterName}, I compared the photos and details for "${foundItem.title}" and believe it may match your lost "${lostItem.title}". Let's meet at ${MEETING_LOCATIONS[0]} to verify ownership details.`
      );
    }
  }, [activeMatch?.id, lostItem?.id, foundItem?.id, lostItem?.reporterName, foundItem?.title, lostItem?.title]);

  const handleRunGeminiRecheck = async () => {
    if (!activeMatch || !lostItem || !foundItem) return;
    if (!sessionToken) {
      onShowToast('Please sign in with your @tezu.ac.in account to run Gemini re-evaluation.', 'info');
      onOpenAuth();
      return;
    }
    setIsEvaluating(true);
    try {
      const data = await safeFetchJson<{
        overallScore: number;
        confidenceBand?: MatchConfidenceBand;
        confidenceBandLabel?: string;
        badgeText?: string;
        explanation?: string;
        diagnostics?: MatchDiagnostic[];
        visualComparison?: MatchVisualComparison;
        shapeScore: number;
        shapeReasoning: string;
        spatiotemporalScore: number;
        spatiotemporalReasoning: string;
        textureScore: number;
        textureReasoning: string;
      }>('/api/evaluate-match', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionToken}`,
        },
        body: JSON.stringify({
          lostItemId: lostItem.id,
          foundItemId: foundItem.id,
        }),
      });
      onUpdateMatch({
        ...activeMatch,
        overallScore: data.overallScore,
        confidenceBand: data.confidenceBand || activeMatch.confidenceBand,
        scoreSummary: data.confidenceBandLabel || data.badgeText || activeMatch.scoreSummary,
        explanation: data.explanation || activeMatch.explanation,
        aiMode: 'gemini-ai',
        modelVersion: 'Gemini 4 Hydrogen VisionNet',
        visualComparison: data.visualComparison || activeMatch.visualComparison,
        diagnostics:
          Array.isArray(data.diagnostics) && data.diagnostics.length > 0
            ? data.diagnostics
            : [
                {
                  ...activeMatch.diagnostics[0],
                  score: data.shapeScore,
                  scoreLabel: `${data.shapeScore}% Alignment`,
                  reasoning: data.shapeReasoning,
                },
                {
                  ...activeMatch.diagnostics[2],
                  score: data.textureScore,
                  scoreLabel: `${data.textureScore}% Marks Match`,
                  reasoning: data.textureReasoning,
                },
                {
                  ...activeMatch.diagnostics[1],
                  score: data.spatiotemporalScore,
                  scoreLabel: `${data.spatiotemporalScore}% Context`,
                  reasoning: data.spatiotemporalReasoning,
                },
              ],
      });
      onShowToast('Gemini AI visual match assessment updated.', 'success');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to run Gemini re-evaluation.';
      onShowToast(msg, 'error');
    } finally {
      setIsEvaluating(false);
    }
  };

  if (!activeMatch || !lostItem || !foundItem) {
    return (
      <div className="max-w-4xl mx-auto px-margin-mobile sm:px-margin py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-surface-container mx-auto flex items-center justify-center text-primary">
          <span className="material-symbols-outlined text-[32px]">auto_awesome</span>
        </div>
        <h2 className="font-headline-md text-primary font-bold">
          No Active Potential Matches Pending Review
        </h2>
        <p className="font-body-md text-on-surface-variant max-w-lg mx-auto">
          {rejectedCount > 0
            ? `${rejectedCount} dismissed match suggestion(s) have been hidden from active review. Submit a new Lost or Found report to trigger fresh AI matching.`
            : 'Submit a new Lost or Found item report to compare against existing Tezpur University listings.'}
        </p>
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={() => onNavigate('report-lost')}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
          >
            Report Lost Item
          </button>
          <button
            type="button"
            onClick={() => onNavigate('report-found')}
            className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-surface-container text-primary font-label-md font-semibold cursor-pointer"
          >
            Report Found Item
          </button>
        </div>
      </div>
    );
  }

  const isFinder = currentUser.id === activeMatch.finderUserId;
  const isAdmin = currentUser.role === 'admin' || currentUser.role === 'super_admin';
  const canActAsFinder = isFinder || isAdmin;
  const bandMeta = getConfidenceBandMeta(activeMatch.overallScore, activeMatch.confidenceBand);

  return (
    <div className="relative w-full max-w-7xl mx-auto px-margin-mobile sm:px-margin py-6 sm:py-space-lg space-y-6 sm:space-y-space-lg">
      {/* Top AI Disclaimer Banner */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-amber-50/90 via-emerald-50/70 to-surface-container-lowest p-4 sm:p-space-lg shadow-sm">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-space-md">
          <div className="flex items-start gap-3 sm:gap-space-md min-w-0">
            <div className="shrink-0 w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-tertiary-fixed flex items-center justify-center text-tertiary shadow-sm">
              <span className="material-symbols-outlined text-[22px] sm:text-[24px]">
                auto_awesome
              </span>
            </div>
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-space-xs flex-wrap">
                <span className="font-title-md font-bold text-on-surface">
                  {bandMeta.label}
                </span>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-label-sm font-semibold ${bandMeta.badgeClass}`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-current opacity-80" />
                  {activeMatch.overallScore}% Candidate Score
                </span>
              </div>
              <p className="font-body-sm text-on-surface-variant max-w-4xl">
                Scores are candidate-ranking visual similarity estimates, NOT probabilities of
                ownership. Two items sharing the same brand and model are not automatically the
                same physical object—the finder always verifies distinguishing marks before handover.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-space-xs w-full sm:w-auto shrink-0">
            <button
              type="button"
              onClick={handleRunGeminiRecheck}
              disabled={isEvaluating}
              className="w-full sm:w-auto min-h-[44px] justify-center font-label-sm bg-primary text-on-primary hover:bg-primary-container px-4 py-2 rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60 whitespace-nowrap"
            >
              <span
                className={`material-symbols-outlined text-[16px] ${
                  isEvaluating ? 'animate-spin' : ''
                }`}
              >
                {isEvaluating ? 'refresh' : 'neurology'}
              </span>
              <span>{isEvaluating ? 'Evaluating...' : 'Re-evaluate with Gemini'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Match Queue Selector */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-surface-container-low p-2.5 rounded-2xl">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="font-label-md text-on-surface-variant px-2">Active Match Queue:</span>
          {visibleMatches.map((m) => {
            const active = m.id === activeMatch.id;
            const mLost = items.find((i) => i.id === m.lostItemId);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => onSelectMatchId(m.id)}
                className={`min-h-[40px] px-3 sm:px-3.5 py-1.5 rounded-xl font-label-md transition-all cursor-pointer flex items-center gap-2 tabular-nums max-w-full ${
                  active
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'bg-surface-container-lowest text-on-surface-variant hover:text-on-surface'
                }`}
              >
                <span className="truncate">
                  #{m.id} • {mLost?.title.split(' ').slice(0, 2).join(' ') || 'Item'}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                    active
                      ? 'bg-secondary-container text-on-secondary-container'
                      : 'bg-surface-container text-primary'
                  }`}
                >
                  {m.overallScore}%
                </span>
              </button>
            );
          })}
        </div>
        {rejectedCount > 0 && (
          <span className="font-label-sm text-outline px-2">
            {rejectedCount} rejected match(es) hidden
          </span>
        )}
      </div>

      {/* Header & Breadcrumbs */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-space-md">
        <div className="space-y-space-xs min-w-0">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 font-label-md text-on-surface-variant">
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="hover:text-primary transition-colors cursor-pointer min-h-[36px]"
            >
              Dashboard
            </button>
            <span className="material-symbols-outlined text-[14px]">chevron_right</span>
            <span>AI Matches</span>
            <span className="material-symbols-outlined text-[14px]">chevron_right</span>
            <span className="text-primary font-semibold">Match #{activeMatch.id}</span>
          </div>
          <h1 className="font-headline-lg md:font-display-lg font-bold text-on-surface tracking-tight break-words">
            {activeMatch.headline}
          </h1>
          <p className="font-body-md text-on-surface-variant flex items-start sm:items-center gap-2">
            <span className="material-symbols-outlined text-secondary text-[18px] shrink-0 mt-0.5 sm:mt-0">
              location_on
            </span>
            <span className="break-words">{activeMatch.subtitleLocation}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm shrink-0">
          <span className="font-label-sm text-on-surface-variant">
            Session ID:{' '}
            <code className="text-primary font-bold font-mono">{activeMatch.sessionId}</code>
          </span>
          <span className="px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-sm font-bold uppercase">
            {activeMatch.status === 'pending' ? 'Awaiting Finder Review' : activeMatch.status}
          </span>
        </div>
      </div>

      {/* Main Comparison Split View */}
      <div className="relative bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-3.5 sm:p-6 lg:p-space-xl shadow-[0_4px_24px_-2px_rgba(19,78,63,0.08)]">
        {/* Desktop Floating Score Circle */}
        <div className="hidden lg:flex flex-col items-center justify-center absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none">
          <div className="bg-surface-container-lowest p-2 rounded-full shadow-[0_12px_32px_-4px_rgba(19,78,63,0.18)]">
            <div className="relative w-28 h-28 rounded-full bg-gradient-to-tr from-primary to-secondary flex flex-col items-center justify-center text-on-primary text-center p-2 shadow-inner tabular-nums">
              <span className="font-headline-lg font-extrabold leading-none tracking-tight">
                {activeMatch.overallScore}%
              </span>
              <span className="font-label-sm uppercase tracking-wider text-secondary-container mt-0.5">
                Match
              </span>
            </div>
          </div>
          <div className="bg-surface-container-low/95 backdrop-blur-md px-3 py-1 rounded-full text-on-surface text-center mt-2 shadow-sm font-label-sm font-semibold max-w-[200px]">
            {bandMeta.label}
          </div>
        </div>

        {/* Mobile & Tablet Inline Score Banner */}
        <div className="flex lg:hidden items-center justify-center mb-4 sm:mb-6">
          <div className="w-full bg-gradient-to-r from-primary-container to-secondary p-3.5 sm:p-space-md rounded-2xl text-on-primary flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 tabular-nums min-w-0">
              <span className="text-headline-md font-extrabold shrink-0">
                {activeMatch.overallScore}%
              </span>
              <div className="flex flex-col min-w-0">
                <span className="font-label-sm uppercase tracking-wider font-semibold">
                  {bandMeta.label}
                </span>
                <span className="font-body-sm opacity-90 truncate">
                  Candidate-ranking score (not ownership proof)
                </span>
              </div>
            </div>
            <span className="material-symbols-outlined text-[26px] text-secondary-container shrink-0">
              auto_awesome
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5 md:gap-6 lg:gap-12 relative">
          {/* Left Column: Reported Lost Item */}
          <div className="flex flex-col space-y-space-md bg-surface-container-low/60 p-3.5 sm:p-space-lg rounded-2xl relative min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-error-container text-on-error-container font-label-sm font-bold uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-error" />
                Reported Lost Item
              </span>
              <button
                type="button"
                onClick={() => onNavigate('item-details', { itemId: lostItem.id })}
                className="font-label-sm text-primary hover:underline font-mono cursor-pointer min-h-[36px]"
              >
                Log Ref: {lostItem.refCode} →
              </button>
            </div>

            <div className="relative group rounded-xl overflow-hidden aspect-[4/3] bg-surface-container">
              <ResilientImage
                src={lostItem.imageUrl}
                alt={lostItem.title}
                className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
                fallbackTitle={lostItem.title}
              />
              <div className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] bg-inverse-surface/80 backdrop-blur-md text-inverse-on-surface font-label-sm px-2.5 py-1 rounded-md flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] shrink-0">person</span>
                <span className="truncate">
                  {lostItem.reporterName} ({lostItem.reporterMeta})
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  onZoomImage(lostItem.imageUrl, `Lost: ${lostItem.title} (${lostItem.refCode})`)
                }
                title="Zoom in"
                aria-label="Zoom lost item photo"
                className="absolute top-3 right-3 w-10 h-10 rounded-full bg-surface-container-lowest/90 backdrop-blur text-primary flex items-center justify-center shadow-md hover:bg-surface-container-lowest transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">zoom_in</span>
              </button>
            </div>

            <div className="space-y-space-sm pt-space-xs min-w-0">
              <div>
                <h2 className="font-headline-sm font-bold text-on-surface break-words">
                  {lostItem.title}
                </h2>
                <span className="font-label-md text-secondary font-medium">
                  Category: {lostItem.category}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-sm font-body-sm">
                <div className="bg-surface-container-lowest p-space-sm rounded-xl min-w-0">
                  <span className="font-label-sm text-on-surface-variant block uppercase tracking-wider">
                    Reported Lost At
                  </span>
                  <span className="font-title-md font-semibold text-on-surface flex items-center gap-1 mt-0.5 min-w-0">
                    <span className="material-symbols-outlined text-secondary text-[16px] shrink-0">
                      pin_drop
                    </span>
                    <span className="truncate">{lostItem.location}</span>
                  </span>
                  <span className="text-on-surface-variant text-label-sm block break-words">
                    {lostItem.subLocation}
                  </span>
                </div>
                <div className="bg-surface-container-lowest p-space-sm rounded-xl min-w-0">
                  <span className="font-label-sm text-on-surface-variant block uppercase tracking-wider">
                    Date &amp; Time
                  </span>
                  <span className="font-title-md font-semibold text-on-surface block mt-0.5">
                    {lostItem.reportedDate}
                  </span>
                  <span className="text-on-surface-variant text-label-sm block">
                    {lostItem.dateLabel}
                  </span>
                </div>
              </div>
              <div className="bg-surface-container-lowest p-space-sm rounded-xl space-y-1">
                <span className="font-label-sm text-on-surface-variant block uppercase tracking-wider">
                  Owner Description
                </span>
                <p className="font-body-sm text-on-surface break-words">{lostItem.description}</p>
              </div>
              {renderVisualProfileBox(lostItem.visualAnalysis)}
            </div>
          </div>

          {/* Right Column: Reported Found Item */}
          <div className="flex flex-col space-y-space-md bg-surface-container-low/60 p-3.5 sm:p-space-lg rounded-2xl relative min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-secondary-container text-on-secondary-container font-label-sm font-bold uppercase tracking-wider">
                <span className="w-2 h-2 rounded-full bg-secondary" />
                Reported Found Item
              </span>
              <button
                type="button"
                onClick={() => onNavigate('item-details', { itemId: foundItem.id })}
                className="font-label-sm text-primary hover:underline font-mono cursor-pointer min-h-[36px]"
              >
                Log Ref: {foundItem.refCode} →
              </button>
            </div>

            <div className="relative group rounded-xl overflow-hidden aspect-[4/3] bg-surface-container">
              <ResilientImage
                src={foundItem.imageUrl}
                alt={foundItem.title}
                className="w-full h-full object-cover object-center transition-transform duration-500 group-hover:scale-105"
                fallbackTitle={foundItem.title}
              />
              <div className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] bg-inverse-surface/80 backdrop-blur-md text-inverse-on-surface font-label-sm px-2.5 py-1 rounded-md flex items-center gap-1.5">
                <span className="material-symbols-outlined text-[16px] shrink-0">badge</span>
                <span className="truncate">
                  {foundItem.reporterName} ({foundItem.reporterMeta})
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  onZoomImage(foundItem.imageUrl, `Found: ${foundItem.title} (${foundItem.refCode})`)
                }
                title="Zoom in"
                aria-label="Zoom found item photo"
                className="absolute top-3 right-3 w-10 h-10 rounded-full bg-surface-container-lowest/90 backdrop-blur text-primary flex items-center justify-center shadow-md hover:bg-surface-container-lowest transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">zoom_in</span>
              </button>
            </div>

            <div className="space-y-space-sm pt-space-xs min-w-0">
              <div>
                <h2 className="font-headline-sm font-bold text-on-surface break-words">
                  {foundItem.title}
                </h2>
                <span className="font-label-md text-secondary font-medium">
                  Category: {foundItem.category}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-sm font-body-sm">
                <div className="bg-surface-container-lowest p-space-sm rounded-xl min-w-0">
                  <span className="font-label-sm text-on-surface-variant block uppercase tracking-wider">
                    Recovered Location
                  </span>
                  <span className="font-title-md font-semibold text-on-surface flex items-center gap-1 mt-0.5 min-w-0">
                    <span className="material-symbols-outlined text-secondary text-[16px] shrink-0">
                      pin_drop
                    </span>
                    <span className="truncate">{foundItem.location}</span>
                  </span>
                  <span className="text-on-surface-variant text-label-sm block break-words">
                    {foundItem.subLocation}
                  </span>
                </div>
                <div className="bg-surface-container-lowest p-space-sm rounded-xl min-w-0">
                  <span className="font-label-sm text-on-surface-variant block uppercase tracking-wider">
                    Date &amp; Time
                  </span>
                  <span className="font-title-md font-semibold text-on-surface block mt-0.5">
                    {foundItem.reportedDate}
                  </span>
                  <span className="text-on-surface-variant text-label-sm block">
                    {foundItem.dateLabel}
                  </span>
                </div>
              </div>
              <div className="bg-surface-container-lowest p-space-sm rounded-xl space-y-1">
                <span className="font-label-sm text-on-surface-variant block uppercase tracking-wider">
                  Finder Notes
                </span>
                <p className="font-body-sm text-on-surface break-words">{foundItem.description}</p>
              </div>
              {renderVisualProfileBox(foundItem.visualAnalysis)}
            </div>
          </div>
        </div>
      </div>

      {/* Diagnostics & Protocol */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-space-lg">
        <div className="lg:col-span-2 bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-4 sm:p-space-lg space-y-space-md shadow-sm min-w-0">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[22px] shrink-0">
                psychology
              </span>
              <h3 className="font-headline-sm font-bold text-on-surface">
                AI Feature &amp; Context Comparison
              </h3>
            </div>
            <span className="text-on-surface-variant font-label-sm">
              {activeMatch.modelVersion}
            </span>
          </div>

          <p className="font-body-sm text-on-surface-variant bg-surface-container-low/60 p-3 rounded-xl leading-relaxed break-words">
            <strong>Match Summary:</strong> {activeMatch.explanation}
          </p>

          {activeMatch.visualComparison?.safeguardNote && (
            <div
              className={`p-3 rounded-xl font-body-sm flex items-start gap-2 ${
                activeMatch.visualComparison.marksConflictDetected
                  ? 'bg-error-container/50 text-on-error-container'
                  : 'bg-tertiary-fixed/40 text-on-tertiary-fixed'
              }`}
            >
              <span className="material-symbols-outlined text-[18px] shrink-0 mt-0.5">
                {activeMatch.visualComparison.marksConflictDetected ? 'warning' : 'verified_user'}
              </span>
              <div className="min-w-0">
                <strong>Physical Verification Safeguard:</strong>{' '}
                {activeMatch.visualComparison.safeguardNote}
              </div>
            </div>
          )}

          <div className="space-y-space-md">
            {activeMatch.diagnostics.map((diag) => (
              <div
                key={diag.id}
                className="bg-surface-container-low/50 p-3.5 sm:p-space-md rounded-2xl space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 font-label-md">
                  <span className="text-on-surface font-semibold flex items-center gap-1.5">
                    <span className="material-symbols-outlined text-secondary text-[16px] shrink-0">
                      {diag.icon}
                    </span>
                    <span>{diag.title}</span>
                  </span>
                  <span className="text-secondary font-bold font-mono tabular-nums">
                    {diag.scoreLabel}
                  </span>
                </div>
                <div className="w-full bg-surface-container h-2 rounded-full overflow-hidden">
                  <div
                    className="bg-secondary h-full rounded-full transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, diag.score))}%` }}
                  />
                </div>
                <p className="font-body-sm text-on-surface-variant leading-relaxed break-words">
                  {diag.reasoning}
                </p>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-primary-container text-on-primary rounded-3xl p-space-lg flex flex-col justify-between space-y-space-md shadow-sm">
          <div className="space-y-space-sm">
            <div className="w-10 h-10 rounded-xl bg-on-primary/10 flex items-center justify-center">
              <span className="material-symbols-outlined text-secondary-fixed text-[24px]">
                gavel
              </span>
            </div>
            <h3 className="font-title-md font-bold text-on-primary">
              Finder-Initiated Verification Protocol
            </h3>
            <p className="font-body-sm text-on-primary-container leading-relaxed">
              Personal phone numbers and email addresses are never shown publicly. Only the finder
              can accept this suggestion and initiate contact with the owner.
            </p>
            <ul className="space-y-2 pt-2 text-on-primary-container font-body-sm">
              <li className="flex items-start gap-2">
                <span className="material-symbols-outlined text-secondary-fixed text-[18px] shrink-0">
                  check_circle
                </span>
                <span>1. Finder receives notification &amp; compares both photographs.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="material-symbols-outlined text-secondary-fixed text-[18px] shrink-0">
                  check_circle
                </span>
                <span>2. Finder accepts match &amp; sends campus handover message.</span>
              </li>
              <li className="flex items-start gap-2">
                <span className="material-symbols-outlined text-secondary-fixed text-[18px] shrink-0">
                  check_circle
                </span>
                <span>3. Physical verification &amp; Mark as Returned closes both listings.</span>
              </li>
            </ul>
          </div>
          <div className="pt-space-sm">
            <div className="bg-on-primary/10 p-3 rounded-xl flex items-center gap-2">
              <span className="material-symbols-outlined text-secondary-fixed text-[20px]">
                admin_panel_settings
              </span>
              <span className="font-label-sm text-on-primary leading-tight">
                Designated Finder: {finderUser?.name || foundItem.reporterName}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Finder Decision & Contact Owner Workflow Panel */}
      <div className="bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-4 sm:p-space-xl shadow-md space-y-space-lg">
        <div className="border-b border-surface-container pb-space-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-headline-md font-bold text-on-surface">
              Finder Decision &amp; Owner Contact Workflow
            </h3>
            <p className="font-body-md text-on-surface-variant break-words">
              Assigned Finder: <strong>{finderUser?.name || foundItem.reporterName}</strong> •
              Current Status:{' '}
              <strong className="uppercase">
                {activeMatch.status === 'pending' ? 'Awaiting Finder Review' : activeMatch.status}
              </strong>
            </p>
          </div>
          {!canActAsFinder && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-tertiary-fixed text-on-tertiary-fixed font-label-md font-semibold hover:bg-tertiary-fixed-dim cursor-pointer shrink-0"
            >
              Sign In as Finder
            </button>
          )}
        </div>

        {!canActAsFinder ? (
          <div className="rounded-2xl bg-surface-container-low p-4 sm:p-space-lg flex items-start gap-3">
            <span className="material-symbols-outlined text-secondary text-[24px] shrink-0">
              lock_person
            </span>
            <div className="space-y-1 min-w-0">
              <h4 className="font-title-md font-bold text-on-surface">
                Awaiting Finder Review ({finderUser?.name || foundItem.reporterName})
              </h4>
              <p className="font-body-sm text-on-surface-variant break-words">
                You are currently signed in as <strong>{currentUser.name}</strong>. Under
                CampusFind&apos;s privacy workflow, only the finder who reported the found item can
                confirm whether this potential match looks right and contact the owner. Sign in
                with the verified finder account (
                <strong>{finderUser?.name || foundItem.reporterName}</strong>) to review and
                initiate handover.
              </p>
            </div>
          </div>
        ) : activeMatch.status === 'pending' ? (
          <div className="space-y-space-md max-w-3xl">
            <label className="flex items-start gap-space-sm cursor-pointer select-none group">
              <input
                type="checkbox"
                checked={verifiedCheck}
                onChange={(e) => setVerifiedCheck(e.target.checked)}
                className="mt-1 w-5 h-5 rounded text-primary focus:ring-primary accent-primary cursor-pointer shrink-0"
              />
              <span className="font-body-md text-on-surface group-hover:text-primary transition-colors">
                I have compared both item photographs, categories, locations, and descriptions, and
                confirm I will verify unique identifying features before handover.
              </span>
            </label>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-space-xs">
              <button
                type="button"
                onClick={() => {
                  if (!verifiedCheck) {
                    onShowToast(
                      'Please check the visual comparison confirmation box first.',
                      'error'
                    );
                    return;
                  }
                  onAcceptMatch(activeMatch.id);
                }}
                className="w-full sm:w-auto min-h-[46px] justify-center bg-primary text-on-primary hover:bg-primary-container px-space-xl py-3 rounded-xl font-label-lg font-bold flex items-center gap-space-xs shadow-md transition-all cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">check_circle</span>
                <span>Accept Potential Match</span>
              </button>

              <button
                type="button"
                onClick={() => onRejectMatch(activeMatch.id)}
                className="w-full sm:w-auto min-h-[46px] justify-center text-error bg-error-container/30 hover:bg-error-container/60 px-space-lg py-3 rounded-xl font-label-lg font-semibold flex items-center gap-space-xs transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[18px]">close</span>
                <span>Reject Match</span>
              </button>
            </div>
          </div>
        ) : activeMatch.status === 'accepted' ? (
          <div className="space-y-4 max-w-3xl">
            <div className="rounded-xl bg-secondary-container/40 text-on-secondary-container px-4 py-3 font-body-sm font-semibold flex items-start sm:items-center gap-2">
              <span className="material-symbols-outlined text-[20px] shrink-0">check_circle</span>
              <span>
                Match accepted! Now send a safe handover contact request to the owner (
                {lostItem.reporterName}).
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-surface-container-low rounded-xl p-3.5 min-w-0">
                <span className="font-label-sm text-on-surface-variant block">Lost Item</span>
                <strong className="font-title-md text-on-surface break-words">
                  {lostItem.title}
                </strong>
              </div>
              <div className="bg-surface-container-low rounded-xl p-3.5 min-w-0">
                <span className="font-label-sm text-on-surface-variant block">Found Item</span>
                <strong className="font-title-md text-on-surface break-words">
                  {foundItem.title}
                </strong>
              </div>
            </div>

            <div>
              <label
                htmlFor="meetingLocation"
                className="font-label-lg text-on-surface block mb-1.5"
              >
                Suggested Campus Meeting Location *
              </label>
              <select
                id="meetingLocation"
                value={meetingLocation}
                onChange={(e) => setMeetingLocation(e.target.value)}
                className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm cursor-pointer"
              >
                {MEETING_LOCATIONS.map((loc) => (
                  <option key={loc} value={loc}>
                    {loc}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="contactMsg" className="font-label-lg text-on-surface block mb-1.5">
                Message to Owner (No personal phone/email exposed) *
              </label>
              <textarea
                id="contactMsg"
                rows={3}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="w-full min-w-0 p-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
              />
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => {
                  if (!messageText.trim()) {
                    onShowToast('Please enter a message for the owner.', 'error');
                    return;
                  }
                  onSendContactRequest(activeMatch.id, meetingLocation, messageText.trim());
                }}
                className="w-full sm:w-auto min-h-[46px] justify-center bg-primary text-on-primary hover:bg-primary-container px-6 py-3 rounded-xl font-label-lg font-bold flex items-center gap-2 shadow-md cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">mail</span>
                <span>Contact Owner &amp; Arrange Handover</span>
              </button>
              <button
                type="button"
                onClick={() => onRejectMatch(activeMatch.id)}
                className="w-full sm:w-auto min-h-[46px] justify-center text-error hover:bg-error-container/40 px-4 py-3 rounded-xl font-label-md font-semibold cursor-pointer"
              >
                Cancel / Reject Match
              </button>
            </div>
          </div>
        ) : activeMatch.status === 'contacted' ? (
          <div className="space-y-4 max-w-3xl">
            <div className="rounded-xl bg-primary-fixed text-on-primary-fixed p-4 space-y-2">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="font-title-md font-bold flex items-center gap-2">
                  <span className="material-symbols-outlined">mark_email_read</span>
                  <span>Contact Request Sent to Owner</span>
                </span>
                <span className="font-label-sm px-2.5 py-0.5 rounded-full bg-surface-container-lowest text-primary font-semibold">
                  Meeting Point: {existingRequest?.meetingLocation || meetingLocation}
                </span>
              </div>
              {existingRequest?.messages.map((m) => (
                <p
                  key={m.id}
                  className="font-body-sm bg-surface-container-lowest/70 p-3 rounded-xl break-words"
                >
                  <strong>{m.senderName}:</strong> {m.text}
                </p>
              ))}
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                type="button"
                onClick={() => onMarkMatchReturned(activeMatch.id)}
                className="w-full sm:w-auto min-h-[46px] justify-center bg-secondary text-on-secondary hover:bg-primary px-6 py-3 rounded-xl font-label-lg font-bold flex items-center gap-2 shadow-md cursor-pointer"
              >
                <span className="material-symbols-outlined text-[20px]">task_alt</span>
                <span>Mark as Returned (Complete Handover)</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('dashboard')}
                className="w-full sm:w-auto min-h-[46px] justify-center bg-surface-container text-primary px-5 py-3 rounded-xl font-label-md font-semibold hover:bg-surface-container-high cursor-pointer"
              >
                Open Contact Requests in Dashboard
              </button>
            </div>
          </div>
        ) : (
          <div className="rounded-2xl bg-secondary-container/40 text-on-secondary-container p-4 sm:p-5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-start sm:items-center gap-3 min-w-0">
              <span className="material-symbols-outlined text-[28px] shrink-0">verified</span>
              <div className="min-w-0">
                <h4 className="font-title-md font-bold">Item Successfully Returned</h4>
                <p className="font-body-sm">
                  Both lost and found reports are marked as Returned and archived from active
                  listings. Duplicate claims are prevented.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('dashboard')}
              className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer shrink-0"
            >
              View in Dashboard
            </button>
          </div>
        )}
      </div>

      {/* Designated Safe Handover Zones */}
      <div className="space-y-space-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-space-xs">
          <div>
            <h4 className="font-title-md font-bold text-on-surface">
              Designated Safe Handover Zones at Tezpur University
            </h4>
            <p className="font-body-sm text-on-surface-variant">
              Official safe handover checkpoints supervised by campus security or library staff.
            </p>
          </div>
          <span className="font-label-sm text-secondary font-semibold flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px]">lock</span>
            <span>CCTV Monitored Checkpoints</span>
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-space-md">
          <div className="bg-surface-container-lowest p-space-md rounded-2xl flex flex-col justify-between space-y-space-sm shadow-sm">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-primary font-label-md font-bold">
                  <span className="material-symbols-outlined text-[18px]">local_library</span>
                  <span>Central Library Counter</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-label-sm font-semibold">
                  Recommended
                </span>
              </div>
              <p className="font-body-sm text-on-surface-variant">
                Main Ground Floor Circulation Desk. Supervised by shift librarians.
              </p>
            </div>
            <div className="pt-space-xs flex items-center justify-between font-label-sm text-on-surface-variant">
              <span>Hours: 9:00 AM – 6:00 PM</span>
              <span className="text-secondary font-medium">Central Campus</span>
            </div>
          </div>

          <div className="bg-surface-container-lowest p-space-md rounded-2xl flex flex-col justify-between space-y-space-sm shadow-sm">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-primary font-label-md font-bold">
                  <span className="material-symbols-outlined text-[18px]">security</span>
                  <span>Main Security Gate 1</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm">
                  24/7 Desk
                </span>
              </div>
              <p className="font-body-sm text-on-surface-variant">
                Campus Main Entrance Security Outpost. Physical locker available for custody.
              </p>
            </div>
            <div className="pt-space-xs flex items-center justify-between font-label-sm text-on-surface-variant">
              <span>Hours: 24 Hours Open</span>
              <span>Staff Duty Guard</span>
            </div>
          </div>

          <div className="bg-surface-container-lowest p-space-md rounded-2xl flex flex-col justify-between space-y-space-sm shadow-sm">
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1 text-primary font-label-md font-bold">
                  <span className="material-symbols-outlined text-[18px]">account_balance</span>
                  <span>DSW Administrative Wing</span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm">
                  Official
                </span>
              </div>
              <p className="font-body-sm text-on-surface-variant">
                Dean of Students Welfare Reception. Ideal for IDs, wallets, or laptops.
              </p>
            </div>
            <div className="pt-space-xs flex items-center justify-between font-label-sm text-on-surface-variant">
              <span>Hours: 9:30 AM – 5:00 PM</span>
              <span>Weekdays</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
