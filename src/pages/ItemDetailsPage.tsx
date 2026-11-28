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

  const canModify = currentUser.id === item.reporterId || currentUser.role === 'admin';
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
    <div className="w-full py-10 lg:py-14 bg-surface min-h-[75vh]">
      <div className="max-w-5xl mx-auto px-margin-mobile sm:px-margin space-y-8">
        {/* Breadcrumb */}
        <nav className="flex items-center gap-1.5 font-label-md text-on-surface-variant">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="hover:text-primary transition-colors cursor-pointer"
          >
            Home
          </button>
          <span className="material-symbols-outlined text-[14px]">chevron_right</span>
          <button
            type="button"
            onClick={() => onNavigate(item.type === 'lost' ? 'lost-items' : 'found-items')}
            className="hover:text-primary transition-colors cursor-pointer"
          >
            {item.type === 'lost' ? 'Lost Items' : 'Found Items'}
          </button>
          <span className="material-symbols-outlined text-[14px]">chevron_right</span>
          <span className="text-primary font-semibold">{item.refCode}</span>
        </nav>

        {/* Main Item Card */}
        <div className="bg-surface-container-lowest rounded-3xl shadow-sm overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          {/* Photograph */}
          <div className="lg:col-span-5 relative bg-surface-container-high min-h-[300px]">
            <ResilientImage
              src={item.imageUrl}
              alt={item.title}
              className="w-full h-full object-cover"
              fallbackTitle={item.title}
            />
            <button
              type="button"
              onClick={() => onZoomImage(item.imageUrl, `${item.title} (${item.refCode})`)}
              title="Zoom photograph"
              className="absolute top-4 right-4 w-9 h-9 rounded-full bg-surface-container-lowest/90 text-primary flex items-center justify-center shadow-md hover:bg-surface-container-lowest cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">zoom_in</span>
            </button>
            <span className="absolute bottom-4 left-4 px-3 py-1 rounded-lg bg-on-surface/80 text-on-primary font-label-sm">
              {item.type === 'lost' ? 'Lost Item Report' : 'Found Item Report'}
            </span>
          </div>

          {/* Details */}
          <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-6">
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
                    className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-label-sm text-on-surface block mb-1">Category</label>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as ItemCategory)}
                      className="w-full h-11 px-3 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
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
                      className="w-full h-11 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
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
                    className="w-full p-3 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="px-4 py-2 rounded-xl bg-surface-container text-on-surface font-label-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <span className="font-mono font-label-md text-outline">{item.refCode}</span>
                    <span
                      className={`px-3 py-1 rounded-full font-label-sm font-bold ${
                        statusColors[item.status]
                      }`}
                    >
                      Status: {item.status}
                    </span>
                  </div>

                  <h1 className="font-headline-lg text-on-surface font-bold">{item.title}</h1>
                  <p className="font-body-md text-on-surface-variant leading-relaxed">
                    {item.description}
                  </p>

                  <div className="grid grid-cols-2 gap-4 pt-2">
                    <div className="bg-surface-container-low rounded-xl p-3.5">
                      <span className="font-label-sm text-on-surface-variant block">Category</span>
                      <strong className="font-title-md text-on-surface">{item.category}</strong>
                    </div>
                    <div className="bg-surface-container-low rounded-xl p-3.5">
                      <span className="font-label-sm text-on-surface-variant block">
                        Date Reported
                      </span>
                      <strong className="font-title-md text-on-surface">{item.reportedDate}</strong>
                      <span className="font-label-sm text-outline block">{item.dateLabel}</span>
                    </div>
                    <div className="bg-surface-container-low rounded-xl p-3.5">
                      <span className="font-label-sm text-on-surface-variant block">Location</span>
                      <strong className="font-title-md text-on-surface">{item.location}</strong>
                      <span className="font-label-sm text-outline block">{item.subLocation}</span>
                    </div>
                    <div className="bg-surface-container-low rounded-xl p-3.5">
                      <span className="font-label-sm text-on-surface-variant block">
                        Reported By
                      </span>
                      <strong className="font-title-md text-on-surface">{item.reporterName}</strong>
                      <span className="font-label-sm text-outline block">{item.reporterMeta}</span>
                    </div>
                  </div>

                  <div className="rounded-xl bg-surface-container-low/70 p-3.5 flex items-center gap-2 font-label-sm text-on-surface-variant">
                    <span className="material-symbols-outlined text-secondary text-[18px]">
                      lock
                    </span>
                    <span>
                      Personal contact details remain private. Under CampusFind protocol, the finder
                      reviews AI matches and initiates safe campus handover.
                    </span>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-surface-container">
                  <button
                    type="button"
                    onClick={() => onNavigate('dashboard')}
                    className="px-4 py-2 rounded-xl bg-surface-container-low text-primary font-label-md font-semibold hover:bg-surface-container cursor-pointer"
                  >
                    Go to Dashboard
                  </button>

                  {canModify && item.status !== 'Returned' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditTitle(item.title);
                          setEditCategory(item.category);
                          setEditLocation(item.location);
                          setEditDesc(item.description);
                          setEditing(true);
                        }}
                        className="px-4 py-2 rounded-xl bg-surface-container text-on-surface font-label-md hover:bg-surface-container-high cursor-pointer"
                      >
                        Edit Report
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteItem(item.id);
                          onShowToast('Report removed.', 'info');
                          onNavigate('dashboard');
                        }}
                        className="px-4 py-2 rounded-xl bg-error-container/40 text-error font-label-md font-semibold hover:bg-error-container/70 cursor-pointer"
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
        <div className="bg-surface-container-lowest rounded-3xl p-6 sm:p-8 shadow-sm space-y-4">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h2 className="font-headline-sm text-on-surface font-bold flex items-center gap-2">
                <span className="material-symbols-outlined text-secondary">auto_awesome</span>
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
                    className="bg-surface-container-low rounded-2xl p-4 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-surface-container shrink-0">
                        {otherItem && (
                          <ResilientImage
                            src={otherItem.imageUrl}
                            alt={otherItem.title}
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-label-sm px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-bold tabular-nums">
                            {m.overallScore}% Match
                          </span>
                          <span className="font-label-sm text-outline">
                            {m.aiMode === 'gemini-ai' ? 'Gemini AI' : 'Demo Match'}
                          </span>
                        </div>
                        <h4 className="font-title-md text-on-surface font-semibold truncate mt-1">
                          {otherItem?.title || m.headline}
                        </h4>
                        <p className="font-label-sm text-on-surface-variant truncate">
                          {otherItem?.location} • Status: {m.status}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('ai-matches', { matchId: m.id })}
                      className="px-4 py-2 rounded-xl bg-primary text-on-primary font-label-md font-semibold hover:bg-primary-container shrink-0 cursor-pointer"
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
