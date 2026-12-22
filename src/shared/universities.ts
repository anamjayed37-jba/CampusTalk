export type UniversityType = 'Public' | 'Private' | 'Special' | 'International';

export interface FeaturedUniversity {
  name: string;
  shortName: string;
  type: UniversityType;
  location: string;
  tagline: string;
  description: string;
  image?: string;
  gradient: string;
  slug: string;
}

export interface UniversityEntry {
  name: string;
  type: UniversityType;
  slug: string;
}

export function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);
}

export const FEATURED_UNIVERSITIES: FeaturedUniversity[] = [
  {
    name: 'University of Dhaka',
    shortName: 'DU',
    type: 'Public',
    location: 'Dhaka',
    tagline: 'Heritage arches, Curzon Hall & campus debates',
    description:
      'Bangladesh’s oldest public university. Join circles spanning Curzon Hall, TSC, Arts Faculty, and student clubs across Dhaka.',
    image: '/assets/campuses/du_curzon.jpg',
    gradient: 'from-[#281e54] via-[#1c284f] to-[#0f1730]',
    slug: 'university_of_dhaka',
  },
  {
    name: 'Bangladesh University of Engineering and Technology',
    shortName: 'BUET',
    type: 'Public',
    location: 'Dhaka',
    tagline: 'Engineering minds, late-night labs & code',
    description:
      'Connect with fellow engineers, robotics builders, architects, and competitive programmers inside and beyond BUET.',
    image: '/assets/campuses/buet.jpg',
    gradient: 'from-[#162a52] via-[#18305a] to-[#0e162e]',
    slug: 'buet',
  },
  {
    name: 'North South University',
    shortName: 'NSU',
    type: 'Private',
    location: 'Bashundhara, Dhaka',
    tagline: 'Plaza talks, startups, music & club life',
    description:
      'A lively student community centered on business, tech, debate, photography, and cross-campus conversations.',
    image: '/assets/campuses/nsu.jpg',
    gradient: 'from-[#1e2752] via-[#262359] to-[#0f1730]',
    slug: 'north_south_university',
  },
  {
    name: 'BRAC University',
    shortName: 'BRACU',
    type: 'Private',
    location: 'Merul Badda, Dhaka',
    tagline: 'Sustainable campus, studios & creative thinkers',
    description:
      'Find students passionate about architecture, computer science, film, social impact, books, and campus events.',
    image: '/assets/campuses/bracu.jpg',
    gradient: 'from-[#17304d] via-[#1f2952] to-[#0d152a]',
    slug: 'brac_university',
  },
  {
    name: 'Jahangirnagar University',
    shortName: 'JU',
    type: 'Public',
    location: 'Savar, Dhaka',
    tagline: 'Shaheed Minar, lakes, poetry & green trails',
    description:
      'Meet students from Bangladesh’s serene residential lakeside campus across arts, sciences, literature, and photography.',
    image: '/assets/campuses/ju.jpg',
    gradient: 'from-[#17333e] via-[#1a2948] to-[#0d152b]',
    slug: 'jahangirnagar_university',
  },
  {
    name: 'Shahjalal University of Science and Technology',
    shortName: 'SUST',
    type: 'Public',
    location: 'Sylhet',
    tagline: 'One-kilometer road, hilltops & algorithms',
    description:
      'Join Sylhet’s flagship science and engineering community for tech talks, travel, and music.',
    image: '/assets/campuses/sust.jpg',
    gradient: 'from-[#163647] via-[#1c284a] to-[#0c1326]',
    slug: 'sust',
  },
  {
    name: 'American International University-Bangladesh',
    shortName: 'AIUB',
    type: 'Private',
    location: 'Kuratoli, Dhaka',
    tagline: 'Gaming nights, robotics & tech communities',
    description:
      'Explore engineering, software, esports, and business circles with verified AIUB students.',
    image: '/assets/campuses/aiub.jpg',
    gradient: 'from-[#222f66] via-[#172144] to-[#0c1326]',
    slug: 'aiub',
  },
  {
    name: 'Ahsanullah University of Science and Technology',
    shortName: 'AUST',
    type: 'Private',
    location: 'Tejgaon, Dhaka',
    tagline: 'Design, engineering & close-knit campus vibes',
    description:
      'Connect with architecture, textile, CSE, and EEE students across AUST and partner campuses.',
    image: '/assets/campuses/aust.jpg',
    gradient: 'from-[#2a2356] via-[#182143] to-[#0c1326]',
    slug: 'aust',
  },
  {
    name: 'United International University',
    shortName: 'UIU',
    type: 'Private',
    location: 'Madani Avenue, Dhaka',
    tagline: 'Open campus breeze, AI research & societies',
    description:
      'Meet students passionate about robotics, programming, startups, football, and photography.',
    image: '/assets/campuses/uiu.jpg',
    gradient: 'from-[#19354d] via-[#1a2446] to-[#0d1326]',
    slug: 'uiu',
  },
  {
    name: 'East West University',
    shortName: 'EWU',
    type: 'Private',
    location: 'Aftabnagar, Dhaka',
    tagline: 'Aftabnagar courtyard, clubs & campus life',
    description:
      'Connect with verified EWU students across computer science, economics, pharmacy, law, and English.',
    image: '/assets/campuses/ewu.jpg',
    gradient: 'from-[#232e54] via-[#1b294d] to-[#0d1326]',
    slug: 'ewu',
  },
  {
    name: 'Daffodil International University',
    shortName: 'DIU',
    type: 'Private',
    location: 'Birulia, Ashulia',
    tagline: 'Smart City campus, startups & student media',
    description:
      'Join students from DIU Smart City passionate about software, entrepreneurship, sports, and design.',
    image: '/assets/campuses/diu.jpg',
    gradient: 'from-[#1b344f] via-[#1c264a] to-[#0d1326]',
    slug: 'diu',
  },
  {
    name: 'Khulna University of Engineering and Technology',
    shortName: 'KUET',
    type: 'Public',
    location: 'Khulna',
    tagline: 'Green fields, engineering labs & innovation',
    description:
      'Connect with fellow engineers, architects, and builders from KUET’s scenic green campus in Khulna.',
    image: '/assets/campuses/kuet.jpg',
    gradient: 'from-[#153545] via-[#1c2b4a] to-[#0d1426]',
    slug: 'kuet',
  },
  {
    name: 'Rajshahi University of Engineering and Technology',
    shortName: 'RUET',
    type: 'Public',
    location: 'Rajshahi',
    tagline: 'Auditorium gardens, cyclists & engineering spirit',
    description:
      'Meet verified engineering and architecture students across RUET’s classic Rajshahi campus.',
    image: '/assets/campuses/ruet.jpg',
    gradient: 'from-[#352048] via-[#1d274c] to-[#0e1426]',
    slug: 'ruet',
  },
  {
    name: 'Chittagong University of Engineering and Technology',
    shortName: 'CUET',
    type: 'Public',
    location: 'Chattogram',
    tagline: 'Misty green hills, iconic gate & engineering spirit',
    description:
      'Join Chattogram’s hillside engineering community for campus discussions, clubs, and late-night talks.',
    image: '/assets/campuses/cuet.jpg',
    gradient: 'from-[#163638] via-[#182c48] to-[#0c1426]',
    slug: 'cuet',
  },
  {
    name: 'Independent University, Bangladesh',
    shortName: 'IUB',
    type: 'Private',
    location: 'Bashundhara, Dhaka',
    tagline: 'Open courtyard, media labs & vibrant clubs',
    description:
      'Connect with IUB students across business, engineering, media, environmental science, and arts.',
    image: '/assets/campuses/iub.jpg',
    gradient: 'from-[#28224f] via-[#1b294f] to-[#0d1426]',
    slug: 'iub',
  },
  {
    name: 'University of Rajshahi',
    shortName: 'RU',
    type: 'Public',
    location: 'Rajshahi',
    tagline: 'Paris Road canopy, rickshaw rides & vibrant campus life',
    description:
      'Connect with students across one of Bangladesh’s largest green residential campuses on the banks of the Padma.',
    image: '/assets/campuses/ru.jpg',
    gradient: 'from-[#16362d] via-[#1b2c48] to-[#0c1426]',
    slug: 'university_of_rajshahi',
  },
  {
    name: 'University of Chittagong',
    shortName: 'CU',
    type: 'Public',
    location: 'Chattogram',
    tagline: 'Shuttle train, hillside library & red-brick steps',
    description:
      'Meet students from Bangladesh’s iconic hilltop campus across arts, sciences, law, business, and engineering.',
    image: '/assets/campuses/cu.jpg',
    gradient: 'from-[#35233a] via-[#1b294a] to-[#0d1426]',
    slug: 'university_of_chittagong',
  },
];

