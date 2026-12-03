import crypto from "node:crypto";

// Purane Govt SSL certificates ke errors ko bypass karne ke liye
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

// Aapki website ka exact sahi URL
const SITE_BASE_URL = process.env.SITE_BASE_URL || "https://cg-rojgar-update.github.io";

// Direct website par live karne ke liye "published" rakhein
const DEFAULT_JOB_STATUS = process.env.DEFAULT_JOB_STATUS || "published";

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY.");
  process.exit(1);
}

const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 22000);
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};

// Unblockable Google News RSS Feeds for Chhattisgarh & Central Govt Jobs
const BUILTIN_RSS_FEEDS = [
  {
    name: "CGPSC & CG Vyapam Bharti",
    url: "https://news.google.com/rss/search?q=(CGPSC+OR+%22CG+Vyapam%22+OR+%22Chhattisgarh+Vyapam%22)+(recruitment+OR+vacancy+OR+bharti+OR+notification)+when:3d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CGPSC / CG Vyapam",
  },
  {
    name: "Chhattisgarh Govt & District Jobs",
    url: "https://news.google.com/rss/search?q=(Chhattisgarh+OR+Raipur+OR+Bilaspur+OR+Durg+OR+Korba+OR+Bastar)+(recruitment+OR+vacancy+OR+bharti+OR+%22walk+in%22)+when:3d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "छत्तीसगढ़ शासन / जिला भर्ती",
  },
  {
    name: "CG Samvida & NHM Bharti",
    url: "https://news.google.com/rss/search?q=(Chhattisgarh+OR+CG)+(samvida+OR+NHM+OR+CMHO+OR+guest+teacher+OR+angawadi)+(recruitment+OR+vacancy+OR+bharti)+when:4d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "samvida",
    district: "All Chhattisgarh",
    department: "संविदा भर्ती (CG)",
  },
  {
    name: "Central Govt (SSC, Railway, Bank, UPSC)",
    url: "https://news.google.com/rss/search?q=(SSC+OR+RRB+OR+Railway+OR+IBPS+OR+UPSC+OR+%22India+Post%22)+(recruitment+2026+OR+vacancy+2026+OR+notification+out)+when:2d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "central",
    district: "All India",
    department: "Central Govt / PSU",
  },
  {
    name: "Admit Card, Result & Answer Key",
    url: "https://news.google.com/rss/search?q=(CGPSC+OR+%22CG+Vyapam%22+OR+SSC+OR+RRB+OR+Chhattisgarh)+(%22admit+card%22+OR+%22result+2026%22+OR+%22answer+key%22+OR+%22merit+list%22)+when:2d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "admit_result",
    district: "All Chhattisgarh",
    department: "Exam Cell / Admit Card & Result",
  },
];

// Doosre rajyon ki local bharti ko rokne ke liye strict filter
const OTHER_STATES_REGEX =
  /\b(uttar pradesh|uppsc|upsssc|upessc|up police|up tet|bihar|bpsc|bssc|btsc|madhya pradesh|mppsc|mponline|mpesb|vyapam mp|rajasthan|rpsc|rsmssb|haryana|hssc|hpsc|maharashtra|mpsc|gujarat|gpsc|odisha|ossc|opsc|jharkhand|jssc|jpsc|west bengal|wbpsc|punjab|psssb|ppsc|tamil nadu|tnpsc|karnataka|kpsc|kerala|telangana|tspsc|andhra|appsc|assam|apsc|ukpsc|uksssc|hppsc)\b/i;

