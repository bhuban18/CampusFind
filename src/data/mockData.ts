import {
  CampusItem,
  ContactRequest,
  MatchNotification,
  PersistedAppState,
  PotentialMatchPair,
} from '../types';

export const BRAND_LOGO_URL =
  'https://lh3.googleusercontent.com/aida/ALJJyrD3QCVU0lpAKF8ebv8ld5KbcCqZEmRrdAcRL09HyQDXqI7PfeuU5dZWdFvBNcZM_Z8Jh_S6zd10n-1ocjM0NOcjXSpT0a4HSsDAPaPL6la8BMYQ39pcvs-tN31VgsmLKoAOoxhQ15IfA6A7qXWkhV0x4ZBhz3IEVMHQMR_TvxnpuNjDGE6O5gGxrsjoKF-ZTaCPFycNNFVdM0R71wpmBFh9vRW3rGI7upI_GnRQYxv2';

export const HERO_CAMPUS_IMAGE_URL =
  'https://lh3.googleusercontent.com/aida-public/AB6AXuBXbKMgsOhWajHEOWhruKEgvWbPZk92qGsnKjy5OhFjuqv0SmwzGX90w5m22FTLrBVrkr0UIZwTSxRsOCTjiczMOr1636K6wNXeqYBs0Ddgnbyh8HV5vyarLW3S5JWYFbN6hk5oUHEL-LnRb7HjQ9XjjVSukthPHMrgvFxI7wCjl9nCcWaBEHwpFHTDrxBAqemtSpqEcUs5931RV0CdWP__QaRhpMh5VRgAogpSSyk';

export const INITIAL_ITEMS: CampusItem[] = [];

export const INITIAL_MATCHES: PotentialMatchPair[] = [];

export const INITIAL_NOTIFICATIONS: MatchNotification[] = [];

export const INITIAL_CONTACT_REQUESTS: ContactRequest[] = [];

export const INITIAL_STATE: PersistedAppState = {
  items: INITIAL_ITEMS,
  matches: INITIAL_MATCHES,
  notifications: INITIAL_NOTIFICATIONS,
  contactRequests: INITIAL_CONTACT_REQUESTS,
  users: [],
  currentUserId: '',
};
