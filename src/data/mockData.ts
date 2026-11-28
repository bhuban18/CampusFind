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

export const SAMPLE_IMAGES = {
  calculatorLost:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuBW7lwTuBSATcWLV235u4yJbuEv6ZEXKLypx1gQune9jT9I4SaaPriiqgEWasEkIt8YVMn6EEJYooBiSLk5eJj9_Y2nzdi_vf0pjeHeN7fAd18MpA6qHfTTMyj9rS14lzoZcRIS-fb1GxvGjq0XrdkB9dUZ3jBtMaIfBzTaEVDqnC50CNEFhH36CfLxaXuPBeI5jY8MSiF3A7ggqkKSE8jontaZpWS0ocGE9zo8-GA',
  calculatorLostReview:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuB0skFkbInYloRKAKS0OSkfEhiB0dt9wYW_qqyqOrRDF_hpvZU9SUGpJR9LNEeo7D3wLVZTnyi2oJmeeWYlS7AeaRKUpQBBglnXtFdNMClNCraWfLMFkwLr8TQilq3NwPXyMOWHgAHAPjsOHc4CN973nUdWFPWmXg3ThkD3bs2VE0VgQ7nxwsYNqroeBcU6n2c3i_T6qRpqfCEsbSBqhtt0-VJVB1m9hkY4Dzo1bl8',
  calculatorFoundReview:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuC7EqPfwjRU6-G_fZaTrr_gOYsuEOL3Vx-7sFPl6ZqiuJocYYhn7_d0WLtaXBPoeGxIUWisHq6QNJJ3x3LyS4sCVMai9l5Q-qmhvoJeYE_D_suIDzXbspEIL8GCWeF4--E9CbLYOU69dvsuUnVs07fxkcreK0qVHJeldBNYH0yBbFAaC9Ris7slxW2TT10kLvfXZ0ujbm9bOLf6hObslthQXZipJNsOkeQFi9Ky6OE',
  backpack:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuA2XVSLJjQ-QTfVdYmGwsRMnalSnD6MTwrBiuGa_BjAif_tyj0Q_MorgW4cqHzolCPkzMphOcOB_kuuY4Xy0O9fk4qu2qBKcUs6JV-3oHfNfOwlWVQmCKvL4yDSZ-Vw2Ff70mj8UIhrNIVQYZNeGhPHgerIQUuGdXduRTRojLJvLAVCVrIGlPPIoJmcyfRUMNCx2cloBymLhJLhNanTQMi53abvlKaSzpm9HaPFW5M',
  studentIdCard:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuBaoewqWtJiLu_G74OmR-9glX-4R0LYVNX4hkEIjSLvIXuhoIHpnuG1koJY9IEMHtFfcACieJKgfF1eHRXlmv0MJ9lwfmxpYy_PG7CcztlkhKWpAekOFlodbp1IwKKLhbP7BXQSXrnUDbS2STzcaFQBw7KE8eFTjXmOe_HE60AOuSHEbr7zFJDTwN8VAWh0voIKb6cBQy1_i-MiAdVJoP3xjf807iUsd_8JoKv77fk',
  silverBottle:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuCLxLc3wLl5msnKHZLcowgzSX1vyf7v732Fn3qQjTwJQ5cV5rHnHrGfLAmSEkV6jkmR1GNcjKPc6a1IeycBOxw4aVS_DYd0Cbx0cD-bNmbxEn1ufd2ubZeBIAx1jWMT_DKqjiVYg41irfQevf9fn0007PSiiqEmczynHKZkWDuDk6RHD6OHHH6LrtQFq6cmRuiT6qvWwwL6spf1uzPKSI51OaCZ4HXhSF3wXr9qNBE',
  redBottle:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuBA0DrJJWXf_adrClBgFQ3X4W8hTPraYkIHKcZjVgGdMOTVuGfLdsX327jZoU6mH5GudgFlivj6-8JsN0SSxfz36bCNQRn5Xdezsi4T3LYc2AWoyW4P2TUnQj3Fl2v6kMTE7U0hHyAcOPRaSfx6z05oqAvW_tll6x4p7evs4VWDBYN2r872D4OGeqqztudOYUzNljWtn_LD9rZjeymyoOmjA_DvKDy1Cyk74gkO35o',
  wirelessMouse:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuDWfYT0eXIGBRSwWxc2giiiwH839NCb7LoomWsXURHe0pqA-WI0yiyAoSbLtsbooNZQA-URnmAwsUga9CmwvZbp3DD2gJoxb7sgpro0LDSDRpIut3I46M8_HxOguTohT0H91dWYVs8u6O6PkIpTA4G_H8KfFZK8ISk1tqQcI1MAM403qiL-oy-yvFW9ilhhk5vEMUU7nwFpaGFCWQ_KsbVl2GlYkQYcuYb-tUntru0',
  notebookFolder:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuB-8A9vJC5a9lmuKIek77uWwMQaFAZptAwcNFfEqqxJFvGDKisNTJD6j-XVyIwKy09FKXv7VQx8S3EoxCjZssKhOi-As15HW29noxNf3wULs7rPJKiZT_t2Oqu_qw_44s4UA4Lzt_YUqgcGAtu2NT03mr0vfJwbEmew8uC_mRmG4pDghfAeA0Ra_NJWKWkGdhSy79y4sfxndUx2eagSeozZ7mXBvetOoqTFs_bdl14',
  rfidCard:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuA2FcrPNgeIssKbsQ2ZM6fVZuC_HIRnHL_RWIJ0uGHlAvNFGib5S1dSVvflhF8lX5C2VTdTDyZl0Vr-q61dN5wGJnSt_OnU2d0NNR4H7UNtYsZ6MWR70BaeH6j_bUruK3AjUOX1xbuLTvhFqANRL8z6MSzt5EfkswOXgWMky4O_uPlsnKF6-OQUWcWcm64fKSHF-pN9RI1zTEc5_Rn0t9ZGFHY9zI7okBOikN3CFFo',
  usbHub:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuAg30A7JSrOowkRLpGXFjii6oGSBQtc2FV8YyavKy7zpSLI8lohQE5Bxoch8XVI9K6Hs-IiuSzRjnYqSlqVq5Q1wSzUd340jY0YvsWKtjK27no2KEvn0b511qdoROpZqMMkwswEGgDih7c-o7U8mxho5g-Km6F9seLMiXvJVDDFINe1u2UmkHf8BuALiC4XutPKa-X9lExqL1K-U-EZPkltOwQvRZNXx8l4uRG2wm4',
  chargerSample:
    'https://lh3.googleusercontent.com/aida-public/AB6AXuBTRw_BuIVdcgd-KXu3_Onf37V5PnHs5zRje3AARwICYJxLJyobpdfv5mIWi3ymFdfzJHtqv-RqXf2-BsKoeCHHyFDEr_2xzFAzPDZFpYglhcnukmu2JcseSiiMPyyGdlkK6Y6NYNn9IB-vE65l2pBOws85_1JEUbMR1AxFCclTTrMJTyunvlXuZkRroFmxittBjn8OIkZkK8NmYzIICegMRjlgOpGAabr-KLM4GME',
  blueBottle: '/src/assets/images/sample_blue_bottle_1795862918448.jpg',
  umbrella: '/src/assets/images/sample_umbrella_1795862919154.jpg',
  usbDrive: '/src/assets/images/sample_usb_drive_1795862917643.jpg',
  keys: '/src/assets/images/sample_keys_1795862919895.jpg',
};