const CG_OR_CENTRAL_REGEX =
  /\b(chhattisgarh|chattisgarh|cgpsc|cg\s*vyapam|vyapam|raipur|bilaspur|durg|bhilai|korba|raigarh|bastar|jagdalpur|surguja|ambikapur|rajnandgaon|dhamtari|mahasamund|janjgir|kanker|kondagaon|sukma|dantewada|bijapur|narayanpur|kawardha|kabirdham|mungeli|balod|bemetara|gariaband|baloda\s*bazar|surajpur|balrampur|jashpur|korea|koriya|manendragarh|khairagarh|sarangarh|sakti|mohla|gaurela|nhm\s*cg|cg\s*police|cg\s*govt|ssc|upsc|rrb|railway|ibps|sbi|rbi|india\s*post|gds|army|navy|air\s*force|agniveer|crpf|bsf|cisf|itbp|ssb|drdo|isro|bhel|ntpc|cil|secl|sail|bsp|bhilai\s*steel\s*plant|ongc|iocl|aiims|esic|epfo|fci|lic|navodaya|nvs|kvs|kendriya\s*vidyalaya|emrs|ctet|central\s*govt|all\s*india)\b/i;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function decodeEntities(value = "") {
  return String(value)
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function cleanText(html = "") {
  return decodeEntities(String(html).replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function makeSlug(title, url) {
  const base =
    String(title || "recruitment")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 45) || "recruitment";
  const hash = crypto.createHash("sha256").update(String(url)).digest("hex").slice(0, 6);
  return `${base}-${hash}`;
}

function detectPostType(text = "") {
  const t = text.toLowerCase();
  if (/answer\s*key|model\s*answer|उत्तर\s*कुंजी/.test(t)) return "answer_key";
  if (/admit\s*card|hall\s*ticket|call\s*letter|प्रवेश\s*पत्र/.test(t)) return "admit_card";
  if (/result|merit\s*list|selection\s*list|score\s*card|परिणाम/.test(t)) return "result";
  if (/syllabus|exam\s*pattern|पाठ्यक्रम/.test(t)) return "syllabus";
  return "job";
}

function inferCgDistrict(text = "", fallback = "All Chhattisgarh") {
  const t = String(text).toLowerCase();
  const map = [
    ["bhilai", "Durg"],
    ["durg", "Durg"],
    ["raipur", "Raipur"],
    ["bilaspur", "Bilaspur"],
    ["korba", "Korba"],
    ["raigarh", "Raigarh"],
    ["jagdalpur", "Bastar"],
    ["bastar", "Bastar"],
    ["sukma", "Sukma"],
    ["kanker", "Kanker"],
    ["kondagaon", "Kondagaon"],
    ["dhamtari", "Dhamtari"],
    ["mahasamund", "Mahasamund"],
    ["rajnandgaon", "Rajnandgaon"],
    ["balod", "Balod"],
    ["bemetara", "Bemetara"],
    ["kawardha", "Kabirdham"],
    ["kabirdham", "Kabirdham"],
    ["mungeli", "Mungeli"],
    ["janjgir", "Janjgir-Champa"],
    ["champa", "Janjgir-Champa"],
    ["surajpur", "Surajpur"],
    ["ambikapur", "Surguja"],
    ["surguja", "Surguja"],
    ["jashpur", "Jashpur"],
    ["gariaband", "Gariaband"],
    ["baloda bazar", "Baloda Bazar"],
    ["manendragarh", "Manendragarh-Chirmiri-Bharatpur"],
  ];
  for (const [city, district] of map) {
    if (t.includes(city)) return district;
  }
  return fallback;
}

const EXCLUDE_NEWS =
  /\b(high court|supreme court|petition|plea|protest|scam|arrested|murder|accident|election|minister|rahul gandhi|modi|cricket|ipl|weather|sensex)\b/i;

// Post type ke hisaab se 700-800 word article ke nirdesh
const ARTICLE_TYPE_GUIDES = {
  job: "यह एक नई भर्ती (Job Vacancy) है। पद, विभाग, शैक्षणिक योग्यता, आयु सीमा, वेतनमान, चयन प्रक्रिया, आवेदन की तैयारी और आवश्यक दस्तावेजों पर विस्तार से लिखें।",
  result: "यह एक परीक्षा परिणाम (Result / Merit List) है। 'आवेदन कैसे करें' न लिखें। आधिकारिक वेबसाइट से रिजल्ट डाउनलोड करने, कट-ऑफ जांचने और दस्तावेज सत्यापन (DV) की तैयारी पर लिखें।",
  admit_card: "यह एक एडमिट कार्ड (Admit Card) है। 'आवेदन कैसे करें' न लिखें। हॉल टिकट डाउनलोड करने, विवरण जांचने और परीक्षा केंद्र के नियमों पर विस्तार से लिखें।",
  answer_key: "यह एक उत्तर कुंजी (Answer Key) है। सेट के अनुसार उत्तर मिलान करने, अंक जोड़ने और दावा-आपत्ति (Objection) दर्ज करने की प्रक्रिया समझाएं।",
  syllabus: "यह एक परीक्षा पाठ्यक्रम (Syllabus) है। परीक्षा पैटर्न, विषयवार तैयारी रणनीति और रिवीजन टिप्स पर विस्तार से लिखें।",
};

const ARTICLE_FORMATS = [
  "रोचक कहानी और प्रेरक संवाद शैली (Storytelling & Mentor Style)",
  "सवाल-जवाब शैली (Detailed Q&A / FAQ Format)",
  "चरणबद्ध मार्गदर्शिका (Step-by-Step Action Guide)",
  "चेकलिस्ट और बुलेट पॉइंट शैली (Smart Checklist & Bullet Format)",
  "समाचार बुलेटिन और विश्लेषण शैली (News Bulletin & Analytical Style)",
  "क्या करें और क्या न करें शैली (Do's & Don'ts Guide)",
];

async function generateInstantArticle(item, formatName) {
  if (!GEMINI_API_KEY) return null;
  const guide = ARTICLE_TYPE_GUIDES[item.postType] || ARTICLE_TYPE_GUIDES.job;
  const prompt = `आप 'CG Rojgar Update' पोर्टल के वरिष्ठ संपादक हैं।
नीचे दी गई सूचना के आधार पर वेबसाइट के पाठकों के लिए सरल, रोचक और पढ़ने में आनंददायक शुद्ध हिंदी में **700 से 800 शब्दों** का विस्तृत लेख लिखें।

शीर्षक: ${item.title}
विभाग: ${item.department}
जिला/क्षेत्र: ${item.district}
स्रोत: ${item.sourceName}

विशेष निर्देश: ${guide}
लेखन फॉर्मेट: ${formatName}

सख्त नियम:
1. शब्द सीमा: 700 से 820 शब्दों के बीच लिखें ताकि पाठक पूरी जानकारी ध्यान से पढ़ें।
2. अपनी तरफ से कोई भी फर्जी तारीख, पद संख्या या शुल्क न जोड़ें; जो जानकारी नहीं है उसके लिए लिखें कि "आधिकारिक नोटिफिकेशन में इसकी पुष्टि करें"।
3. छोटे पैराग्राफ, आकर्षक हेडिंग्स (बिना # या ** के) और बुलेट पॉइंट्स का उपयोग करें। कोई लिंक न लिखें।`;

  try {
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": GEMINI_API_KEY,
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.75, maxOutputTokens: 2048 },
        }),
        signal: AbortSignal.timeout(30000),
      }
    );
    if (!res.ok) return null;
    const data = await res.json();
    const text = (data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "")
      .replace(/\*\*/g, "")
      .replace(/^#+\s*/gm, "")
      .trim();
    const words = text.split(/\s+/).filter(Boolean).length;
    return words >= 550 ? text : null;
  } catch {
    return null;
  }
}

