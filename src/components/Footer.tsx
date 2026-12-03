import React from 'react';
import { BRAND_LOGO_URL } from '../data/mockData';
import { PageRoute } from '../types';
import { ResilientImage } from './ResilientImage';

interface FooterProps {
  onNavigate: (route: PageRoute) => void;
  onOpenInfoModal: (topic: string) => void;
}

export const Footer: React.FC<FooterProps> = ({ onNavigate, onOpenInfoModal }) => {
  return (
    <footer className="w-full bg-surface-container-low text-on-surface-variant mt-auto">
      <div className="max-w-7xl mx-auto px-margin-mobile sm:px-margin py-10 sm:py-space-xl grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-8 lg:gap-space-xl">
        <div className="sm:col-span-2 space-y-space-md">
          <div className="flex items-center gap-space-sm">
            <div className="h-8 w-8 flex items-center justify-center shrink-0">
              <ResilientImage
                src={BRAND_LOGO_URL}
                alt="CampusFind Logo"
                className="h-8 w-auto object-contain"
                fallbackIcon="school"
              />
            </div>
            <span className="font-headline-sm text-primary font-bold">CampusFind</span>
          </div>
          <p className="font-body-md text-on-surface-variant max-w-sm">
            Dedicated AI-powered campus recovery initiative built by and for the students,
            faculty, and staff of Tezpur University. Enhancing community stewardship and
            reunification across campus departments.
          </p>
          <div className="flex items-center gap-space-sm font-label-sm text-secondary">
            <span className="material-symbols-outlined text-[16px] shrink-0">school</span>
            <span>Napaam, Tezpur, Sonitpur, Assam 784028</span>
          </div>
        </div>

        <div className="space-y-space-sm">
          <span className="font-title-md text-on-surface block font-semibold">Explore</span>
          <ul className="space-y-1.5 font-body-sm">
            <li>
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Home
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('lost-items')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Lost Items Directory
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('found-items')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Found Items Directory
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onNavigate('ai-matches')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                AI Image Matcher
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Safety Guidelines')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Safety Guidelines
              </button>
            </li>
          </ul>
        </div>

        <div className="space-y-space-sm">
          <span className="font-title-md text-on-surface block font-semibold">
            Tezpur University
          </span>
          <ul className="space-y-1.5 font-body-sm">
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Central Library Desk')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Central Library
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Dean of Student Welfare (DSW)')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Dean of Student Welfare (DSW)
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal("Proctor's Office")}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Proctor&apos;s Office
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Security Desk Gate 1 & Gate 2')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Security Desk Gate 1 &amp; Gate 2
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Campus Map & Handover Zones')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Campus Map
              </button>
            </li>
          </ul>
        </div>

        <div className="space-y-space-sm">
          <span className="font-title-md text-on-surface block font-semibold">
            Legal &amp; Contact
          </span>
          <ul className="space-y-1.5 font-body-sm">
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Privacy Policy')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Privacy Policy
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Terms of Service')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Terms of Service
              </button>
            </li>
            <li>
              <button
                type="button"
                onClick={() => onOpenInfoModal('Report Abuse')}
                className="py-1 hover:text-primary transition-colors cursor-pointer text-left"
              >
                Report Abuse
              </button>
            </li>
            <li className="pt-space-xs">
              <a
                href="mailto:lostfound@tezu.ac.in"
                className="text-secondary font-label-md hover:underline inline-flex items-center gap-1 break-all py-1"
              >
                <span className="material-symbols-outlined text-[14px] shrink-0">mail</span>
                lostfound@tezu.ac.in
              </a>
            </li>
          </ul>
        </div>
      </div>

      <div className="bg-surface-container py-space-md px-margin-mobile sm:px-margin">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-space-sm font-label-sm text-on-surface-variant text-center md:text-left">
          <p>
            © 2025 CampusFind — Made with care for the Tezpur University Community. All handovers
            supervised via campus designated safety zones.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-space-md shrink-0">
            <span className="flex items-center gap-1">
              <span className="material-symbols-outlined text-[14px] text-secondary">shield</span>
              Safe Exchange Protocol
            </span>
            <span>Assam, India</span>
          </div>
        </div>
      </div>
    </footer>
  );
};
