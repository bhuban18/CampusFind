import React, { useMemo, useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import { CampusItem, PageRoute, PotentialMatchPair, UserAccount } from '../types';

interface AdminDashboardPageProps {
  currentUser: UserAccount;
  items: CampusItem[];
  matches: PotentialMatchPair[];
  onNavigate: (
    route: PageRoute,
    opts?: { matchId?: string; itemId?: string }
  ) => void;
  onMarkItemResolved: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onOpenAuth: () => void;
}

export const AdminDashboardPage: React.FC<AdminDashboardPageProps> = ({
  currentUser,
  items,
  matches,
  onNavigate,
  onMarkItemResolved,
  onDeleteItem,
  onOpenAuth,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | 'lost' | 'found'>('all');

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

  if (currentUser.role !== 'admin') {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 text-center space-y-4">
        <div className="w-16 h-16 rounded-full bg-error-container/50 text-error mx-auto flex items-center justify-center">
          <span className="material-symbols-outlined text-[32px]">admin_panel_settings</span>
        </div>
        <h2 className="font-headline-md text-primary font-bold">Admin Console Restricted</h2>
        <p className="font-body-md text-on-surface-variant">
          Only the verified CampusFind Administrator account (
          <strong>csbcs26a017@tezu.ac.in</strong>) initialized on the backend can access moderation
          and campus-wide resolution tools.
        </p>
        <div className="flex items-center justify-center gap-3 pt-2">
          <button
            type="button"
            onClick={onOpenAuth}
            className="px-5 py-2.5 rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer"
          >
            Sign In as Administrator
          </button>
          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="px-5 py-2.5 rounded-xl bg-surface-container text-primary font-label-md font-semibold cursor-pointer"
          >
            Back to Home
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full py-10 lg:py-14 bg-surface min-h-[75vh]">
      <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin space-y-8">
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-fixed text-on-primary-fixed font-label-sm font-bold">
              <span className="material-symbols-outlined text-[15px]">admin_panel_settings</span>
              <span>Tezpur University DSW Moderation Console</span>
            </div>
            <h1 className="font-display-lg text-primary font-bold tracking-tight">
              CampusFind Admin Dashboard
            </h1>
            <p className="font-body-md text-on-surface-variant">
              Monitor campus lost &amp; found volume, resolve completed handovers, and remove
              inappropriate or duplicate listings.
            </p>
          </div>
          <span className="font-label-md text-on-surface-variant">
            Signed in as <strong>{currentUser.name}</strong> ({currentUser.rollNo})
          </span>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 tabular-nums">
          <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm">
            <span className="font-label-md text-on-surface-variant block">Total Lost Items</span>
            <strong className="font-display-lg text-on-surface font-bold block mt-2">
              {stats.totalLost}
            </strong>
          </div>
          <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm">
            <span className="font-label-md text-on-surface-variant block">Total Found Items</span>
            <strong className="font-display-lg text-secondary font-bold block mt-2">
              {stats.totalFound}
            </strong>
          </div>
          <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm">
            <span className="font-label-md text-on-surface-variant block">Potential Matches</span>
            <strong className="font-display-lg text-tertiary font-bold block mt-2">
              {stats.potentialMatches}
            </strong>
          </div>
          <div className="bg-surface-container-lowest rounded-2xl p-5 shadow-sm">
            <span className="font-label-md text-on-surface-variant block">Returned Items</span>
            <strong className="font-display-lg text-primary font-bold block mt-2">
              {stats.returnedItems}
            </strong>
          </div>
        </div>

        {/* Manage Reports Table */}
        <div className="bg-surface-container-lowest rounded-3xl p-6 shadow-sm space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h2 className="font-headline-sm text-on-surface font-bold">
              Manage Campus Reports ({filteredItems.length})
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ref code, item, reporter..."
                className="h-10 px-3.5 rounded-xl bg-surface-container-low text-on-surface font-body-sm"
              />
              {(['all', 'lost', 'found'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`px-3.5 py-2 rounded-xl font-label-md capitalize cursor-pointer ${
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

          <div className="overflow-x-auto">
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
        </div>
      </div>
    </div>
  );
};
