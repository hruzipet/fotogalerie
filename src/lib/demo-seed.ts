import {
  addComment,
  addPhotosToAlbum,
  createAlbum,
  getDb,
  isDriveConfigured,
  upsertPhoto,
} from "./db";

interface DemoSpec {
  id: string;
  name: string;
  folderId: string;
  folderPath: string;
  takenAt: string;
  width: number;
  height: number;
  cameraMake: string;
  cameraModel: string;
  lat: number | null;
  lng: number | null;
  isFavorite: boolean;
  tags: string[];
  aiCaption: string;
  palette: [string, string, string];
  emoji: string;
}

function getDemoSpecs(): DemoSpec[] {
  const now = new Date();
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");

  return [
    {
      id: "demo_01",
      name: "IMG_20250718_Chorvatsko_Zapad.jpg",
      folderId: "fld_chorvatsko_2025",
      folderPath: "Rodinné fotky/2025/Chorvatsko",
      takenAt: "2025-07-18T19:42:00.000Z",
      width: 1600,
      height: 1200,
      cameraMake: "Apple",
      cameraModel: "iPhone 15 Pro",
      lat: 43.5081,
      lng: 16.4402,
      isFavorite: true,
      tags: ["moře", "západ slunce", "dovolená"],
      aiCaption: "Rodinný západ slunce nad Jadranem u Splitu",
      palette: ["#ff7e5f", "#feb47b", "#2b5876"],
      emoji: "🌅",
    },
    {
      id: "demo_02",
      name: "IMG_20250720_Plaz_Kameny.jpg",
      folderId: "fld_chorvatsko_2025",
      folderPath: "Rodinné fotky/2025/Chorvatsko",
      takenAt: "2025-07-20T11:15:00.000Z",
      width: 1200,
      height: 1600,
      cameraMake: "Apple",
      cameraModel: "iPhone 15 Pro",
      lat: 43.512,
      lng: 16.431,
      isFavorite: false,
      tags: ["pláž", "léto", "voda"],
      aiCaption: "Křišťálově čistá voda a oblázková pláž dopoledne",
      palette: ["#00b4db", "#0083b0", "#f6d365"],
      emoji: "🏖️",
    },
    {
      id: "demo_03",
      name: "IMG_20250722_Zmrzlina_Mesto.jpg",
      folderId: "fld_chorvatsko_2025",
      folderPath: "Rodinné fotky/2025/Chorvatsko",
      takenAt: "2025-07-22T16:10:00.000Z",
      width: 1600,
      height: 1200,
      cameraMake: "Samsung",
      cameraModel: "Galaxy S24",
      lat: 43.5089,
      lng: 16.439,
      isFavorite: true,
      tags: ["zmrzlina", "město", "rodina"],
      aiCaption: "Odpolední zmrzlina v historických uličkách",
      palette: ["#f093fb", "#f5576c", "#ffd194"],
      emoji: "🍨",
    },
    {
      id: "demo_04",
      name: "IMG_20250510_Beskydy_Lysa.jpg",
      folderId: "fld_beskydy_2025",
      folderPath: "Rodinné fotky/2025/Výlety Beskydy",
      takenAt: "2025-05-10T12:30:00.000Z",
      width: 1600,
      height: 1066,
      cameraMake: "Sony",
      cameraModel: "Alpha 7C",
      lat: 49.5458,
      lng: 18.4472,
      isFavorite: true,
      tags: ["hory", "výlet", "Beskydy"],
      aiCaption: "Výhled z Lysé hory na jarní Beskydy",
      palette: ["#11998e", "#38ef7d", "#1e3c72"],
      emoji: "⛰️",
    },
    {
      id: "demo_05",
      name: "IMG_20250510_Lesni_Cesta.jpg",
      folderId: "fld_beskydy_2025",
      folderPath: "Rodinné fotky/2025/Výlety Beskydy",
      takenAt: "2025-05-10T10:05:00.000Z",
      width: 1200,
      height: 1600,
      cameraMake: "Sony",
      cameraModel: "Alpha 7C",
      lat: 49.551,
      lng: 18.441,
      isFavorite: false,
      tags: ["les", "příroda", "výlet"],
      aiCaption: "Ranní výšlap lesní cestou mezi smrky",
      palette: ["#134e5e", "#71b280", "#a8e063"],
      emoji: "🌲",
    },
    {
      id: "demo_06",
      name: `IMG_2024${mm}${dd}_Vzpominka_Zahrada.jpg`,
      folderId: "fld_oslavy_2024",
      folderPath: "Rodinné fotky/2024/Oslavy a zahrada",
      takenAt: `2024-${mm}-${dd}T15:20:00.000Z`,
      width: 1600,
      height: 1200,
      cameraMake: "Apple",
      cameraModel: "iPhone 14",
      lat: 49.8209,
      lng: 18.2625,
      isFavorite: true,
      tags: ["zahrada", "oslava", "vzpomínka"],
      aiCaption: "Rodinné posezení na zahradě – přesně před dvěma lety",
      palette: ["#f7971e", "#ffd200", "#56ab2f"],
      emoji: "🎉",
    },
    {
      id: "demo_07",
      name: `IMG_2023${mm}${dd}_Zima_Snih.jpg`,
      folderId: "fld_oslavy_2024",
      folderPath: "Rodinné fotky/2023/Zima a Vánoce",
      takenAt: `2023-${mm}-${dd}T10:45:00.000Z`,
      width: 1600,
      height: 1200,
      cameraMake: "Canon",
      cameraModel: "EOS R10",
      lat: 49.834,
      lng: 18.145,
      isFavorite: true,
      tags: ["zima", "sníh", "pes"],
      aiCaption: "Zimní procházka na čerstvém sněhu",
      palette: ["#83a4d4", "#b6fbff", "#2c3e50"],
      emoji: "❄️",
    },
    {
      id: "demo_08",
      name: "IMG_20240814_Jezero_Koi.jpg",
      folderId: "fld_zahrada_2024",
      folderPath: "Rodinné fotky/2024/Oslavy a zahrada",
      takenAt: "2024-08-14T17:30:00.000Z",
      width: 1600,
      height: 1200,
      cameraMake: "Apple",
      cameraModel: "iPhone 15 Pro",
      lat: 49.817,
      lng: 18.122,
      isFavorite: false,
      tags: ["jezírko", "ryby", "zahrada"],
      aiCaption: "Večerní krmení koi kaprů u zahradního jezírka",
      palette: ["#2193b0", "#6dd5ed", "#ff9966"],
      emoji: "🐟",
    },
    {
      id: "demo_09",
      name: "IMG_20241224_Stedry_Vecer.jpg",
      folderId: "fld_vanoce_2024",
      folderPath: "Rodinné fotky/2024/Vánoce",
      takenAt: "2024-12-24T18:55:00.000Z",
      width: 1600,
      height: 1200,
      cameraMake: "Apple",
      cameraModel: "iPhone 15 Pro",
      lat: 49.8209,
      lng: 18.2625,
      isFavorite: true,
      tags: ["vánoce", "stromeček", "rodina"],
      aiCaption: "Rozsvícený vánoční stromeček a dárky",
      palette: ["#c31432", "#240b36", "#f7b733"],
      emoji: "🎄",
    },
  ];
}

