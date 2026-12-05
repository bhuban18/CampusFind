import React, { useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import {
  CampusItem,
  ITEM_CATEGORIES,
  ItemCategory,
  PageRoute,
  PotentialMatchPair,
  UserAccount,
} from '../types';

interface ItemDetailsPageProps {
  item: CampusItem | null;
  allItems: CampusItem[];
  matches: PotentialMatchPair[];
  currentUser: UserAccount;
  onNavigate: (route: PageRoute, opts?: { matchId?: string; itemId?: string }) => void;
  onUpdateItem: (updated: CampusItem) => void;
  onDeleteItem: (itemId: string) => void;
  onZoomImage: (url: string, caption: string) => void;
  onShowToast: (msg: string, tone?: 'success' | 'info' | 'error') => void;
}

export const ItemDetailsPage: React.FC<ItemDetailsPageProps> = ({
  item,
  allItems,
  matches,
  currentUser,
  onNavigate,
  onUpdateItem,
  onDeleteItem,
  onZoomImage,
  onShowToast,
}) => {
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(item?.title || '');
  const [editCategory, setEditCategory] = useState<ItemCategory>(item?.category || 'Other');
  const [editLocation, setEditLocation] = useState(item?.location || '');
  const [editDesc, setEditDesc] = useState(item?.description || '');

  if (!item) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center space-y-4">
        <h2 className="font-headline-md text-primary font-bold">Item Not Found</h2>
        <p className="font-body-md text-on-surface-variant">
          This report may have been removed or archived.
        </p>
        <button
          type="button"
          onClick={() => onNavigate('lost-items')}
          className="px-5 py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
        >
          Back to Directory
        </button>
      </div>
    );
  }

  const canModify =
    currentUser.id === item.reporterId ||
    currentUser.role === 'admin' ||
    currentUser.role === 'super_admin';
  const relatedMatches = matches.filter(
    (m) =>
      (m.lostItemId === item.id || m.foundItemId === item.id) && m.status !== 'rejected'
  );

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateItem({
      ...item,
      title: editTitle.trim() || item.title,
      category: editCategory,
      location: editLocation.trim() || item.location,
      description: editDesc.trim() || item.description,
    });
    setEditing(false);
    onShowToast('Report details updated.', 'success');
  };

  const statusColors: Record<CampusItem['status'], string> = {
    Active: 'bg-secondary-container text-on-secondary-container',
    'Potential Match': 'bg-tertiary-fixed text-on-tertiary-fixed',
    Contacted: 'bg-primary-fixed text-on-primary-fixed',
    Returned: 'bg-surface-container-highest text-on-surface-variant',
  };

  return (
    <div className="w-full py-6 sm:py-10 lg:py-14 bg-surface min-h-[75vh]">
      <div className="max-w-5xl mx-auto px-margin-mobile sm:px-margin space-y-6 sm:space-y-8">
        {/* Breadcrumb */}
        <nav className="flex flex-wrap items-center gap-1.5 font-label-md text-on-surface-variant">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="hover:text-primary transition-colors cursor-pointer min-h-[36px]"
          >
            Home
          </button>
          <span className="material-symbols-outlined text-[14px]">chevron_right</span>
          <button
            type="button"
            onClick={() => onNavigate(item.type === 'lost' ? 'lost-items' : 'found-items')}
            className="hover:text-primary transition-colors cursor-pointer min-h-[36px]"
          >
            {item.type === 'lost' ? 'Lost Items' : 'Found Items'}
          </button>
          <span className="material-symbols-outlined text-[14px]">chevron_right</span>
          <span className="text-primary font-semibold">{item.refCode}</span>
        </nav>

        {/* Main Item Card */}
        <div className="bg-surface-container-lowest rounded-2xl sm:rounded-3xl shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Photograph */}
          <div className="lg:col-span-5 relative bg-surface-container-high aspect-[4/3] lg:aspect-auto lg:min-h-[360px]">
            <ResilientImage
              src={item.imageUrl}
              alt={item.title}
              className="w-full h-full object-cover object-center"
              fallbackTitle={item.title}
            />
            <button
              type="button"
              onClick={() => onZoomImage(item.imageUrl, `${item.title} (${item.refCode})`)}
              title="Zoom photograph"
              aria-label="Zoom photograph"
              className="absolute top-3 right-3 sm:top-4 sm:right-4 w-10 h-10 rounded-full bg-surface-container-lowest/90 text-primary flex items-center justify-center shadow-md hover:bg-surface-container-lowest cursor-pointer"
            >
              <span className="material-symbols-outlined text-[20px]">zoom_in</span>
            </button>
            <span className="absolute bottom-3 left-3 sm:bottom-4 sm:left-4 px-3 py-1 rounded-lg bg-on-surface/80 text-on-primary font-label-sm">
              {item.type === 'lost' ? 'Lost Item Report' : 'Found Item Report'}
            </span>
          </div>

          {/* Details */}
          <div className="lg:col-span-7 p-4 sm:p-8 flex flex-col justify-between space-y-6 min-w-0">
            {editing ? (
              <form onSubmit={handleSaveEdit} className="space-y-4">
                <h2 className="font-headline-sm text-primary font-bold">Edit Report Details</h2>
                <div>
                  <label className="font-label-sm text-on-surface block mb-1">Item Name</label>
                  <input
                    type="text"
                    required
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="font-label-sm text-on-surface block mb-1">Category</label>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as ItemCategory)}
                      className="w-full min-w-0 h-11 px-3 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
                    >
                      {ITEM_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-label-sm text-on-surface block mb-1">Location</label>
                    <input
                      type="text"
                      required
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      className="w-full min-w-0 h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="font-label-sm text-on-surface block mb-1">Description</label>
                  <textarea
                    rows={3}
                    required
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    className="w-full min-w-0 p-3 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
                  />
                </div>
                <div className="flex flex-col-reverse sm:flex-row justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="w-full sm:w-auto min-h-[44px] px-5 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="space-y-4 min-w-0">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono font-label-md text-outline">{item.refCode}</span>
                    <span
                      className={`px-3 py-1 rounded-full font-label-sm font-bold ${
                        statusColors[item.status]
                      }`}
                    >
                      Status: {item.status}
                    </span>
                  </div>

                  <h1 className="font-headline-lg text-on-surface font-bold break-words">
                    {item.title}
                  </h1>
                  <p className="font-body-md text-on-surface-variant leading-relaxed break-words">
                    {item.description}
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 pt-2">
                    <div className="bg-surface-container-low rounded-xl p-3.5 min-w-0">
                      <span className="font-label-sm text-on-surface-variant block">Category</span>
                      <strong className="font-title-md text-on-surface break-words">
                        {item.category}
                      </strong>
                    </div>
                    <div className="bg-surface-container-low rounded-xl p-3.5 min-w-0">
                      <span className="font-label-sm text-on-surface-variant block">
                        Date Reported
                      </span>
                      <strong className="font-title-md text-on-surface">{item.reportedDate}</strong>
                      <span className="font-label-sm text-outline block">{item.dateLabel}</span>
                    </div>
                    <div className="bg-surface-container-low rounded-xl p-3.5 min-w-0">
                      <span className="font-label-sm text-on-surface-variant block">Location</span>
                      <strong className="font-title-md text-on-surface break-words">
                        {item.location}
                      </strong>
                      <span className="font-label-sm text-outline block break-words">
                        {item.subLocation}
                      </span>
                    </div>
                    <div className="bg-surface-container-low rounded-xl p-3.5 min-w-0">
                      <span className="font-label-sm text-on-surface-variant block">
                        Reported By
                      </span>
                      <strong className="font-title-md text-on-surface break-words">
                        {item.reporterName}
                      </strong>
                      <span className="font-label-sm text-outline block break-words">
                        {item.reporterMeta}
                      </span>
                    </div>
                  </div>

                  {item.visualAnalysis && (
                    <div className="bg-surface-container-low rounded-xl p-3.5 space-y-1.5">
                      <span className="font-label-sm text-secondary font-semibold uppercase tracking-wider block">
                        AI Extracted Visual Traits
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-body-sm text-on-surface-variant">
                        <div>
                          <strong className="text-on-surface">Brand / Model:</strong>{' '}
                          {item.visualAnalysis.brand !== 'Unknown' ? item.visualAnalysis.brand : 'Unspecified'}{' '}
                          {item.visualAnalysis.model !== 'Unknown' ? item.visualAnalysis.model : ''}
                        </div>
                        <div>
                          <strong className="text-on-surface">Appearance:</strong>{' '}
                          {item.visualAnalysis.colorAndAppearance}
                        </div>
                        <div className="sm:col-span-2">
                          <strong className="text-on-surface">Buttons / Labels:</strong>{' '}
                          {item.visualAnalysis.buttonsLabelsFeatures}
                        </div>
                        <div className="sm:col-span-2">
                          <strong className="text-on-surface">Distinguishing Marks:</strong>{' '}
                          {item.visualAnalysis.distinguishingMarks}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl bg-surface-container-low/70 p-3.5 flex items-start gap-2 font-label-sm text-on-surface-variant">
                    <span className="material-symbols-outlined text-secondary text-[18px] shrink-0 mt-0.5">
                      lock
                    </span>
                    <span>
                      Personal contact details remain private. Under CampusFind protocol, the finder
                      reviews AI matches and initiates safe campus handover.
                    </span>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-surface-container">
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-surface-container-low text-primary font-label-md font-semibold hover:bg-surface-container cursor-pointer"
                  >
                    Go to Dashboard
                  </button>

                  {canModify && item.status !== 'Returned' && (
                    <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        onClick={() => {
                          setEditTitle(item.title);
                          setEditCategory(item.category);
                          setEditLocation(item.location);
                          setEditDesc(item.description);
                          setEditing(true);
                        }}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-surface-container text-on-surface font-label-md hover:bg-surface-container-high cursor-pointer"
                      >
                        Edit Report
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteItem(item.id);
                          onNavigate('dashboard');
                        }}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-error-container/40 text-error font-label-md font-semibold hover:bg-error-container/70 cursor-pointer"
                      >
                        Delete
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>

        {/* Potential Matching Items Section */}
        <div className="bg-surface-container-lowest rounded-2xl sm:rounded-3xl p-4 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-headline-sm text-on-surface font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary shrink-0">
                  auto_awesome
                </span>
                <span>Potential Matching Items ({relatedMatches.length})</span>
              </h2>
              <p className="font-body-sm text-on-surface-variant">
                AI-suggested candidates comparing this report against opposite-type campus entries.
              </p>
            </div>
          </div>

          {relatedMatches.length === 0 ? (
            <div className="bg-surface-container-low rounded-2xl p-6 text-center font-body-sm text-on-surface-variant">
              No active potential matches flagged for this report yet. Whenever a new{' '}
              {item.type === 'lost' ? 'found' : 'lost'} item is submitted, our matching agent checks
              for similarity automatically.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {relatedMatches.map((m) => {
                const otherItemId = item.type === 'lost' ? m.foundItemId : m.lostItemId;
                const otherItem = allItems.find((i) => i.id === otherItemId);
                return (
                  <div
                    key={m.id}
                    className="bg-surface-container-low rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-surface-container shrink-0">
                        {otherItem && (
                          <ResilientImage
                            src={otherItem.imageUrl}
                            alt={otherItem.title}
                            className="w-full h-full object-cover object-center"
                          />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-label-sm px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-bold tabular-nums">
                            {m.overallScore}% • {m.scoreSummary}
                          </span>
                          <span className="font-label-sm text-outline">Candidate ranking</span>
                        </div>
                        <h4 className="font-title-md text-on-surface font-semibold truncate mt-1">
                          {otherItem?.title || m.headline}
                        </h4>
                        <p className="font-label-sm text-on-surface-variant truncate">
                          {otherItem?.location} • Status:{' '}
                          {m.status === 'pending' ? 'Awaiting Finder Review' : m.status}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('ai-matches', { matchId: m.id })}
                      className="w-full sm:w-auto min-h-[44px] px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold hover:bg-primary-container shrink-0 cursor-pointer"
                    >
                      Review
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