const RAW_DIRECTORY: Array<[string, UniversityType]> = [
  ['Ahsanullah University of Science and Technology', 'Private'],
  ['American International University-Bangladesh', 'Private'],
  ['Anwer Khan Modern University', 'Private'],
  ['ASA University Bangladesh', 'Private'],
  ['Atish Dipankar University of Science and Technology', 'Private'],
  ['Bangladesh Army International University of Science and Technology', 'Private'],
  ['Bangladesh Army University of Engineering and Technology', 'Private'],
  ['Bangladesh Army University of Science and Technology', 'Private'],
  ['Bangladesh Islami University', 'Private'],
  ['Bangladesh University', 'Private'],
  ['Bangladesh University of Business and Technology', 'Private'],
  ['BGC Trust University Bangladesh', 'Private'],
  ['BRAC University', 'Private'],
  ['Canadian University of Bangladesh', 'Private'],
  ['Central University of Science and Technology', 'Private'],
  ['City University', 'Private'],
  ['Daffodil International University', 'Private'],
  ['East West University', 'Private'],
  ['Eastern University', 'Private'],
  ['European University of Bangladesh', 'Private'],
  ['Exim Bank Agricultural University Bangladesh', 'Private'],
  ['Fareast International University', 'Private'],
  ['Feni University', 'Private'],
  ['First Capital University of Bangladesh', 'Private'],
  ['German University Bangladesh', 'Private'],
  ['Global University Bangladesh', 'Private'],
  ['Green University of Bangladesh', 'Private'],
  ['IBAIS University', 'Private'],
  ['Independent University, Bangladesh', 'Private'],
  ['International Islamic University Chittagong', 'Private'],
  ['International Standard University', 'Private'],
  ['Manarat International University', 'Private'],
  ['Metropolitan University', 'Private'],
  ['North East University Bangladesh', 'Private'],
  ['North South University', 'Private'],
  ['North Western University', 'Private'],
  ['Notre Dame University Bangladesh', 'Private'],
  ['Pundra University of Science and Technology', 'Private'],
  ['Port City International University', 'Private'],
  ['Premier University', 'Private'],
  ['Prime University', 'Private'],
  ['Primeasia University', 'Private'],
  ['Queens University', 'Private'],
  ['R.T.M. Al-Kabir Technical University', 'Private'],
  ['Rabindra Maitree University', 'Private'],
  ['Royal University of Dhaka', 'Private'],
  ['Shanto-Mariam University of Creative Technology', 'Private'],
  ['Sonargaon University', 'Private'],
  ['Southeast University', 'Private'],
  ['Southern University Bangladesh', 'Private'],
  ['Stamford University Bangladesh', 'Private'],
  ['State University of Bangladesh', 'Private'],
  ['The Millennium University', 'Private'],
  ['Times University Bangladesh', 'Private'],
  ['United International University', 'Private'],
  ['University of Asia Pacific', 'Private'],
  ['University of Development Alternative', 'Private'],
  ['University of Information Technology and Sciences', 'Private'],
  ['University of Liberal Arts Bangladesh', 'Private'],
  ['University of Science and Technology Chittagong', 'Private'],
  ['Uttara University', 'Private'],
  ['Victoria University of Bangladesh', 'Private'],
  ['World University of Bangladesh', 'Private'],
  ['Bangladesh Agricultural University', 'Public'],
  ['Bangladesh Maritime University', 'Public'],
  ['Bangladesh Medical University', 'Public'],
  ['Bangladesh Open University', 'Public'],
  ['Bangladesh University of Engineering and Technology', 'Public'],
  ['Bangladesh University of Textiles', 'Public'],
  ['Begum Rokeya University, Rangpur', 'Public'],
  ['Chittagong Medical University', 'Public'],
  ['Chittagong University of Engineering and Technology', 'Public'],
  ['Comilla University', 'Public'],
  ['Dhaka University of Engineering and Technology', 'Public'],
  ['Hajee Mohammad Danesh Science and Technology University', 'Public'],
  ['Islamic University, Bangladesh', 'Public'],
  ['Jahangirnagar University', 'Public'],
  ['Jagannath University', 'Public'],
  ['Jashore University of Science and Technology', 'Public'],
  ['Jatiya Kabi Kazi Nazrul Islam University', 'Public'],
  ['Khulna University', 'Public'],
  ['Khulna University of Engineering and Technology', 'Public'],
  ['Mawlana Bhashani Science and Technology University', 'Public'],
  ['National University', 'Public'],
  ['Noakhali Science and Technology University', 'Public'],
  ['Pabna University of Science and Technology', 'Public'],
  ['Patuakhali Science and Technology University', 'Public'],
  ['Rajshahi University', 'Public'],
  ['Rajshahi University of Engineering and Technology', 'Public'],
  ['Rangamati Science and Technology University', 'Public'],
  ['Shahjalal University of Science and Technology', 'Public'],
  ['Sher-e-Bangla Agricultural University', 'Public'],
  ['Sylhet Agricultural University', 'Public'],
  ['University of Barishal', 'Public'],
  ['University of Chittagong', 'Public'],
  ['University of Dhaka', 'Public'],
  ['University of Rajshahi', 'Public'],
  ['Bangabandhu Sheikh Mujibur Rahman Digital University', 'Public'],
  ['Bangabandhu Sheikh Mujibur Rahman Science and Technology University', 'Public'],
  ['Bangabandhu Sheikh Mujibur Rahman Maritime University', 'Public'],
  ['Kurigram Agricultural University', 'Public'],
  ['Habiganj Agricultural University', 'Public'],
  ['Sylhet Medical University', 'Public'],
  ['Khulna Agricultural University', 'Public'],
  ['Chandpur Science and Technology University', 'Public'],
  ['Sunamganj Science and Technology University', 'Public'],
  ['Bangladesh University of Professionals', 'Public'],
  ['Bangladesh University of Health Sciences', 'Special'],
  ['Islamic University of Technology', 'International'],
  ['Asian University for Women', 'International'],
];

