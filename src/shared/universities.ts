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
    tagline: 'Durbar Bangla, campus nights & engineering spirit',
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
    tagline: 'Shaheed Minar, green lawns & engineering spirit',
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
    tagline: 'Hilltop Shaheed Minar, shuttle train & green trails',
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

export function bengaliToLatinDigits(input: string): string {
  if (!input) return '';
  return input.replace(/[\u09E6-\u09EF]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6));
}

export const UNIVERSITY_ALIASES: Record<string, string> = {
  // English acronyms & aliases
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
  cou: 'Comilla University',
  bu: 'University of Barishal',
  brur: 'Begum Rokeya University, Rangpur',
  iu: 'Islamic University, Bangladesh',
  // Bangla names & common aliases
  'ঢাকা বিশ্ববিদ্যালয়': 'University of Dhaka',
  'ঢাকা বিশ্ববিদ্যালয়': 'University of Dhaka',
  'ঢাবি': 'University of Dhaka',
  'বাংলাদেশ প্রকৌশল বিশ্ববিদ্যালয়': 'Bangladesh University of Engineering and Technology',
  'বাংলাদেশ প্রকৌশল বিশ্ববিদ্যালয়': 'Bangladesh University of Engineering and Technology',
  'বুয়েট': 'Bangladesh University of Engineering and Technology',
  'বুয়েট': 'Bangladesh University of Engineering and Technology',
  'নর্থ সাউথ': 'North South University',
  'ব্র্যাক': 'BRAC University',
  'ব্র্যাক বিশ্ববিদ্যালয়': 'BRAC University',
  'এআইইউবি': 'American International University-Bangladesh',
  'আহছানউল্লা': 'Ahsanullah University of Science and Technology',
  'আহসানউল্লাহ': 'Ahsanullah University of Science and Technology',
  'ইউআইইউ': 'United International University',
  'আইইউবি': 'Independent University, Bangladesh',
  'ইন্ডিপেন্ডেন্ট ইউনিভার্সিটি': 'Independent University, Bangladesh',
  'জাহাঙ্গীরনগর বিশ্ববিদ্যালয়': 'Jahangirnagar University',
  'জাহাঙ্গীরনগর বিশ্ববিদ্যালয়': 'Jahangirnagar University',
  'জাবি': 'Jahangirnagar University',
  'শাহজালাল বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Shahjalal University of Science and Technology',
  'শাবিপ্রবি': 'Shahjalal University of Science and Technology',
  'চট্টগ্রাম প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Chittagong University of Engineering and Technology',
  'চুয়েট': 'Chittagong University of Engineering and Technology',
  'চুয়েট': 'Chittagong University of Engineering and Technology',
  'রাজশাহী প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Rajshahi University of Engineering and Technology',
  'রুয়েট': 'Rajshahi University of Engineering and Technology',
  'রুয়েট': 'Rajshahi University of Engineering and Technology',
  'খুলনা প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Khulna University of Engineering and Technology',
  'কুয়েট': 'Khulna University of Engineering and Technology',
  'কুয়েট': 'Khulna University of Engineering and Technology',
  'ঢাকা প্রকৌশল ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Dhaka University of Engineering and Technology',
  'ডুয়েট': 'Dhaka University of Engineering and Technology',
  'ডুয়েট': 'Dhaka University of Engineering and Technology',
  'ড্যাফোডিল': 'Daffodil International University',
  'ইস্ট ওয়েস্ট': 'East West University',
  'ইস্ট ওয়েস্ট': 'East West University',
  'ইউল্যাব': 'University of Liberal Arts Bangladesh',
  'গ্রিন ইউনিভার্সিটি': 'Green University of Bangladesh',
  'সাউথইস্ট': 'Southeast University',
  'বাংলাদেশ কৃষি বিশ্ববিদ্যালয়': 'Bangladesh Agricultural University',
  'বাকৃবি': 'Bangladesh Agricultural University',
  'বিইউপি': 'Bangladesh University of Professionals',
  'চট্টগ্রাম বিশ্ববিদ্যালয়': 'University of Chittagong',
  'চট্টগ্রাম বিশ্ববিদ্যালয়': 'University of Chittagong',
  'চবি': 'University of Chittagong',
  'রাজশাহী বিশ্ববিদ্যালয়': 'University of Rajshahi',
  'রাজশাহী বিশ্ববিদ্যালয়': 'University of Rajshahi',
  'রাবি': 'University of Rajshahi',
  'খুলনা বিশ্ববিদ্যালয়': 'Khulna University',
  'খুলনা বিশ্ববিদ্যালয়': 'Khulna University',
  'খুবি': 'Khulna University',
  'জগন্নাথ বিশ্ববিদ্যালয়': 'Jagannath University',
  'জগন্নাথ বিশ্ববিদ্যালয়': 'Jagannath University',
  'জবি': 'Jagannath University',
  'কুমিল্লা বিশ্ববিদ্যালয়': 'Comilla University',
  'কুমিল্লা বিশ্ববিদ্যালয়': 'Comilla University',
  'বরিশাল বিশ্ববিদ্যালয়': 'University of Barishal',
  'বরিশাল বিশ্ববিদ্যালয়': 'University of Barishal',
  'ইসলামী বিশ্ববিদ্যালয়': 'Islamic University, Bangladesh',
  'ইসলামী বিশ্ববিদ্যালয়': 'Islamic University, Bangladesh',
  'জাতীয় বিশ্ববিদ্যালয়': 'National University',
  'জাতীয় বিশ্ববিদ্যালয়': 'National University',
  'ন্যাশনাল ইউনিভার্সিটি': 'National University',
  'উন্মুক্ত বিশ্ববিদ্যালয়': 'Bangladesh Open University',
  'উন্মুক্ত বিশ্ববিদ্যালয়': 'Bangladesh Open University',
  'বাংলাদেশ টেক্সটাইল বিশ্ববিদ্যালয়': 'Bangladesh University of Textiles',
  'বুটেক্স': 'Bangladesh University of Textiles',
  'বেগম রোকেয়া বিশ্ববিদ্যালয়': 'Begum Rokeya University, Rangpur',
  'বেগম রোকেয়া বিশ্ববিদ্যালয়': 'Begum Rokeya University, Rangpur',
  'নোয়াখালী বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Noakhali Science and Technology University',
  'যশোর বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Jashore University of Science and Technology',
  'হাজী মোহাম্মদ দানেশ বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Hajee Mohammad Danesh Science and Technology University',
  'মাওলানা ভাসানী বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Mawlana Bhashani Science and Technology University',
  'শেরেবাংলা কৃষি বিশ্ববিদ্যালয়': 'Sher-e-Bangla Agricultural University',
  'সিলেট কৃষি বিশ্ববিদ্যালয়': 'Sylhet Agricultural University',
  'পাবনা বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Pabna University of Science and Technology',
  'পটুয়াখালী বিজ্ঞান ও প্রযুক্তি বিশ্ববিদ্যালয়': 'Patuakhali Science and Technology University',
  'কবি কাজী নজরুল ইসলাম বিশ্ববিদ্যালয়': 'Jatiya Kabi Kazi Nazrul Islam University',
  'আন্তর্জাতিক ইসলামী বিশ্ববিদ্যালয় চট্টগ্রাম': 'International Islamic University Chittagong',
  'আইআইইউসি': 'International Islamic University Chittagong',
  'আইইউটি': 'Islamic University of Technology',
};