export const INITIAL_ITEMS: CampusItem[] = [
  // Sample Lost Items
  {
    id: 'lost-casio-1',
    refCode: '#LS-9014',
    type: 'lost',
    title: 'Casio FX-991CW Scientific Calculator (Black)',
    category: 'Electronics',
    location: 'Central Library',
    subLocation: '2nd Floor Reading Room',
    dateISO: '2026-11-28',
    dateLabel: 'Today, 11:30 AM',
    reportedDate: 'Nov 28, 2026',
    description:
      'Black scientific calculator left on desk table #14 near south window bays. Faint white scuff near solar strip and initials RB engraved on battery cover.',
    imageUrl: SAMPLE_IMAGES.calculatorLostReview,
    status: 'Potential Match',
    reporterId: 'user-borgohain',
    reporterName: 'R. Borgohain',
    reporterMeta: 'Roll #CSB21042',
    matchId: 'TU-8841',
    matchScore: 89,
    isDemoSample: true,
  },
  {
    id: 'lost-backpack-2',
    refCode: '#LS-9009',
    type: 'lost',
    title: 'Black & Navy Wildcraft Backpack',
    category: 'Bags',
    location: 'Academic Complex',
    subLocation: 'Council Hall',
    dateISO: '2026-11-27',
    dateLabel: 'Yesterday, 4:45 PM',
    reportedDate: 'Nov 27, 2026',
    description:
      'Contains physics assignment notebooks, steel flask, and a pair of wired earphones in front zip pouch.',
    imageUrl: SAMPLE_IMAGES.backpack,
    status: 'Active',
    reporterId: 'user-kalita',
    reporterName: 'D. Kalita',
    reporterMeta: 'Roll #PHB23011',
    isDemoSample: true,
  },
  {
    id: 'lost-notebook-3',
    refCode: '#LS-9004',
    type: 'lost',
    title: 'Spiral Engineering Student Notebook & Folder',
    category: 'Books & Stationery',
    location: 'Students Activity Centre',
    subLocation: 'Food Court Seating',
    dateISO: '2026-11-26',
    dateLabel: '2 days ago',
    reportedDate: 'Nov 26, 2026',
    description:
      'Spiral-bound student notebook with handwritten Thermodynamics diagrams inside a green polypropylene folder.',
    imageUrl: SAMPLE_IMAGES.notebookFolder,
    status: 'Potential Match',
    reporterId: 'user-ananya',
    reporterName: 'Ananya Sharma',
    reporterMeta: 'Roll #CSB22018',
    matchId: 'TU-8843',
    matchScore: 86,
    isDemoSample: true,
  },
  {
    id: 'lost-umbrella-4',
    refCode: '#LS-8998',
    type: 'lost',
    title: 'Compact Black Folding Umbrella',
    category: 'Accessories',
    location: 'School of Sciences',
    subLocation: 'Physics Lecture Hall 2',
    dateISO: '2026-11-25',
    dateLabel: '3 days ago',
    reportedDate: 'Nov 25, 2026',
    description:
      'Matte black handle compact umbrella left under bench row 4 after morning optics class.',
    imageUrl: SAMPLE_IMAGES.umbrella,
    status: 'Active',
    reporterId: 'user-ananya',
    reporterName: 'Ananya Sharma',
    reporterMeta: 'Roll #CSB22018',
    isDemoSample: true,
  },
  {
    id: 'lost-usb-5',
    refCode: '#LS-8992',
    type: 'lost',
    title: 'Brushed Silver 64GB USB Flash Drive',
    category: 'Electronics',
    location: 'Dept. of CSE',
    subLocation: 'Lab 3, Workstation 22',
    dateISO: '2026-11-24',
    dateLabel: '4 days ago',
    reportedDate: 'Nov 24, 2026',
    description:
      'Silver and black metal USB drive containing DBMS project backup. Has a small lanyard loop at the end.',
    imageUrl: SAMPLE_IMAGES.usbDrive,
    status: 'Active',
    reporterId: 'user-pranjal',
    reporterName: 'Pranjal Baruah',
    reporterMeta: 'Roll #EEB21014',
    isDemoSample: true,
  },

  // Sample Found Items
  {
    id: 'found-casio-1',
    refCode: '#FD-4289',
    type: 'found',
    title: 'Casio Scientific Calculator (Black)',
    category: 'Electronics',
    location: 'Central Library',
    subLocation: 'Stack Area B / Table 14',
    dateISO: '2026-11-28',
    dateLabel: 'Today, 1:45 PM',
    reportedDate: 'Nov 28, 2026',
    description:
      'Black Casio FX calculator found tucked beside reference magazines on a study desk. Clean condition, slide cover intact. Handed over to Central Library reserve counter custodian.',
    imageUrl: SAMPLE_IMAGES.calculatorFoundReview,
    status: 'Potential Match',
    reporterId: 'user-saikia',
    reporterName: 'S. Saikia',
    reporterMeta: 'Staff, Library Desk',
    matchId: 'TU-8841',
    matchScore: 89,
    views: 24,
    isDemoSample: true,
  },
  {
    id: 'found-bluebottle-2',
    refCode: '#FD-4292',
    type: 'found',
    title: 'Blue Insulated Water Bottle (1L)',
    category: 'Accessories',
    location: 'KBR Auditorium',
    subLocation: 'Main Lawn Wooden Bench',
    dateISO: '2026-11-28',
    dateLabel: 'Today, 2:15 PM',
    reportedDate: 'Nov 28, 2026',
    description:
      'Matte cobalt blue stainless steel insulated bottle with black screw loop cap found on lawn bench outside KBR.',
    imageUrl: SAMPLE_IMAGES.blueBottle,
    status: 'Active',
    reporterId: 'user-pranjal',
    reporterName: 'Pranjal Baruah',
    reporterMeta: 'Roll #EEB21014',
    views: 19,
    isDemoSample: true,
  },
  {
    id: 'found-keys-3',
    refCode: '#FD-4285',
    type: 'found',
    title: 'Set of Hostel Room Keys on Green Lanyard',
    category: 'Keys',
    location: 'Central Library',
    subLocation: 'Ground Floor Reference Table',
    dateISO: '2026-11-27',
    dateLabel: 'Yesterday, 6:10 PM',
    reportedDate: 'Nov 27, 2026',
    description:
      'Two brass room keys (#204/#205) and one small silver padlock key attached to a dark green fabric lanyard.',
    imageUrl: SAMPLE_IMAGES.keys,
    status: 'Active',
    reporterId: 'user-ananya',
    reporterName: 'Ananya Sharma',
    reporterMeta: 'Roll #CSB22018',
    views: 14,
    isDemoSample: true,
  },
  {
    id: 'found-folder-4',
    refCode: '#FD-4271',
    type: 'found',
    title: 'Green Engineering Notebook Folder',
    category: 'Books & Stationery',
    location: 'Students Activity Centre',
    subLocation: 'Food Court Table',
    dateISO: '2026-11-26',
    dateLabel: '2 days ago',
    reportedDate: 'Nov 26, 2026',
    description:
      'Spiral engineering notebook with Thermodynamics sketches inside a translucent green folder. Held by finder for verification.',
    imageUrl: SAMPLE_IMAGES.notebookFolder,
    status: 'Potential Match',
    reporterId: 'user-pranjal',
    reporterName: 'Pranjal Baruah',
    reporterMeta: 'Roll #EEB21014',
    matchId: 'TU-8843',
    matchScore: 86,
    views: 11,
    isDemoSample: true,
  },
  {
    id: 'found-id-5',
    refCode: '#FD-4260',
    type: 'found',
    title: 'TU Student ID Smart Card & Brass Key',
    category: 'ID Cards',
    location: 'Main Security Gate 1',
    subLocation: 'Gate 1 Bus Bay',
    dateISO: '2026-11-25',
    dateLabel: '3 days ago',
    reportedDate: 'Nov 25, 2026',
    description:
      'University student ID smart card in clear sleeve with green lanyard strap found near Gate 1 shuttle bay.',
    imageUrl: SAMPLE_IMAGES.studentIdCard,
    status: 'Active',
    reporterId: 'user-saikia',
    reporterName: 'S. Saikia',
    reporterMeta: 'Security Custody Desk',
    views: 31,
    isDemoSample: true,
  },

  // Returned Sample Item
  {
    id: 'ret-clicker-1',
    refCode: '#RT-712',
    type: 'lost',
    title: 'Logitech Wireless Presenter Clicker',
    category: 'Electronics',
    location: 'Central Library',
    subLocation: 'Ground Circulation Desk',
    dateISO: '2026-11-20',
    dateLabel: 'Nov 20, 2026',
    reportedDate: 'Nov 20, 2026',
    description:
      'Returned safely to owner at Central Library desk after verification via CampusFind handover voucher #TL-4029.',
    imageUrl: SAMPLE_IMAGES.wirelessMouse,
    status: 'Returned',
    reporterId: 'user-ananya',
    reporterName: 'Ananya Sharma',
    reporterMeta: 'Handover Completed',
    isDemoSample: true,
  },
];

