import React, { useState } from 'react';
import { BRAND_LOGO_URL } from '../data/mockData';
import { PageRoute, UserAccount } from '../types';
import { ResilientImage } from './ResilientImage';

interface HeaderProps {
  currentRoute: PageRoute;
  onNavigate: (route: PageRoute) => void;
  currentUser: UserAccount | null;
  unreadNotifications: number;
  onOpenAuth: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  currentRoute,
  onNavigate,
  currentUser,
  unreadNotifications,
  onOpenAuth,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [reportMenuOpen, setReportMenuOpen] = useState(false);

  const navItems: { label: string; route: PageRoute }[] = [
    { label: 'Home', route: 'home' },
    { label: 'Lost Items', route: 'lost-items' },
    { label: 'Found Items', route: 'found-items' },
    { label: 'How It Works', route: 'how-it-works' },
    { label: 'AI Matches', route: 'ai-matches' },
    { label: 'Dashboard', route: 'dashboard' },
    ...(currentUser?.role === 'admin' ? [{ label: 'Admin', route: 'admin' as PageRoute }] : []),
  ];

  const handleNav = (route: PageRoute) => {
    setMobileMenuOpen(false);
    setReportMenuOpen(false);
    onNavigate(route);
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-surface/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(19,78,63,0.06)]">
      {/* Top Official Utility Bar */}
      <div className="bg-surface-container-low py-1 px-margin-mobile sm:px-margin">
        <div className="max-w-7xl mx-auto flex items-center justify-between font-label-sm text-on-surface-variant">
          <div className="flex items-center gap-space-xs truncate">
            <span className="material-symbols-outlined text-secondary text-[14px] shrink-0">
              verified
            </span>
            <span className="truncate">
              Official Student Portal • Tezpur University (TU), Napaam, Tezpur, Assam 784028
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-space-md shrink-0">
            <span className="flex items-center gap-1 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-secondary"></span>
              Prototype Demo Mode
            </span>
            <span className="whitespace-nowrap">Helpline: 03712-267008</span>
          </div>
        </div>
      </div>

      {/* Main Navigation Row */}
      <div className="h-20 max-w-7xl mx-auto px-margin-mobile sm:px-margin flex items-center justify-between gap-space-md">
        <div className="flex items-center gap-space-lg">
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="flex items-center gap-space-sm text-left cursor-pointer shrink-0"
          >
            <div className="h-8 w-8 flex items-center justify-center overflow-hidden rounded-lg">
              <ResilientImage
                src={BRAND_LOGO_URL}
                alt="CampusFind Logo"
                className="h-8 w-auto object-contain"
                fallbackIcon="school"
              />
            </div>
            <div className="flex flex-col">
              <span className="font-headline-sm text-primary leading-tight font-bold tracking-tight whitespace-nowrap">
                CampusFind
              </span>
              <span className="font-label-sm text-on-surface-variant whitespace-nowrap">
                Tezpur University
              </span>
            </div>
          </button>

          <nav className="hidden lg:flex items-center gap-5">
            {navItems.map((item) => {
              const isActive = currentRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleNav(item.route)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive
                      ? 'text-primary font-title-md font-bold'
                      : 'font-body-md text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-space-sm sm:gap-space-md shrink-0">
          <button
            type="button"
            onClick={onOpenAuth}
            className="hidden sm:inline-flex items-center gap-1.5 font-label-lg text-on-surface-variant hover:text-on-surface transition-colors whitespace-nowrap cursor-pointer"
            title="Sign In or Switch Verified @tezu.ac.in User"
          >
            {currentUser ? (
              <>
                <span>{currentUser.name.split(' ')[0]}</span>
                <span className="font-label-sm px-2 py-0.5 rounded-full bg-surface-container text-primary">
                  {currentUser.role === 'admin' ? 'Admin' : currentUser.rollNo}
                </span>
              </>
            ) : (
              <span className="text-primary font-semibold">Sign In / Register</span>
            )}
          </button>

          {/* Report Dropdown */}
          <div
            className="relative"
            onMouseEnter={() => setReportMenuOpen(true)}
            onMouseLeave={() => setReportMenuOpen(false)}
          >
            <button
              type="button"
              onClick={() => setReportMenuOpen((prev) => !prev)}
              className="bg-primary-container text-on-primary hover:bg-primary transition-all px-4 sm:px-space-lg py-space-sm rounded-xl font-label-lg flex items-center gap-space-xs shadow-[0_4px_20px_-2px_rgba(19,78,63,0.12)] whitespace-nowrap cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]">add</span>
              <span>Report an Item</span>
              <span className="material-symbols-outlined text-[16px]">expand_more</span>
            </button>
            <div
              className={`absolute right-0 mt-2 w-52 bg-surface-container-lowest rounded-xl shadow-[0_12px_32px_-4px_rgba(19,78,63,0.15)] py-space-xs transition-all z-50 border border-outline-variant/20 ${
                reportMenuOpen
                  ? 'opacity-100 visible translate-y-0'
                  : 'opacity-0 invisible -translate-y-1'
              }`}
            >
              <button
                type="button"
                onClick={() => handleNav('report-lost')}
                className="w-full text-left flex items-center gap-space-sm px-space-md py-space-sm font-body-sm text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-secondary text-[18px]">
                  search_off
                </span>
                <span>Report Lost Item</span>
              </button>
              <button
                type="button"
                onClick={() => handleNav('report-found')}
                className="w-full text-left flex items-center gap-space-sm px-space-md py-space-sm font-body-sm text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-primary text-[18px]">
                  inventory_2
                </span>
                <span>Report Found Item</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => handleNav('dashboard')}
            title="Open Student Dashboard"
            className="relative w-9 h-9 rounded-full bg-primary hover:bg-primary-container transition-colors flex items-center justify-center cursor-pointer shrink-0"
          >
            <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
            {unreadNotifications > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-tertiary-container text-on-tertiary font-label-sm text-[10px] flex items-center justify-center font-bold">
                {unreadNotifications}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="lg:hidden p-2 rounded-lg text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
            aria-label="Toggle navigation menu"
          >
            <span className="material-symbols-outlined text-[24px]">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="lg:hidden bg-surface-container-lowest border-t border-outline-variant/30 px-margin-mobile py-4 shadow-lg space-y-2">
          {navItems.map((item) => (
            <button
              key={item.route}
              type="button"
              onClick={() => handleNav(item.route)}
              className={`w-full text-left px-3 py-2.5 rounded-xl font-label-lg transition-colors cursor-pointer ${
                currentRoute === item.route
                  ? 'bg-primary-container text-on-primary'
                  : 'text-on-surface-variant hover:bg-surface-container-low'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 border-t border-outline-variant/30 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenAuth();
              }}
              className="px-3 py-2 rounded-xl bg-surface-container-low text-primary font-label-md cursor-pointer"
            >
              {currentUser ? `Account: ${currentUser.name}` : 'Sign In (@tezu.ac.in)'}
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