function computeDiceCoefficient(a: string, b: string): number {
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const bigrams = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    bigrams.set(bg, (bigrams.get(bg) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const count = bigrams.get(bg) || 0;
    if (count > 0) {
      bigrams.set(bg, count - 1);
      overlap += 1;
    }
  }
  return (2 * overlap) / (a.length + b.length - 2);
}

function computeEditSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (la === 0 || lb === 0) return 0;
  const dp: number[][] = Array.from({ length: la + 1 }, () => new Array<number>(lb + 1).fill(0));
  for (let i = 0; i <= la; i++) dp[i][0] = i;
  for (let j = 0; j <= lb; j++) dp[0][j] = j;
  for (let i = 1; i <= la; i++) {
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return 1 - dp[la][lb] / Math.max(la, lb);
}

export function matchBangladeshUniversity(rawName: string): UniversityEntry | null {
  if (!rawName || typeof rawName !== 'string') return null;

  // 1) Normalize Bangla text (preserve Bengali script for alias matching)
  const unicodeClean = rawName
    .toLowerCase()
    .replace(/\u09DF/g, '\u09AF\u09BC') // normalize য় variants
    .replace(/[\u09E6-\u09EF]/g, (ch) => String(ch.charCodeAt(0) - 0x09e6))
    .replace(/[^\p{L}\p{M}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!unicodeClean) return null;

  // Direct Bangla or English alias lookup
  if (UNIVERSITY_ALIASES[unicodeClean]) {
    const target = UNIVERSITY_ALIASES[unicodeClean];
    return UNIVERSITY_DIRECTORY.find((u) => u.name === target) ?? null;
  }

  // Check if any Bangla alias is contained inside the detected string
  for (const [alias, target] of Object.entries(UNIVERSITY_ALIASES)) {
    if (/[^\x00-\x7F]/.test(alias)) {
      const normAlias = alias.replace(/\u09DF/g, '\u09AF\u09BC').toLowerCase();
      if (unicodeClean.includes(normAlias)) {
        return UNIVERSITY_DIRECTORY.find((u) => u.name === target) ?? null;
      }
    }
  }

  // 2) Standard ASCII-normalized matching for English text
  const normalized = unicodeClean
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;

  if (UNIVERSITY_ALIASES[normalized]) {
    const target = UNIVERSITY_ALIASES[normalized];
    return UNIVERSITY_DIRECTORY.find((u) => u.name === target) ?? null;
  }

  const exact = UNIVERSITY_DIRECTORY.find((u) => u.name.toLowerCase() === normalized);
  if (exact) return exact;

  // Exact word-token alias match
  const tokens = normalized.split(' ').filter(Boolean);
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

  // Fuzzy word-overlap + Damerau-Levenshtein + Dice bigram similarity scoring (fast pure JS math)
  let best: UniversityEntry | null = null;
  let bestScore = 0;
  const stopWords = new Set(['of', 'the', 'and', 'university', 'bangladesh', 'science', 'technology', 'for', 'in', 'univ']);
  const queryWords = tokens.filter((w) => w.length > 2 && !stopWords.has(w));

  for (const uni of UNIVERSITY_DIRECTORY) {
    const uniNorm = uni.name.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
    let score = computeDiceCoefficient(normalized, uniNorm) * 0.85;

    if (queryWords.length > 0) {
      const uniWords = uniNorm.split(/\s+/).filter((w) => w.length > 2 && !stopWords.has(w));
      let matches = 0;
      for (const w of queryWords) {
        let bestWord = 0;
        for (const uw of uniWords) {
          if (w === uw) {
            bestWord = 1;
            break;
          }
          if (uw.length >= 4 && w.length >= 4) {
            const sim = Math.max(computeDiceCoefficient(w, uw), computeEditSimilarity(w, uw));
            if (sim > bestWord) bestWord = sim;
          }
        }
        if (bestWord >= 0.72) matches += bestWord;
      }
      const overlapScore = matches / Math.max(1, Math.max(queryWords.length, uniWords.length));
      score = Math.max(score, overlapScore);
    }

    if (score >= 0.58 && score > bestScore) {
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
