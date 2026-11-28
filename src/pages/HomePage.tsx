import React, { useEffect, useRef, useState } from 'react';
import { ResilientImage } from '../components/ResilientImage';
import { HERO_CAMPUS_IMAGE_URL } from '../data/mockData';
import { CampusItem, ITEM_CATEGORIES, PageRoute } from '../types';

interface HomePageProps {
  items: CampusItem[];
  scrollToHowItWorks?: boolean;
  onScrolledToHowItWorks?: () => void;
  onNavigate: (
    route: PageRoute,
    opts?: { matchId?: string; itemId?: string; search?: string; category?: string }
  ) => void;
  onOpenInfoModal: (topic: string) => void;
}

export const HomePage: React.FC<HomePageProps> = ({
  items,
  scrollToHowItWorks,
  onScrolledToHowItWorks,
  onNavigate,
  onOpenInfoModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const howItWorksRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (scrollToHowItWorks && howItWorksRef.current) {
      howItWorksRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
      onScrolledToHowItWorks?.();
    }
  }, [scrollToHowItWorks, onScrolledToHowItWorks]);

  const lostItems = items.filter((i) => i.type === 'lost' && i.status !== 'Returned').slice(0, 3);
  const foundItems = items.filter((i) => i.type === 'found' && i.status !== 'Returned').slice(0, 3);
  const returnedCount = items.filter((i) => i.status === 'Returned').length;

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onNavigate('lost-items', {
      search: searchQuery.trim(),
      category: selectedCategory,
    });
  };

  return (
    <div className="flex flex-col w-full">
      {/* Hero Section */}
      <section className="relative w-full overflow-hidden bg-primary -mt-[106px] pt-40 pb-16 lg:pb-24">
        <div className="absolute inset-0 z-0">
          <ResilientImage
            src={HERO_CAMPUS_IMAGE_URL}
            alt="Tezpur University lush green campus with clock tower, academic blocks, and Himalayan foothills"
            className="w-full h-full object-cover object-center scale-105"
            fallbackIcon="apartment"
          />
          <div className="absolute inset-0 bg-gradient-to-r from-[#00261e]/95 via-[#00362a]/90 to-[#134e3f]/80 mix-blend-multiply" />
          <div className="absolute inset-0 bg-gradient-to-t from-primary via-transparent to-primary/40" />
        </div>

        <div className="relative z-10 max-w-7xl mx-auto px-margin-mobile sm:px-margin">
          {/* Badge */}
          <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface-container-lowest/15 backdrop-blur-md mb-6 shadow-sm">
            <span className="material-symbols-outlined text-secondary-container text-[16px]">
              auto_awesome
            </span>
            <span className="font-label-sm text-on-primary tracking-wide">
              AI-Assisted Campus Recovery • Napaam, Assam
            </span>
          </div>

          {/* Main Headline & Subheading */}
          <div className="max-w-3xl mb-8 space-y-3">
            <h1 className="font-display-lg text-on-primary leading-tight font-bold tracking-tight [text-wrap:balance]">
              Lost something <br className="hidden sm:inline" />
              on campus?
            </h1>
            <p className="font-body-lg text-primary-fixed-dim leading-relaxed max-w-2xl">
              Let&apos;s help you find it. Connect with the university community and recover your
              belongings.
            </p>
          </div>

          {/* Interactive Search Dock */}
          <div className="w-full max-w-4xl bg-surface-container-lowest/95 backdrop-blur-xl rounded-2xl p-2.5 sm:p-3 shadow-xl mb-8">
            <form
              onSubmit={handleSearchSubmit}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2"
            >
              <div className="flex items-center flex-1 px-3 py-2 gap-2 text-on-surface-variant">
                <span className="material-symbols-outlined text-primary text-[22px]">search</span>
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-transparent font-body-md text-on-surface placeholder:text-outline focus:outline-none"
                  placeholder="Search by item, location (e.g. Central Library, Academic Complex, Hostels)..."
                />
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="appearance-none bg-surface-container-low text-on-surface font-label-md py-2.5 pl-3 pr-8 rounded-xl focus:outline-none cursor-pointer"
                  >
                    <option value="all">All Categories</option>
                    {ITEM_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                  <span className="material-symbols-outlined pointer-events-none absolute right-2 top-2.5 text-on-surface-variant text-[18px]">
                    expand_more
                  </span>
                </div>
                <button
                  type="submit"
                  className="bg-primary text-on-primary hover:bg-primary-container px-6 py-2.5 rounded-xl font-label-lg flex items-center justify-center gap-2 transition-all shadow-md whitespace-nowrap cursor-pointer"
                >
                  <span>Find</span>
                  <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
                </button>
              </div>
            </form>
          </div>

          {/* Hero Actions & Stats */}
          <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 pt-2">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('report-lost')}
                className="bg-tertiary-container text-on-tertiary hover:bg-tertiary px-5 py-3 rounded-xl font-label-lg flex items-center gap-2 shadow-lg transition-transform hover:-translate-y-0.5 cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[20px] text-tertiary-fixed-dim">
                  search_off
                </span>
                <span>Report Lost Item</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('report-found')}
                className="bg-surface-container-lowest/20 hover:bg-surface-container-lowest/30 backdrop-blur-md text-on-primary px-5 py-3 rounded-xl font-label-lg flex items-center gap-2 transition-all cursor-pointer whitespace-nowrap"
              >
                <span className="material-symbols-outlined text-[20px] text-secondary-fixed">
                  inventory_2
                </span>
                <span>Report Found Item</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-3 tabular-nums">
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-surface-container-lowest/15 backdrop-blur-md text-on-primary">
                <span className="material-symbols-outlined text-secondary-container text-[18px]">
                  check_circle
                </span>
                <span className="font-label-md">
                  <strong className="font-bold">{items.length}</strong> Demo Listings Active
                </span>
              </div>
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-surface-container-lowest/15 backdrop-blur-md text-on-primary">
                <span className="material-symbols-outlined text-secondary-fixed-dim text-[18px]">
                  verified_user
                </span>
                <span className="font-label-md">
                  <strong className="font-bold">{returnedCount}</strong> Demo Returned
                </span>
              </div>
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-surface-container-lowest/15 backdrop-blur-md text-on-primary">
                <span className="material-symbols-outlined text-tertiary-fixed-dim text-[18px]">
                  shield
                </span>
                <span className="font-label-md">Finder-Verified Handovers</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* How It Works Section */}
      <section
        ref={howItWorksRef}
        id="how-it-works"
        className="w-full bg-surface-container-low py-16 lg:py-20 scroll-mt-24"
      >
        <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin">
          <div className="text-center max-w-2xl mx-auto mb-12 space-y-2">
            <span className="font-label-md uppercase tracking-wider text-secondary font-semibold">
              Campus Protocol
            </span>
            <h2 className="font-headline-lg text-on-surface font-bold">How CampusFind Works</h2>
            <p className="font-body-md text-on-surface-variant">
              Simple, safe, and community-driven recovery designed specifically for Tezpur
              University scholars &amp; personnel.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 lg:gap-8">
            <div className="bg-surface-container-lowest rounded-2xl p-6 lg:p-8 shadow-sm flex flex-col justify-between group hover:shadow-md transition-shadow">
              <div>
                <div className="w-12 h-12 rounded-xl bg-surface-container-high flex items-center justify-center text-primary mb-6">
                  <span className="material-symbols-outlined text-[26px]">edit_note</span>
                </div>
                <span className="font-label-sm uppercase tracking-widest text-outline font-semibold">
                  Step 01
                </span>
                <h3 className="font-headline-sm text-on-surface font-bold mt-1 mb-3">
                  1. Report an item
                </h3>
                <p className="font-body-md text-on-surface-variant leading-relaxed">
                  Upload clear photographs and provide campus location context (hostel, lab, or
                  lecture hall) for either a lost or found item.
                </p>
              </div>
              <div className="mt-6 pt-4 flex items-center gap-2 font-label-md text-secondary">
                <span className="material-symbols-outlined text-[16px]">timer</span>
                <span>Photo preview &amp; validation</span>
              </div>
            </div>

            <div className="bg-surface-container-lowest rounded-2xl p-6 lg:p-8 shadow-sm flex flex-col justify-between group hover:shadow-md transition-shadow">
              <div>
                <div className="w-12 h-12 rounded-xl bg-secondary-container flex items-center justify-center text-on-secondary-container mb-6">
                  <span className="material-symbols-outlined text-[26px]">
                    network_intelligence
                  </span>
                </div>
                <span className="font-label-sm uppercase tracking-widest text-outline font-semibold">
                  Step 02
                </span>
                <h3 className="font-headline-sm text-on-surface font-bold mt-1 mb-3">
                  2. AI identifies potential matches
                </h3>
                <p className="font-body-md text-on-surface-variant leading-relaxed">
                  Our AI matching agent compares photographs, shape, color, category, and location
                  to suggest possible matches—never confirming ownership automatically.
                </p>
              </div>
              <div className="mt-6 pt-4 flex items-center gap-2 font-label-md text-secondary">
                <span className="material-symbols-outlined text-[16px]">neurology</span>
                <span>Notifies finder for review</span>
              </div>
            </div>

            <div className="bg-surface-container-lowest rounded-2xl p-6 lg:p-8 shadow-sm flex flex-col justify-between group hover:shadow-md transition-shadow">
              <div>
                <div className="w-12 h-12 rounded-xl bg-tertiary-fixed flex items-center justify-center text-on-tertiary-fixed mb-6">
                  <span className="material-symbols-outlined text-[26px]">handshake</span>
                </div>
                <span className="font-label-sm uppercase tracking-widest text-outline font-semibold">
                  Step 03
                </span>
                <h3 className="font-headline-sm text-on-surface font-bold mt-1 mb-3">
                  3. Finder reviews and contacts the owner
                </h3>
                <p className="font-body-md text-on-surface-variant leading-relaxed">
                  The finder compares both photos side-by-side, accepts or rejects the match, and
                  initiates safe handover at designated campus desks.
                </p>
              </div>
              <div className="mt-6 pt-4 flex items-center gap-2 font-label-md text-secondary">
                <span className="material-symbols-outlined text-[16px]">verified_user</span>
                <span>Supervised safe zone handover</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Recent Lost Items Section */}
      <section className="w-full py-16 lg:py-20 bg-surface">
        <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <div className="inline-flex items-center gap-1.5 text-secondary font-label-md uppercase tracking-wide font-semibold mb-1">
                <span className="w-2 h-2 rounded-full bg-secondary"></span>
                <span>Demo Sample &amp; Active Inquiries</span>
              </div>
              <h2 className="font-headline-lg text-on-surface font-bold">Recent Lost Items</h2>
              <p className="font-body-md text-on-surface-variant mt-1">
                Keep an eye out across faculties, reading halls, and hostel pathways.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('lost-items')}
              className="inline-flex items-center gap-1.5 font-title-md text-secondary hover:text-primary transition-colors font-semibold group cursor-pointer self-start sm:self-auto"
            >
              <span>View All Lost Items</span>
              <span className="material-symbols-outlined text-[20px] group-hover:translate-x-1 transition-transform">
                arrow_forward
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {lostItems.map((item) => {
              const isMatch = item.status === 'Potential Match';
              return (
                <article
                  key={item.id}
                  className="bg-surface-container-lowest rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col group"
                >
                  <div className="relative w-full aspect-[4/3] bg-surface-container-high overflow-hidden">
                    <ResilientImage
                      src={item.imageUrl}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      fallbackTitle={item.title}
                    />
                    <div
                      className={`absolute top-3 right-3 flex items-center gap-1.5 px-3 py-1 rounded-full backdrop-blur-md shadow-sm ${
                        isMatch ? 'bg-tertiary-fixed' : 'bg-surface-container-lowest/90'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isMatch ? 'bg-tertiary animate-pulse' : 'bg-secondary'
                        }`}
                      />
                      <span
                        className={`font-label-sm font-semibold ${
                          isMatch ? 'text-on-tertiary-fixed' : 'text-secondary'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-on-surface/75 backdrop-blur-md text-on-primary font-label-sm">
                      {item.category}
                    </div>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-1.5 text-on-surface-variant font-label-md mb-2">
                        <span className="material-symbols-outlined text-[16px] text-primary">
                          pin_drop
                        </span>
                        <span className="truncate">
                          {item.location} • {item.subLocation}
                        </span>
                      </div>
                      <h3 className="font-title-md text-on-surface font-bold group-hover:text-primary transition-colors line-clamp-1">
                        {item.title}
                      </h3>
                      <p className="font-body-sm text-on-surface-variant mt-2 line-clamp-2">
                        {item.description}
                      </p>
                    </div>

                    <div className="mt-5 pt-4 flex items-center justify-between gap-2">
                      <span className="font-label-sm text-outline flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px]">schedule</span>
                        {item.dateLabel}
                      </span>
                      <div className="flex items-center gap-2">
                        {isMatch && item.matchId && (
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate('ai-matches', { matchId: item.matchId })
                            }
                            className="px-3.5 py-2 rounded-xl bg-tertiary-container hover:bg-tertiary text-on-tertiary font-label-md font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            View Match
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigate('item-details', { itemId: item.id })}
                          className="px-3.5 py-2 rounded-xl bg-surface-container-low hover:bg-surface-container text-primary font-label-md font-semibold transition-colors cursor-pointer whitespace-nowrap"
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
        </div>
      </section>

      {/* Recently Found Items Section */}
      <section className="w-full py-16 lg:py-20 bg-surface-container-low">
        <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
            <div>
              <div className="inline-flex items-center gap-1.5 text-secondary font-label-md uppercase tracking-wide font-semibold mb-1">
                <span className="w-2 h-2 rounded-full bg-secondary"></span>
                <span>Demo Sample &amp; Campus Custody</span>
              </div>
              <h2 className="font-headline-lg text-on-surface font-bold">Recently Found Items</h2>
              <p className="font-body-md text-on-surface-variant mt-1">
                Handed over to help desks or reported safely by students and university staff.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('found-items')}
              className="inline-flex items-center gap-1.5 font-title-md text-secondary hover:text-primary transition-colors font-semibold group cursor-pointer self-start sm:self-auto"
            >
              <span>View All Found Items</span>
              <span className="material-symbols-outlined text-[20px] group-hover:translate-x-1 transition-transform">
                arrow_forward
              </span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {foundItems.map((item) => {
              const isMatch = item.status === 'Potential Match';
              return (
                <article
                  key={item.id}
                  className="bg-surface-container-lowest rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition-all flex flex-col group"
                >
                  <div className="relative w-full aspect-[4/3] bg-surface-container-high overflow-hidden">
                    <ResilientImage
                      src={item.imageUrl}
                      alt={item.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      fallbackTitle={item.title}
                    />
                    <div
                      className={`absolute top-3 right-3 flex items-center gap-1.5 px-3 py-1 rounded-full backdrop-blur-md shadow-sm ${
                        isMatch ? 'bg-tertiary-fixed' : 'bg-surface-container-lowest/90'
                      }`}
                    >
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isMatch ? 'bg-tertiary animate-pulse' : 'bg-secondary'
                        }`}
                      />
                      <span
                        className={`font-label-sm font-semibold ${
                          isMatch ? 'text-on-tertiary-fixed' : 'text-secondary'
                        }`}
                      >
                        {item.status}
                      </span>
                    </div>
                    <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded-lg bg-on-surface/75 backdrop-blur-md text-on-primary font-label-sm">
                      {item.category}
                    </div>
                  </div>

                  <div className="p-5 flex-1 flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-1.5 text-on-surface-variant font-label-md mb-2">
                        <span className="material-symbols-outlined text-[16px] text-secondary">
                          pin_drop
                        </span>
                        <span className="truncate">
                          {item.location} • {item.subLocation}
                        </span>
                      </div>
                      <h3 className="font-title-md text-on-surface font-bold group-hover:text-primary transition-colors line-clamp-1">
                        {item.title}
                      </h3>
                      <p className="font-body-sm text-on-surface-variant mt-2 line-clamp-2">
                        {item.description}
                      </p>
                    </div>

                    <div className="mt-5 pt-4 flex items-center justify-between gap-2">
                      <span className="font-label-sm text-outline flex items-center gap-1">
                        <span className="material-symbols-outlined text-[14px]">schedule</span>
                        {item.dateLabel}
                      </span>
                      <div className="flex items-center gap-2">
                        {isMatch && item.matchId && (
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate('ai-matches', { matchId: item.matchId })
                            }
                            className="px-3.5 py-2 rounded-xl bg-tertiary-container hover:bg-tertiary text-on-tertiary font-label-md font-semibold transition-colors cursor-pointer whitespace-nowrap"
                          >
                            Review Match
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onNavigate('item-details', { itemId: item.id })}
                          className="px-3.5 py-2 rounded-xl bg-primary text-on-primary hover:bg-primary-container font-label-md font-semibold transition-colors cursor-pointer whitespace-nowrap"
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
        </div>
      </section>

      {/* Campus Community Section */}
      <section className="w-full py-16 lg:py-24 bg-surface">
        <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin">
          <div className="bg-primary rounded-3xl overflow-hidden shadow-xl text-on-primary grid grid-cols-1 lg:grid-cols-12 items-stretch">
            <div className="p-8 sm:p-12 lg:p-16 lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container-lowest/15 backdrop-blur-md text-secondary-fixed">
                <span className="material-symbols-outlined text-[18px]">groups</span>
                <span className="font-label-sm tracking-wide">University Social Contract</span>
              </div>
              <h2 className="font-headline-lg text-on-primary font-bold">
                Our Campus. Our Community.
              </h2>
              <p className="font-body-lg text-primary-fixed-dim leading-relaxed">
                Helping students look out for one another, one lost item at a time. CampusFind
                connects residential students across hostels and academic departments at Tezpur
                University.
              </p>

              <div className="space-y-4 pt-2">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-surface-container-lowest/15 flex items-center justify-center shrink-0 mt-0.5 text-secondary-fixed">
                    <span className="material-symbols-outlined text-[18px]">verified</span>
                  </div>
                  <div>
                    <strong className="font-title-md text-on-primary block">
                      Designated Safe Handover Zones
                    </strong>
                    <span className="font-body-sm text-primary-fixed-dim">
                      Physical handovers supervised at Security Gate 1, DSW Office, and Central
                      Library Helpdesk counter.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-surface-container-lowest/15 flex items-center justify-center shrink-0 mt-0.5 text-secondary-fixed">
                    <span className="material-symbols-outlined text-[18px]">badge</span>
                  </div>
                  <div>
                    <strong className="font-title-md text-on-primary block">
                      Finder-Verified Ownership
                    </strong>
                    <span className="font-body-sm text-primary-fixed-dim">
                      AI only surfaces potential matches; the finder always reviews photographs and
                      decides whether to initiate contact.
                    </span>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-surface-container-lowest/15 flex items-center justify-center shrink-0 mt-0.5 text-secondary-fixed">
                    <span className="material-symbols-outlined text-[18px]">lock</span>
                  </div>
                  <div>
                    <strong className="font-title-md text-on-primary block">
                      Privacy First Ecosystem
                    </strong>
                    <span className="font-body-sm text-primary-fixed-dim">
                      Personal phone numbers and email addresses are never exposed publicly on open
                      boards.
                    </span>
                  </div>
                </div>
              </div>

              <div className="pt-4">
                <button
                  type="button"
                  onClick={() => onOpenInfoModal('Campus Safety & Handovers')}
                  className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-surface-container-lowest text-primary hover:bg-surface-container-low font-label-lg font-bold transition-all shadow-md cursor-pointer"
                >
                  <span className="material-symbols-outlined text-[20px]">shield</span>
                  <span>Learn About Campus Safety &amp; Handovers</span>
                </button>
              </div>
            </div>

            <div className="relative lg:col-span-5 h-80 lg:h-auto min-h-[380px] overflow-hidden">
              <ResilientImage
                src={HERO_CAMPUS_IMAGE_URL}
                alt="Tezpur University aerial overview showcasing clock tower and campus lush greenery"
                className="w-full h-full object-cover object-center"
                fallbackIcon="school"
              />
              <div className="absolute inset-0 bg-gradient-to-t lg:bg-gradient-to-r from-primary via-transparent to-transparent" />
              <div className="absolute bottom-6 left-6 right-6 bg-surface-container-lowest/90 backdrop-blur-md p-4 rounded-xl shadow-lg">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-primary-container text-on-primary flex items-center justify-center font-bold shrink-0">
                    TU
                  </div>
                  <div>
                    <h4 className="font-title-md text-on-surface font-semibold">
                      Tezpur University
                    </h4>
                    <p className="font-label-sm text-on-surface-variant">
                      Central University Established by an Act of Parliament (1994)
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quick FAQ & Campus Resources Strip */}
      <section className="w-full py-12 bg-surface-container-low">
        <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6 bg-surface-container-lowest p-6 sm:p-8 rounded-2xl shadow-sm">
            <div className="space-y-1 text-center md:text-left">
              <div className="inline-flex items-center gap-2 text-secondary font-label-md font-semibold">
                <span className="material-symbols-outlined text-[18px]">contact_support</span>
                <span>Immediate Assistance</span>
              </div>
              <h3 className="font-headline-sm text-on-surface font-bold">
                Campus Security &amp; Helpdesk Directory
              </h3>
              <p className="font-body-sm text-on-surface-variant">
                Lost sensitive ID cards, bank cards, or vehicles? Connect immediately with campus
                security staff.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full md:w-auto tabular-nums">
              <button
                type="button"
                onClick={() => onOpenInfoModal('Security Desk Gate 1 & Gate 2')}
                className="p-3.5 rounded-xl bg-surface-container-low hover:bg-surface-container transition-colors flex items-center gap-3 text-left cursor-pointer"
              >
                <span className="material-symbols-outlined text-primary text-[22px]">
                  local_police
                </span>
                <div>
                  <span className="font-label-sm text-on-surface-variant block">
                    Security Gate 1 &amp; 2
                  </span>
                  <strong className="font-title-md text-on-surface whitespace-nowrap">
                    Ext: 3001 / 3002
                  </strong>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onOpenInfoModal('Central Library Desk')}
                className="p-3.5 rounded-xl bg-surface-container-low hover:bg-surface-container transition-colors flex items-center gap-3 text-left cursor-pointer"
              >
                <span className="material-symbols-outlined text-primary text-[22px]">
                  local_library
                </span>
                <div>
                  <span className="font-label-sm text-on-surface-variant block">
                    Central Library Desk
                  </span>
                  <strong className="font-title-md text-on-surface whitespace-nowrap">
                    Ext: 3200
                  </strong>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onOpenInfoModal('Dean of Student Welfare (DSW)')}
                className="p-3.5 rounded-xl bg-surface-container-low hover:bg-surface-container transition-colors flex items-center gap-3 text-left cursor-pointer"
              >
                <span className="material-symbols-outlined text-primary text-[22px]">
                  account_balance
                </span>
                <div>
                  <span className="font-label-sm text-on-surface-variant block">DSW Office</span>
                  <strong className="font-title-md text-on-surface whitespace-nowrap">
                    Ext: 3105
                  </strong>
                </div>
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