export const INITIAL_MATCHES: PotentialMatchPair[] = [
  {
    id: 'TU-8841',
    sessionId: 'TU-NET-2026-0814',
    lostItemId: 'lost-casio-1',
    foundItemId: 'found-casio-1',
    finderUserId: 'user-saikia',
    ownerUserId: 'user-borgohain',
    overallScore: 89,
    scoreSummary: 'High Silhouette & Spatiotemporal Score',
    explanation:
      'Casio FX-991CW form factor, matte black chassis, and Central Library reading room timing align closely.',
    headline: 'Review Potential Match for Casio Scientific Calculator',
    subtitleLocation:
      'Reported lost at Central Library • Found item logged by S. Saikia (Library Desk)',
    modelVersion: 'Demo Match Pair (Seeded Sample)',
    aiMode: 'demo-metadata',
    status: 'pending',
    createdAt: 'Today, 2:00 PM',
    diagnostics: [
      {
        id: 'shape',
        title: 'Visual Shape & Chassis Geometry',
        icon: 'crop_free',
        score: 94,
        scoreLabel: '94% Confidence',
        reasoning:
          'Matches Casio FX-991CW form factor: curved lower grip, 5-row button matrix, and elongated solar cell strip.',
      },
      {
        id: 'spatiotemporal',
        title: 'Spatiotemporal Correlation (Time & Coordinates)',
        icon: 'schedule',
        score: 98,
        scoreLabel: '98% Correlation',
        reasoning:
          'Discovered approximately 2 hours and 15 minutes after lost report timestamp inside Central Library.',
      },
      {
        id: 'color',
        title: 'Color Balance & Surface Texture Analysis',
        icon: 'palette',
        score: 88,
        scoreLabel: '88% Alignment',
        reasoning:
          'Matte charcoal polycarbonate finish matches reported black casing and protective slide cover.',
      },
    ],
  },
  {
    id: 'TU-8843',
    sessionId: 'TU-NET-2026-0821',
    lostItemId: 'lost-notebook-3',
    foundItemId: 'found-folder-4',
    finderUserId: 'user-pranjal',
    ownerUserId: 'user-ananya',
    overallScore: 86,
    scoreSummary: 'Strong Category & SAC Location Match',
    explanation:
      'Both reports describe a spiral engineering notebook with Thermodynamics notes inside a green folder at SAC Food Court.',
    headline: 'Review Potential Match for Spiral Engineering Notebook',
    subtitleLocation:
      'Reported lost at Students Activity Centre • Found item logged by Pranjal Baruah',
    modelVersion: 'Demo Match Pair (Seeded Sample)',
    aiMode: 'demo-metadata',
    status: 'pending',
    createdAt: 'Yesterday, 6:30 PM',
    diagnostics: [
      {
        id: 'shape',
        title: 'Item Category & Physical Binding',
        icon: 'crop_free',
        score: 90,
        scoreLabel: '90% Confidence',
        reasoning: 'Spiral notebook tucked inside translucent green polypropylene folder.',
      },
      {
        id: 'spatiotemporal',
        title: 'Spatiotemporal Correlation (Time & Coordinates)',
        icon: 'schedule',
        score: 92,
        scoreLabel: '92% Correlation',
        reasoning: 'Both reports originate from the Students Activity Centre Food Court on the same day.',
      },
      {
        id: 'color',
        title: 'Descriptive & Content Alignment',
        icon: 'palette',
        score: 84,
        scoreLabel: '84% Alignment',
        reasoning: 'Both explicitly mention Thermodynamics lecture notes and engineering diagrams.',
      },
    ],
  },
];