export const UNIVERSITY_DIRECTORY: UniversityEntry[] = RAW_DIRECTORY.map(([name, type]) => ({
  name,
  type,
  slug: toSlug(name),
}));

export const UNIVERSITY_ALIASES: Record<string, string> = {
  du: 'University of Dhaka',
  'dhaka university': 'University of Dhaka',
  buet: 'Bangladesh University of Engineering and Technology',
  nsu: 'North South University',
  bracu: 'BRAC University',
  brac: 'BRAC University',
  aiub: 'American International University-Bangladesh',
  aust: 'Ahsanullah University of Science and Technology',
  uiu: 'United International University',
  iub: 'Independent University, Bangladesh',
  ju: 'Jahangirnagar University',
  sust: 'Shahjalal University of Science and Technology',
  cuet: 'Chittagong University of Engineering and Technology',
  ruet: 'Rajshahi University of Engineering and Technology',
  kuet: 'Khulna University of Engineering and Technology',
  duet: 'Dhaka University of Engineering and Technology',
  diu: 'Daffodil International University',
  ewu: 'East West University',
  ulab: 'University of Liberal Arts Bangladesh',
  uap: 'University of Asia Pacific',
  bubt: 'Bangladesh University of Business and Technology',
  seu: 'Southeast University',
  gub: 'Green University of Bangladesh',
  bau: 'Bangladesh Agricultural University',
  bup: 'Bangladesh University of Professionals',
  iut: 'Islamic University of Technology',
  auw: 'Asian University for Women',
  cu: 'University of Chittagong',
  ru: 'University of Rajshahi',
  ku: 'Khulna University',
  jnu: 'Jagannath University',
  iiuc: 'International Islamic University Chittagong',
  butex: 'Bangladesh University of Textiles',
  nstu: 'Noakhali Science and Technology University',
  just: 'Jashore University of Science and Technology',
  hstu: 'Hajee Mohammad Danesh Science and Technology University',
  mbstu: 'Mawlana Bhashani Science and Technology University',
  sau: 'Sher-e-Bangla Agricultural University',
  nu: 'National University',
  bou: 'Bangladesh Open University',
};