function parseRssItems(xml, feed) {
  const items = [];
  const itemRegex = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match;

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const rawTitle = (block.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || "";
    const rawLink = (block.match(/<link\b[^>]*>([\s\S]*?)<\/link>/i) || [])[1] || "";
    const rawSource = (block.match(/<source\b[^>]*>([\s\S]*?)<\/source>/i) || [])[1] || feed.name;

    let title = cleanText(rawTitle);
    const sourceName = cleanText(rawSource);
    // Google News title ke last mein "- Source Name" aata hai, use clean karein
    if (sourceName && title.endsWith(` - ${sourceName}`)) {
      title = title.slice(0, -(` - ${sourceName}`.length)).trim();
    }

    const link = decodeEntities(rawLink).trim();
    if (!title || title.length < 12 || !link.startsWith("http")) continue;
    if (EXCLUDE_NEWS.test(title)) continue;

    // Sirf CG ya Central Govt jobs allow karein, baaki states (UP, Bihar, MP, etc.) reject karein
    if (OTHER_STATES_REGEX.test(title)) continue;
    if (!CG_OR_CENTRAL_REGEX.test(title)) continue;

    const postType = detectPostType(title);
    const board = postType !== "job" ? "admit_result" : feed.board;
    const district = inferCgDistrict(title, feed.district);

    items.push({
      title,
      url: link,
      sourceName: sourceName || feed.name,
      board,
      postType,
      district,
      department: `${feed.department} (${sourceName || feed.name})`,
    });
  }
  return items.slice(0, 15);
}