export const INITIAL_NOTIFICATIONS: MatchNotification[] = [
  {
    id: 'notif-1',
    recipientUserId: 'user-pranjal',
    matchId: 'TU-8843',
    lostItemId: 'lost-notebook-3',
    foundItemId: 'found-folder-4',
    title: 'Possible match found!',
    message:
      'A lost item (Spiral Engineering Student Notebook & Folder) may match the found item you reported. Review the details to decide whether it is the same item.',
    createdAt: 'Yesterday, 6:35 PM',
    read: false,
  },
  {
    id: 'notif-2',
    recipientUserId: 'user-saikia',
    matchId: 'TU-8841',
    lostItemId: 'lost-casio-1',
    foundItemId: 'found-casio-1',
    title: 'Possible match found!',
    message:
      'A lost item (Casio FX-991CW Scientific Calculator) may match the calculator logged at Central Library Desk. Review the details to confirm.',
    createdAt: 'Today, 2:05 PM',
    read: false,
  },
];

export const INITIAL_CONTACT_REQUESTS: ContactRequest[] = [
  {
    id: 'req-demo-1',
    matchId: 'TU-8801',
    lostItemId: 'ret-clicker-1',
    foundItemId: 'ret-clicker-1',
    finderUserId: 'user-pranjal',
    finderName: 'Pranjal Baruah',
    ownerUserId: 'user-ananya',
    ownerName: 'Ananya Sharma',
    meetingLocation: 'Central Library Ground Desk',
    status: 'Returned',
    createdAt: 'Nov 20, 2026',
    messages: [
      {
        id: 'm1',
        senderId: 'user-pranjal',
        senderName: 'Pranjal Baruah (Finder)',
        text: 'Hi! I believe the presenter clicker I found near Council Hall matches your lost report. I deposited it at Central Library Ground Desk (Voucher #TL-4029).',
        time: 'Nov 20, 2:10 PM',
      },
      {
        id: 'm2',
        senderId: 'user-ananya',
        senderName: 'Ananya Sharma (Owner)',
        text: 'Thank you so much! Collected it from the desk with my TU ID.',
        time: 'Nov 20, 4:05 PM',
      },
    ],
  },
];

export const INITIAL_STATE: PersistedAppState = {
  items: INITIAL_ITEMS,
  matches: INITIAL_MATCHES,
  notifications: INITIAL_NOTIFICATIONS,
  contactRequests: INITIAL_CONTACT_REQUESTS,
  users: [],
  currentUserId: '',
};