export function matchBangladeshUniversity(rawName: string): UniversityEntry | null {
  if (!rawName || typeof rawName !== 'string') return null;
  const normalized = rawName
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;

  // Direct alias match
  if (UNIVERSITY_ALIASES[normalized]) {
    const target = UNIVERSITY_ALIASES[normalized];
    return UNIVERSITY_DIRECTORY.find((u) => u.name === target) ?? null;
  }

  // Exact match
  const exact = UNIVERSITY_DIRECTORY.find((u) => u.name.toLowerCase() === normalized);
  if (exact) return exact;

  // Alias token match
  const tokens = normalized.split(' ');
  for (const token of tokens) {
    if (token.length >= 2 && UNIVERSITY_ALIASES[token]) {
      const target = UNIVERSITY_ALIASES[token];
      return UNIVERSITY_DIRECTORY.find((u) => u.name === target) ?? null;
    }
  }

  // Substring containment match
  const partial = UNIVERSITY_DIRECTORY.find((u) => {
    const uNorm = u.name.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
    return uNorm.includes(normalized) || normalized.includes(uNorm);
  });
  if (partial) return partial;

  // Fuzzy word overlap scoring
  let best: UniversityEntry | null = null;
  let bestScore = 0;
  const stopWords = new Set(['of', 'the', 'and', 'university', 'bangladesh', 'science', 'technology', 'for', 'in']);
  const queryWords = tokens.filter((w) => w.length > 2 && !stopWords.has(w));
  if (queryWords.length === 0) return null;

  for (const uni of UNIVERSITY_DIRECTORY) {
    const uniWords = new Set(
      uni.name
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length > 2 && !stopWords.has(w))
    );
    let matches = 0;
    for (const w of queryWords) {
      if (uniWords.has(w)) matches++;
    }
    const score = matches / Math.max(1, Math.min(queryWords.length, uniWords.size));
    if (score >= 0.6 && score > bestScore) {
      bestScore = score;
      best = uni;
    }
  }

  return best;
}

export const DEPARTMENTS = [
  'Computer Science & Engineering (CSE)',
  'Electrical & Electronic Engineering (EEE)',
  'Software Engineering',
  'Civil Engineering',
  'Mechanical Engineering',
  'Architecture',
  'Business Administration (BBA)',
  'Economics',
  'English & Humanities',
  'Law (LLB)',
  'Pharmacy',
  'Biotechnology & Genetic Engineering',
  'Physics',
  'Mathematics',
  'Media & Journalism',
  'Fine Arts & Design',
  'Data Science & AI',
  'Environmental Science',
  'Textile Engineering',
  'Medicine (MBBS)',
  'Public Health',
  'Other',
];