async function fetchUrl(url) {
  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/rss+xml, application/xml, text/xml, text/html, */*",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
    return { ok: true, text: await response.text() };
  } catch (error) {
    return { ok: false, error: error.message || "Fetch error" };
  }
}

async function sbSelect(table, query = "") {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok) throw new Error(`Supabase GET ${table} failed (${response.status})`);
  return response.json();
}

async function getExistingSets() {
  const urls = new Set();
  const titles = new Set();
  const rows = await sbSelect("jobs", "?select=title,source_url,official_url&order=created_at.desc&limit=2000");
  for (const row of rows || []) {
    if (row.source_url) urls.add(String(row.source_url).trim());
    if (row.official_url) urls.add(String(row.official_url).trim());
    if (row.title) titles.add(String(row.title).toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim());
  }
  return { urls, titles };
}

async function insertJob(record) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/jobs`, {
    method: "POST",
    headers,
    body: JSON.stringify([record]),
  });
  if (response.ok) return { ok: true };
  const error = await response.text();
  if (error.includes("23505") || /duplicate key/i.test(error)) return { ok: false, duplicate: true };
  return { ok: false, error: error.slice(0, 240) };
}

async function writeScannerLog(summary) {
  const payload = {
    run_source: "auto_job_scanner",
    ran_at: new Date().toISOString(),
    status: summary.newCount > 0 || summary.errors.length === 0 ? "success" : "partial_or_failed",
    sources_checked: summary.sourcesChecked,
    new_pending_count: summary.newCount,
    updated_jobs_count: 0,
    duplicates_skipped: summary.duplicatesSkipped,
    error_message: summary.errors.length ? summary.errors.join(" | ").slice(0, 1500) : null,
  };
  await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST",
    headers,
    body: JSON.stringify([payload]),
  });
}

async function runScanner() {
  console.log("Starting Hybrid CG Rojgar Update Scanner (RSS + Live Auto-Post)...");
  const { urls: existingUrls, titles: existingTitles } = await getExistingSets();

  const today = new Date().toISOString().slice(0, 10);
  const lastDateObj = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000);
  const defaultLastDate = lastDateObj.toISOString().slice(0, 10);

  let newCount = 0;
  let duplicatesSkipped = 0;
  const errors = [];
  let formatIndex = Math.floor(Math.random() * ARTICLE_FORMATS.length);

  for (const feed of BUILTIN_RSS_FEEDS) {
    const res = await fetchUrl(feed.url);
    if (!res.ok) {
      errors.push(`${feed.name}: ${res.error}`);
      continue;
    }

    const items = parseRssItems(res.text, feed);
    console.log(`✅ ${feed.name}: ${items.length} items found.`);

    for (const item of items) {
      const normTitle = item.title.toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();
      if (existingUrls.has(item.url) || existingTitles.has(normTitle)) {
        duplicatesSkipped++;
        continue;
      }

      const chosenFormat = ARTICLE_FORMATS[formatIndex % ARTICLE_FORMATS.length];
      formatIndex++;
      console.log(`✍️ Writing 700-800 word article [${item.postType}] for: ${item.title.slice(0, 45)}...`);
      const aiArticle = await generateInstantArticle(item, chosenFormat);

      const finalDetails = aiArticle
        ? `[AI_ARTICLE]\n${aiArticle}`
        : `${item.title}\n\nस्रोत: ${item.sourceName}\nजिला / क्षेत्र: ${item.district}\n\nआवेदन करने से पहले संबंधित विभाग/कंपनी के आधिकारिक पोर्टल और नोटिफिकेशन से सभी तिथियों और योग्यताओं की पुष्टि जरूर करें।`;

      const shortSummary = aiArticle
        ? (aiArticle.split(/\n+/).find((l) => l.trim().length > 60)?.slice(0, 220) || `${item.title} — पूरी जानकारी के लिए पढ़ें।`)
        : `${item.title} — पूरी जानकारी और आवेदन लिंक के लिए आधिकारिक नोटिफिकेशन देखें।`;

      const record = {
        title: item.title,
        slug: makeSlug(item.title, item.url),
        department: item.department,
        district: item.district,
        board: item.board,
        post_type: item.postType,
        writing_style: chosenFormat,
        is_ai_generated: Boolean(aiArticle),
        posts: "नोटिफिकेशन देखें",
        qualification: "10th / 12th / Graduate (नोटिफिकेशन देखें)",
        salary: "नियमानुसार",
        age_limit: "18 - 40 वर्ष",
        application_fee: "नियमानुसार",
        selection_process: "लिखित परीक्षा / मेरिट / साक्षात्कार",
        required_documents: "आवश्यक दस्तावेज",
        application_start: today,
        last_date: defaultLastDate,
        summary: shortSummary,
        details: finalDetails,
        official_url: item.url,
        source_name: item.sourceName,
        source_url: item.url,
        status: DEFAULT_JOB_STATUS,
        published_at: new Date().toISOString(),
      };

      const inserted = await insertJob(record);
      if (inserted.ok) {
        existingUrls.add(item.url);
        existingTitles.add(normTitle);
        newCount++;
      } else if (inserted.duplicate) {
        duplicatesSkipped++;
      } else {
        errors.push(`${feed.name}: ${inserted.error}`);
      }
    }
    await sleep(400);
  }

  console.log(`Done! New Published Jobs=${newCount}, Duplicates Skipped=${duplicatesSkipped}, Errors=${errors.length}`);
  await writeScannerLog({
    newCount,
    duplicatesSkipped,
    sourcesChecked: BUILTIN_RSS_FEEDS.length,
    errors,
  });
}

runScanner().catch((error) => {
  console.error("Fatal scanner error:", error);
  process.exit(1);
});
