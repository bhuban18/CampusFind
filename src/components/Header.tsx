import React, { useEffect, useRef, useState } from 'react';
import { BRAND_LOGO_URL } from '../data/mockData';
import { PageRoute, UserAccount } from '../types';
import { ResilientImage } from './ResilientImage';

interface HeaderProps {
  currentRoute: PageRoute;
  onNavigate: (route: PageRoute) => void;
  currentUser: UserAccount | null;
  unreadNotifications: number;
  onOpenAuth: (initialTab?: 'login' | 'register') => void;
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
  const reportMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!reportMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (reportMenuRef.current && !reportMenuRef.current.contains(event.target as Node)) {
        setReportMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    return () => document.removeEventListener('pointerdown', handlePointerDown);
  }, [reportMenuOpen]);

  const navItems: { label: string; route: PageRoute; icon: string }[] = [
    { label: 'Home', route: 'home', icon: 'home' },
    { label: 'Lost Items', route: 'lost-items', icon: 'search_off' },
    { label: 'Found Items', route: 'found-items', icon: 'inventory_2' },
    { label: 'How It Works', route: 'how-it-works', icon: 'help_outline' },
    { label: 'AI Matches', route: 'ai-matches', icon: 'auto_awesome' },
    { label: 'Dashboard', route: 'dashboard', icon: 'dashboard' },
    ...(currentUser?.role === 'admin' || currentUser?.role === 'super_admin'
      ? [{ label: 'Admin', route: 'admin' as PageRoute, icon: 'admin_panel_settings' }]
      : []),
  ];

  const handleNav = (route: PageRoute) => {
    setMobileMenuOpen(false);
    setReportMenuOpen(false);
    onNavigate(route);
  };

  return (
    <header className="fixed top-0 left-0 right-0 z-50 bg-surface/95 backdrop-blur-xl shadow-[0_1px_8px_rgba(19,78,63,0.06)]">
      {/* Top Official Utility Bar */}
      <div className="bg-surface-container-low py-1 px-margin-mobile sm:px-margin">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-2 font-label-sm text-on-surface-variant">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="material-symbols-outlined text-secondary text-[14px] shrink-0">
              verified
            </span>
            <span className="truncate text-[11px] sm:text-xs">
              Official Student Portal • Tezpur University (TU), Napaam, Assam
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-space-md shrink-0">
            <span className="flex items-center gap-1 whitespace-nowrap">
              <span className="w-1.5 h-1.5 rounded-full bg-secondary"></span>
              @tezu.ac.in Verified Access
            </span>
            <span className="whitespace-nowrap">Helpline: 03712-267008</span>
          </div>
        </div>
      </div>

      {/* Main Navigation Row */}
      <div className="h-16 sm:h-20 max-w-7xl mx-auto px-3 sm:px-margin flex items-center justify-between gap-2 sm:gap-3 xl:gap-space-md">
        <div className="flex items-center gap-3 xl:gap-space-lg min-w-0">
          <button
            type="button"
            onClick={() => handleNav('home')}
            className="flex items-center gap-2 sm:gap-space-sm text-left cursor-pointer shrink-0 min-h-[44px]"
          >
            <div className="h-8 w-8 flex items-center justify-center overflow-hidden rounded-lg shrink-0">
              <ResilientImage
                src={BRAND_LOGO_URL}
                alt="CampusFind Logo"
                className="h-8 w-auto object-contain"
                fallbackIcon="school"
              />
            </div>
            <div className="flex flex-col min-w-0">
              <span className="text-[17px] sm:font-headline-sm text-primary leading-tight font-bold tracking-tight whitespace-nowrap">
                CampusFind
              </span>
              <span className="text-[10px] sm:font-label-sm text-on-surface-variant whitespace-nowrap">
                Tezpur University
              </span>
            </div>
          </button>

          <nav className="hidden lg:flex items-center gap-3 xl:gap-5 min-w-0">
            {navItems.map((item) => {
              const isActive = currentRoute === item.route;
              return (
                <button
                  key={item.route}
                  type="button"
                  onClick={() => handleNav(item.route)}
                  aria-current={isActive ? 'page' : undefined}
                  className={`transition-colors whitespace-nowrap shrink-0 cursor-pointer text-[13px] xl:text-[15px] ${
                    isActive
                      ? 'text-primary font-bold'
                      : 'text-on-surface-variant hover:text-on-surface font-medium'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2.5 xl:gap-space-md shrink-0">
          <button
            type="button"
            onClick={() => onOpenAuth('login')}
            className="hidden md:inline-flex items-center gap-1.5 text-[13px] xl:font-label-lg text-on-surface-variant hover:text-on-surface transition-colors whitespace-nowrap cursor-pointer min-h-[40px] max-w-[140px] xl:max-w-none"
            title="Sign In or Register (@tezu.ac.in)"
          >
            {currentUser ? (
              <>
                <span className="truncate font-semibold">{currentUser.name.split(' ')[0]}</span>
                <span className="hidden xl:inline-block font-label-sm px-2 py-0.5 rounded-full bg-surface-container text-primary">
                  {currentUser.role === 'super_admin'
                    ? 'Super Admin'
                    : currentUser.role === 'admin'
                    ? 'Admin'
                    : currentUser.rollNo}
                </span>
              </>
            ) : (
              <>
                <span className="hidden lg:inline xl:hidden text-primary font-semibold">
                  Sign In
                </span>
                <span className="inline lg:hidden xl:inline text-primary font-semibold">
                  Sign In / Register
                </span>
              </>
            )}
          </button>

          {/* Report Dropdown */}
          <div className="relative" ref={reportMenuRef}>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setReportMenuOpen((prev) => !prev);
              }}
              aria-expanded={reportMenuOpen}
              className="bg-primary-container text-on-primary hover:bg-primary transition-all px-2.5 sm:px-4 lg:px-3 xl:px-space-lg py-2 sm:py-space-sm rounded-xl font-label-md xl:font-label-lg flex items-center gap-1 shadow-[0_4px_20px_-2px_rgba(19,78,63,0.12)] whitespace-nowrap cursor-pointer min-h-[40px]"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">add</span>
              <span className="sm:hidden lg:inline xl:hidden text-xs font-semibold">Report</span>
              <span className="hidden sm:inline lg:hidden xl:inline">Report an Item</span>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">expand_more</span>
            </button>
            <div
              className={`absolute right-0 mt-2 w-52 bg-surface-container-lowest rounded-xl shadow-[0_12px_32px_-4px_rgba(19,78,63,0.15)] py-space-xs transition-all z-50 border border-outline-variant/20 ${
                reportMenuOpen
                  ? 'opacity-100 visible translate-y-0'
                  : 'opacity-0 invisible -translate-y-1 pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => handleNav('report-lost')}
                className="w-full text-left flex items-center gap-space-sm px-space-md py-2.5 font-body-sm text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer min-h-[44px]"
              >
                <span className="material-symbols-outlined text-secondary text-[18px]">
                  search_off
                </span>
                <span>Report Lost Item</span>
              </button>
              <button
                type="button"
                onClick={() => handleNav('report-found')}
                className="w-full text-left flex items-center gap-space-sm px-space-md py-2.5 font-body-sm text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer min-h-[44px]"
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
            aria-label="Open Student Dashboard"
            className="relative w-10 h-10 rounded-full bg-primary hover:bg-primary-container transition-colors flex items-center justify-center cursor-pointer shrink-0"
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
            onClick={() => {
              setReportMenuOpen(false);
              setMobileMenuOpen((prev) => !prev);
            }}
            aria-expanded={mobileMenuOpen}
            className="lg:hidden min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container-low cursor-pointer"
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
        <div className="lg:hidden bg-surface-container-lowest border-t border-outline-variant/30 px-4 py-4 shadow-xl max-h-[calc(100dvh-5.75rem)] overflow-y-auto space-y-3">
          <nav aria-label="Mobile navigation" className="space-y-1">
            {navItems.map((item) => (
              <button
                key={item.route}
                type="button"
                onClick={() => handleNav(item.route)}
                className={`w-full text-left px-3.5 py-2.5 min-h-[44px] rounded-xl font-label-lg transition-colors cursor-pointer flex items-center gap-3 ${
                  currentRoute === item.route
                    ? 'bg-primary-container text-on-primary font-semibold'
                    : 'text-on-surface-variant hover:bg-surface-container-low'
                }`}
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
              </button>
            ))}
          </nav>

          <div className="pt-3 border-t border-outline-variant/30 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleNav('report-lost')}
              className="px-3 py-2.5 min-h-[44px] rounded-xl bg-tertiary-container text-on-tertiary font-label-md font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">search_off</span>
              <span>Report Lost</span>
            </button>
            <button
              type="button"
              onClick={() => handleNav('report-found')}
              className="px-3 py-2.5 min-h-[44px] rounded-xl bg-surface-container text-primary font-label-md font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">inventory_2</span>
              <span>Report Found</span>
            </button>
          </div>

          <div className="pt-3 border-t border-outline-variant/30">
            {currentUser ? (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('login');
                }}
                className="w-full px-3.5 py-2.5 min-h-[44px] rounded-xl bg-surface-container-low text-primary font-label-md font-semibold flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="truncate">
                  {currentUser.name} (
                  {currentUser.role === 'super_admin'
                    ? 'Super Admin'
                    : currentUser.role === 'admin'
                    ? 'Admin'
                    : currentUser.rollNo}
                  )
                </span>
                <span className="text-xs underline shrink-0">Account</span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuth('login');
                  }}
                  className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-primary text-on-primary font-label-md font-semibold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">login</span>
                  <span>Login</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenAuth('register');
                  }}
                  className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-secondary-container text-on-secondary-container font-label-md font-semibold cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">person_add</span>
                  <span>Register</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
};
