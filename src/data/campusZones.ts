export const MENS_HOSTELS = [
  "Nilachal Men's Hostel",
  "Kanchanjungha Men's Hostel",
  "Charaideo Men's Hostel",
  "Patkai Men's Hostel",
  "Saraighat C. V. Raman Men's Hostel",
  "Lachit Borphukan Boys Hostel",
  "Transit Men's Hostel-1",
] as const;

export const WOMENS_HOSTELS = [
  "Bardoichila Women's Hostel",
  "Subansiri Women's Hostel",
  "Pobitora Madam Curie Women's Hostel",
  "Pragjyotika Women's Hostel",
  "Kopili Women's Hostel",
  "Dhansiri Women's Hostel",
  "New Women's Hostel",
  "Kanaklata Baruah Girls Hostel",
  "Transit Women's Hostel-1",
] as const;

export const DEFAULT_REGISTRATION_HOSTEL = "Kanchanjungha Men's Hostel";

export const CAMPUS_ZONES: { group: string; options: string[] }[] = [
  {
    group: 'Academic & Research Centers',
    options: [
      'Central Library',
      'Academic Complex',
      'School of Engineering',
      'Dept. of CSE',
      'Dept. of ECE / Electrical / Mechanical',
      'School of Sciences',
      'School of Humanities & Social Sciences',
      'School of Management Sciences',
      'Computer Centre',
    ],
  },
  {
    group: 'Common, Administrative & Student Welfare Areas',
    options: [
      'Administrative Building',
      'KBR Auditorium',
      'Council Hall',
      'Students Activity Centre (SAC)',
      'Health Centre',
      'Sports Complex & Gymnasium',
      'Community Hall & Post Office',
      'Shopping Complex / Campus Canteen',
    ],
  },
  {
    group: "Men's Hostels",
    options: [...MENS_HOSTELS],
  },
  {
    group: "Women's Hostels",
    options: [...WOMENS_HOSTELS],
  },
  {
    group: 'Transit, Guest Houses & Campus Perimeter',
    options: [
      'Main Security Gate 1',
      'Security Gate 2',
      'University Guest House',
      'Central Walkways & Bus Bay',
    ],
  },
];
