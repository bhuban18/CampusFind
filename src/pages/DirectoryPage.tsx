import React, { useEffect, useMemo, useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import { CampusItem, ITEM_CATEGORIES, ItemStatus, PageRoute } from '../types';

interface DirectoryPageProps {
  mode: 'lost' | 'found';
  items: CampusItem[];
  initialSearch?: string;
  initialCategory?: string;
  onNavigate: (
    route: PageRoute,
    opts?: { matchId?: string; itemId?: string }
  ) => void;
}

export const DirectoryPage: React.FC<DirectoryPageProps> = ({
  mode,
  items,
  initialSearch = '',
  initialCategory = 'all',
  onNavigate,
}) => {
  const [typeTab, setTypeTab] = useState<'all' | 'lost' | 'found'>(mode);
  const [searchQuery, setSearchQuery] = useState(initialSearch);
  const [categoryFilter, setCategoryFilter] = useState(initialCategory);
  const [locationFilter, setLocationFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ItemStatus>('all');
  const [dateFilter, setDateFilter] = useState<'all' | 'today' | '7days' | '30days'>('all');

  useEffect(() => {
    setTypeTab(mode);
  }, [mode]);

  useEffect(() => {
    setSearchQuery(initialSearch);
  }, [initialSearch]);

  useEffect(() => {
    setCategoryFilter(initialCategory || 'all');
  }, [initialCategory]);

  const uniqueLocations = useMemo(() => {
    const locs = Array.from(new Set(items.map((i) => i.location))).sort();
    return locs;
  }, [items]);

  const filteredItems = useMemo(() => {
    const now = Date.now();

    return items.filter((item) => {
      if (typeTab !== 'all' && item.type !== typeTab) return false;
      if (statusFilter === 'all' && item.status === 'Returned') return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (locationFilter !== 'all' && item.location !== locationFilter) return false;

      if (dateFilter !== 'all' && item.dateISO) {
        const itemTime = new Date(item.dateISO).getTime();
        const diffDays = (now - itemTime) / (1000 * 60 * 60 * 24);
        if (dateFilter === 'today' && diffDays > 1.5) return false;
        if (dateFilter === '7days' && diffDays > 7) return false;
        if (dateFilter === '30days' && diffDays > 30) return false;
      }

      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          item.title.toLowerCase().includes(q) ||
          item.category.toLowerCase().includes(q) ||
          item.location.toLowerCase().includes(q) ||
          item.subLocation.toLowerCase().includes(q) ||
          item.description.toLowerCase().includes(q)
        );
      }

      return true;
    });
  }, [items, typeTab, statusFilter, categoryFilter, locationFilter, dateFilter, searchQuery]);

  const statusBadgeStyle = (status: ItemStatus) => {
    switch (status) {
      case 'Potential Match':
        return 'bg-tertiary-fixed text-on-tertiary-fixed';
      case 'Contacted':
        return 'bg-primary-fixed text-on-primary-fixed';
      case 'Returned':
        return 'bg-surface-container-highest text-on-surface-variant';
      default:
        return 'bg-surface-container-lowest/90 text-secondary';
    }
  };

  return (
    <div className="w-full py-6 sm:py-10 lg:py-14 bg-surface min-h-[75vh]">
      <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin space-y-6 sm:space-y-8">
        {/* Breadcrumb & Header */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <nav className="flex flex-wrap items-center gap-1.5 font-label-md text-on-surface-variant">
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="hover:text-primary transition-colors flex items-center gap-1 cursor-pointer min-h-[36px]"
              >
                <span className="material-symbols-outlined text-[16px]">home</span>
                <span>Home</span>
              </button>
              <span className="material-symbols-outlined text-[14px] text-outline-variant">
                chevron_right
              </span>
              <span className="text-primary font-semibold">
                {typeTab === 'lost'
                  ? 'Lost Items Directory'
                  : typeTab === 'found'
                  ? 'Found Items Directory'
                  : 'All Campus Reports'}
              </span>
            </nav>
            <h1 className="font-display-lg text-primary font-bold tracking-tight">
              {typeTab === 'lost'
                ? 'Reported Lost Items'
                : typeTab === 'found'
                ? 'Safeguarded Found Items'
                : 'Campus Lost & Found Directory'}
            </h1>
            <p className="font-body-md text-on-surface-variant max-w-2xl">
              Search and filter across Tezpur University campus reports by item name, category,
              location, date, and current status.
            </p>
          </div>

          <div className="flex items-center gap-2 w-full md:w-auto">
            <button
              type="button"
              onClick={() => onNavigate(typeTab === 'found' ? 'report-found' : 'report-lost')}
              className="w-full md:w-auto min-h-[44px] bg-primary text-on-primary hover:bg-primary-container px-5 py-3 rounded-xl font-label-lg flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer whitespace-nowrap"
            >
              <span className="material-symbols-outlined text-[20px]">
                {typeTab === 'found' ? 'inventory_2' : 'search_off'}
              </span>
              <span>{typeTab === 'found' ? 'Report Found Item' : 'Report Lost Item'}</span>
            </button>
          </div>
        </div>

        {/* Search & Multi-Facet Filter Bar */}
        <div className="bg-surface-container-lowest rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-3 sm:space-y-4">
          <div className="flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
            <div className="relative flex-1 min-w-0">
              <span className="material-symbols-outlined text-outline absolute left-3.5 top-1/2 -translate-y-1/2 text-[20px]">
                search
              </span>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by item name, category, location..."
                className="w-full min-w-0 h-11 pl-10 pr-4 rounded-xl bg-surface-container-low text-on-surface font-body-md placeholder:text-outline focus:outline-none focus:bg-surface-container-lowest focus:shadow-[0_0_0_2px_#134e3f] transition-all"
              />
            </div>

            <div className="grid grid-cols-3 lg:flex items-center gap-1 bg-surface-container-low p-1 rounded-xl w-full lg:w-auto shrink-0">
              {(['all', 'lost', 'found'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeTab(t)}
                  className={`min-h-[40px] px-2 sm:px-3.5 py-1.5 rounded-lg font-label-sm sm:font-label-md transition-colors cursor-pointer capitalize text-center whitespace-nowrap ${
                    typeTab === t
                      ? 'bg-primary text-on-primary'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {t === 'all' ? 'All Items' : `${t} Items`}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter by category"
              className="w-full min-w-0 min-h-[44px] h-11 px-3 rounded-xl bg-surface-container-low text-on-surface font-label-md cursor-pointer"
            >
              <option value="all">Category: All</option>
              {ITEM_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              value={locationFilter}
              onChange={(e) => setLocationFilter(e.target.value)}
              aria-label="Filter by location"
              className="w-full min-w-0 min-h-[44px] h-11 px-3 rounded-xl bg-surface-container-low text-on-surface font-label-md cursor-pointer"
            >
              <option value="all">Location: All TU Zones</option>
              {uniqueLocations.map((loc) => (
                <option key={loc} value={loc}>
                  {loc}
                </option>
              ))}
            </select>

            <select
              value={dateFilter}
              onChange={(e) =>
                setDateFilter(e.target.value as 'all' | 'today' | '7days' | '30days')
              }
              aria-label="Filter by date"
              className="w-full min-w-0 min-h-[44px] h-11 px-3 rounded-xl bg-surface-container-low text-on-surface font-label-md cursor-pointer"
            >
              <option value="all">Date: Any Time</option>
              <option value="today">Today / Past 24 Hours</option>
              <option value="7days">Last 7 Days</option>
              <option value="30days">Last 30 Days</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | ItemStatus)}
              aria-label="Filter by status"
              className="w-full min-w-0 min-h-[44px] h-11 px-3 rounded-xl bg-surface-container-low text-on-surface font-label-md cursor-pointer"
            >
              <option value="all">Status: Active Listings</option>
              <option value="Active">Active</option>
              <option value="Potential Match">Potential Match</option>
              <option value="Contacted">Contacted</option>
              <option value="Returned">Returned</option>
            </select>
          </div>
        </div>

        {/* Results Grid */}
        {filteredItems.length === 0 ? (
          <div className="bg-surface-container-lowest rounded-2xl p-12 text-center shadow-sm space-y-3">
            <div className="w-16 h-16 rounded-full bg-surface-container mx-auto flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[32px]">search_off</span>
            </div>
            <h3 className="font-headline-sm text-on-surface font-bold">
              No matching campus items found
            </h3>
            <p className="font-body-md text-on-surface-variant max-w-md mx-auto">
              Adjust your search terms or reset filters to view all active Tezpur University listings.
            </p>
            <div className="pt-2 flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  setCategoryFilter('all');
                  setLocationFilter('all');
                  setDateFilter('all');
                  setStatusFilter('all');
                  setTypeTab('all');
                }}
                className="px-4 py-2 rounded-xl bg-surface-container-low text-primary font-label-md font-semibold hover:bg-surface-container cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
            {filteredItems.map((item) => {
              const isMatch = item.status === 'Potential Match';
              return (
                <article
                  key={item.id}
                  className="bg-surface-container-lowest rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col group min-w-0"
                >
                  <div className="relative w-full aspect-[4/3] bg-surface-container-high overflow-hidden">
                    <ResilientImage
                      src={item.imageUrl}
                      alt={item.title}
                      className="w-full h-full object-cover object-center group-hover:scale-105 transition-transform duration-300"
                      fallbackTitle={item.title}
                    />
                    <div
                      className={`absolute top-3 right-3 flex items-center gap-1.5 px-3 py-1 rounded-full backdrop-blur-md shadow-sm ${statusBadgeStyle(
                        item.status
                      )}`}
                    >
                      <span className="font-label-sm font-semibold">{item.status}</span>
                    </div>
                    <div className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] truncate px-2.5 py-1 rounded-lg bg-on-surface/75 backdrop-blur-md text-on-primary font-label-sm">
                      {item.type === 'lost' ? 'Lost' : 'Found'} • {item.category}
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between min-w-0">
                    <div className="min-w-0">
                      <div className="flex items-center justify-between gap-2 text-on-surface-variant font-label-md mb-2 min-w-0">
                        <span className="flex items-center gap-1 truncate min-w-0">
                          <span className="material-symbols-outlined text-[16px] text-primary shrink-0">
                            pin_drop
                          </span>
                          <span className="truncate">
                            {item.location} • {item.subLocation}
                          </span>
                        </span>
                        <span className="font-mono font-label-sm text-outline shrink-0">
                          {item.refCode}
                        </span>
                      </div>
                      <h3 className="font-title-md text-on-surface font-bold group-hover:text-primary transition-colors line-clamp-1 break-words">
                        {item.title}
                      </h3>
                      <p className="font-body-sm text-on-surface-variant mt-2 line-clamp-2 break-words">
                        {item.description}
                      </p>
                    </div>

                    <div className="mt-4 sm:mt-5 pt-4 flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-2.5">
                      <span className="font-label-sm text-outline flex items-center gap-1 shrink-0">
                        <span className="material-symbols-outlined text-[14px]">schedule</span>
                        {item.dateLabel}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {isMatch && item.matchId && (
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate('ai-matches', { matchId: item.matchId })
                            }
                            className="flex-1 min-[380px]:flex-initial min-h-[44px] px-3 py-2 rounded-xl bg-tertiary-container hover:bg-tertiary text-on-tertiary font-label-md font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Review Match
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigate('item-details', { itemId: item.id })}
                          className="flex-1 min-[380px]:flex-initial min-h-[44px] px-3.5 py-2 rounded-xl bg-primary text-on-primary hover:bg-primary-container font-label-md font-semibold transition-colors cursor-pointer whitespace-nowrap"
                        >
                          View Details
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
