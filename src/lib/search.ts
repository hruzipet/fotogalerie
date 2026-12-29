// Each entry lists the inflected forms of one Czech word, without diacritics.
const wordForms = new Map(
  [
    "pes psa psi psu psy psem pejsek pejska pejsci pejsky stene stenata",
    "kocka kocky kocek kocku kockou kote kotata",
    "more mori morem",
    "plaz plaze plazi",
    "hory hor hora horach horami",
    "snih snehu snehem",
    "les lesa lesu lese lesy lesich",
    "jezero jezera jezeru jezer jezere",
    "jezirko jezirka jezirku",
    "ryby ryba rybu ryb rybou rybicky",
    "zahrada zahrady zahrade zahradu",
    "vanoce vanoc vanocni vanocich",
    "oslava oslavy oslavu oslave oslav narozeniny narozenin",
    "rodina rodiny rodinu rodine",
    "deti dite ditete detmi detech",
    "jidlo jidla jidle",
    "zmrzlina zmrzliny zmrzlinu",
    "auto auta aut autem aute auticko",
    "kolo kola kole kol kolem kolech",
    "lod lode lodi lodich lodka lodky",
    "clun cluny clunu clunem",
    "rybareni rybarit rybar rybari",
    "bazen bazenu bazeny bazenem",
    "koupani koupe koupat",
    "lyzovani lyze lyzar lyzari lyzovat",
    "stan stany stanu stanem",
    "kemp kempu kempy kempovani",
    "dort dorty dortu dortem",
    "grilovani gril grilu grilovat",
    "fotbal fotbalu fotbalovy",
    "kvetiny kvetina kvetin kvety kytky kytka kytek",
    "duha duhy duhu",
    "letadlo letadla letadel letadle",
    "vlak vlaky vlaku vlakem",
    "kun kone koni konik konici konem",
    "portret portrety selfie",
    "mesto mesta meste mest",
    "hrad hrady hradu hrade hradem",
    "noc noci nocni",
    "sport sporty sportu sportovni",
    "dovolena dovolene dovolenou",
    "svatba svatby svatbu svatbe",
    "dokument dokumenty dokumentu doklad screenshot",
  ].flatMap((line) => {
    const forms = line.split(" ");
    return forms.map((form) => [form, forms] as const);
  })
);

const months = new Map(
  "leden unor brezen duben kveten cerven cervenec srpen zari rijen listopad prosinec"
    .split(" ")
    .map((name, i) => [name, String(i + 1).padStart(2, "0")])
);

const stopWords = new Set("a i k ke na nad o po pod pred pri s se u v ve z ze za do".split(" "));

function words(text: string): string[] {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

// The image model needs Czech diacritics, so words typed without them are restored from this list.
const diacritics = new Map(
  `dům domy chalupa kostel zámek mlýn věž most socha náměstí ulice silnice cesta řeka rybník potok vodopád
  moře pláž skála jeskyně louka pole květina sníh sněhulák déšť mraky obloha měsíc hvězdy ohňostroj oheň táborák
  štěně kočka kotě kůň kráva slepice kachna labuť pták žába motýl včela želva ještěrka zajíc králík křeček medvěd
  žirafa jelen liška ježek třešně dýně chléb pečivo koláč cukroví perník víno káva polévka řízek náklaďák
  koloběžka kočárek vrtulník loď člun sáně lyže míč trampolína houpačka pískoviště klavír flétna knížka obrázek
  hračka medvídek počítač stůl židle gauč kuchyně dveře střecha komín lavička čepice brýle šaty kostým svíčka
  dárek balónek stromeček vajíčko pomlázka mikuláš čert anděl červené červený červená modré modrý modrá zelené
  zelený žluté žlutý bílé bílý černé černý růžové oranžové malý velký holčička babička děda máma táta vodě
  stromě sněhu trávě tráva`
    .split(/\s+/)
    .map((word) => [words(word)[0], word] as const)
);

/**
 * The part of a query that can be matched against image content, or undefined when
 * tags, dates or file names answer it better.
 */
export function freeText(query: string): string | undefined {
  const phrase: string[] = [];
  let unknown = false;
  for (const raw of query.trim().toLowerCase().split(/\s+/)) {
    const [word, ...rest] = words(raw);
    if (!word || /^(19|20)\d\d$/.test(word) || months.has(word)) continue;
    if (rest.length || !/^\p{L}+$/u.test(word)) return undefined;
    unknown ||= !wordForms.has(word) && !stopWords.has(word);
    phrase.push(raw === word ? diacritics.get(word) ?? word : raw);
  }
  const text = phrase.join(" ");
  return unknown && text.length >= 3 ? text : undefined;
}

export function searchContent(text: string): string {
  return ` ${words(text).join(" ")} `;
}

/** Non-empty `contentIds` replace the word conditions; date conditions still apply. */
export function searchConditions(query: string, table: "p" | "photos", contentIds?: string[]) {
  const conditions: string[] = [];
  const params: string[] = [];
  const matchAny = (needles: string[]) => {
    conditions.push(`${table}.id IN (SELECT photo_id FROM photo_search WHERE ${needles.map(() => "instr(content, ?) > 0").join(" OR ")})`);
    params.push(...needles);
  };
  let terms = query.trim().split(/\s+/).map(words).filter((t) => t.length);
  const meaningful = terms.filter((t) => t.length > 1 || !stopWords.has(t[0]));
  if (meaningful.length) terms = meaningful;

  for (const term of terms) {
    const single = term.length === 1 ? term[0] : "";
    const month = months.get(single);
    const forms = wordForms.get(single);
    if (/^(19|20)\d\d$/.test(single)) {
      conditions.push(`substr(${table}.taken_at, 1, 4) = ?`);
      params.push(single);
    } else if (month) {
      conditions.push(`substr(${table}.taken_at, 6, 2) = ?`);
      params.push(month);
    } else if (contentIds?.length) {
      continue;
    } else if (forms) {
      matchAny(forms.map((form) => ` ${form} `));
    } else {
      // Prefix match on word boundaries; one or two characters must be a whole word.
      const needle = ` ${term.join(" ")}`;
      matchAny([needle.length > 3 ? needle : `${needle} `]);
    }
  }
  if (!terms.length) conditions.push("0");
  if (contentIds?.length) {
    conditions.push(`${table}.id IN (SELECT value FROM json_each(?))`);
    params.push(JSON.stringify(contentIds));
  }
  return { conditions, params };
}