export function ensureDemoSeeded(): void {
  if (isDriveConfigured()) return;

  const db = getDb();
  const count = (
    db.prepare("SELECT COUNT(*) AS c FROM photos").get() as { c: number }
  ).c;
  if (count > 0) return;

  const specs = getDemoSpecs();
  for (const s of specs) {
    upsertPhoto({
      id: s.id,
      driveFileId: s.id,
      name: s.name,
      mimeType: "image/svg+xml",
      folderId: s.folderId,
      folderPath: s.folderPath,
      sizeBytes: 2_450_000,
      width: s.width,
      height: s.height,
      takenAt: s.takenAt,
      createdAt: s.takenAt,
      cameraMake: s.cameraMake,
      cameraModel: s.cameraModel,
      lat: s.lat,
      lng: s.lng,
      isFavorite: s.isFavorite,
      tags: s.tags,
      aiCaption: s.aiCaption,
      aiObjects: s.tags,
      isDemo: true,
    });
  }

  const album1 = createAlbum(
    "Nejlepší rodinné momenty",
    "Výběr oblíbených fotek pro babičku a dědu"
  );
  addPhotosToAlbum(album1.id, ["demo_01", "demo_03", "demo_04", "demo_06", "demo_09"]);

  const album2 = createAlbum(
    "Dovolená Chorvatsko 2025",
    "Slunce, moře a zmrzlina"
  );
  addPhotosToAlbum(album2.id, ["demo_01", "demo_02", "demo_03"]);

  addComment("demo_01", "Petr", "Tenhle západ slunce se fakt povedl!");
  addComment("demo_06", "Babička", "Krásná vzpomínka ze zahrady ❤️");
}

export function renderDemoSvg(photoId: string, thumb = false): string {
  const spec = getDemoSpecs().find((s) => s.id === photoId) || getDemoSpecs()[0];
  const w = thumb ? 480 : spec.width;
  const h = thumb ? Math.round((480 * spec.height) / spec.width) : spec.height;
  const [c1, c2, c3] = spec.palette;
  const title = spec.name.replace(/\.jpg$/i, "").replace(/_/g, " ");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="55%" stop-color="${c2}"/>
      <stop offset="100%" stop-color="${c3}"/>
    </linearGradient>
    <radialGradient id="glow" cx="72%" cy="28%" r="45%">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.38"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="${w}" height="${h}" fill="url(#g)"/>
  <rect width="${w}" height="${h}" fill="url(#glow)"/>
  <circle cx="${Math.round(w * 0.2)}" cy="${Math.round(h * 0.78)}" r="${Math.round(Math.min(w, h) * 0.25)}" fill="#ffffff" fill-opacity="0.08"/>
  <text x="50%" y="46%" text-anchor="middle" dominant-baseline="middle" font-size="${Math.round(Math.min(w, h) * 0.22)}">${spec.emoji}</text>
  ${
    thumb
      ? ""
      : `<rect x="24" y="${h - 92}" width="${w - 48}" height="68" rx="16" fill="#000000" fill-opacity="0.35"/>
  <text x="44" y="${h - 60}" fill="#ffffff" font-family="system-ui, sans-serif" font-size="${Math.max(16, Math.round(w * 0.02))}" font-weight="600">${title}</text>
  <text x="44" y="${h - 36}" fill="#e2e8f0" font-family="system-ui, sans-serif" font-size="${Math.max(13, Math.round(w * 0.015))}">${spec.aiCaption}</text>`
  }
</svg>`;
}
