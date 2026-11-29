const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

// Allowed DB board values: cg_govt, samvida, central, private, admit_result
const FEEDS = [
    {
    url: "https://news.google.com/rss/search?q=(PRSU+OR+CSVTU+OR+%22Atal+Bihari+Vajpayee+University%22+OR+%22Hemchand+Yadav+University%22+OR+%22Sant+Gahira+Guru%22+OR+%22Shaheed+Mahendra+Karma%22+OR+PSSOU)+(result+OR+%22exam+form%22+OR+%22time+table%22+OR+%22admit+card%22)+when:10d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "admit_result",
    district: "All Chhattisgarh",
    department: "CG University Exam Form & Result",
    source_name: "CG University Updates",
    requireCG: true
  },
  
  {
    url: "https://news.google.com/rss/search?q=(CGPSC+OR+%22CG+Police%22+OR+%22Bilaspur+High+Court%22+OR+Chhattisgarh)+recruitment+vacancy+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CGPSC / High Court / CG Police",
    source_name: "CGPSC & Police News",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=(%22CG+Vyapam%22+OR+%22Chhattisgarh+govt+job%22+OR+%22Chhattisgarh+recruitment%22)+vacancy+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CG Vyapam & State Depts",
    source_name: "CG Vyapam News",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=Chhattisgarh+(samvida+OR+collectorate+OR+CMHO+OR+NHM+OR+SAGES+OR+Anganwadi)+vacancy+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "samvida",
    district: "All Chhattisgarh",
    department: "जिला प्रशासन / CMHO / संविदा भर्ती",
    source_name: "CG District Samvida",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=(SSC+OR+%22Railway+RRB%22+OR+%22India+Post+GDS%22+OR+IBPS)+recruitment+notification+2026+when:10d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "central",
    district: "All India",
    department: "Central Govt (SSC / Railway / Defence)",
    source_name: "Central Govt Jobs",
    requireCG: false
  },
  {
    url: "https://news.google.com/rss/search?q=(Raipur+OR+Bilaspur+OR+Durg+OR+Bhilai+OR+Korba+OR+Raigarh+OR+Jagdalpur)+(%22walk+in%22+OR+%22private+job%22+OR+hiring+OR+vacancy)+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "private",
    district: "Raipur",
    department: "CG Private Companies & Walk-In",
    source_name: "CG Private Jobs",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=(CGPSC+OR+%22CG+Vyapam%22+OR+SSC)+(%22admit+card%22+OR+result+OR+%22answer+key%22)+when:10d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "admit_result",
    district: "All Chhattisgarh",
    department: "Exam Cell / Admit Card & Result",
    source_name: "Admit Card & Results",
    requireCG: false
  }
];

const CG_DISTRICTS = [
  "Raipur", "Bilaspur", "Durg", "Bhilai", "Korba", "Raigarh", "Bastar", "Jagdalpur",
  "Rajnandgaon", "Surguja", "Ambikapur", "Janjgir-Champa", "Mahasamund", "Dhamtari",
  "Kanker", "Kabirdham", "Kawardha", "Balod", "Baloda Bazar", "Bemetara", "Gariaband",
  "Mungeli", "Surajpur", "Balrampur", "Jashpur", "Koriya", "Kondagaon", "Dantewada",
  "Sukma", "Bijapur", "Narayanpur", "Sakti", "Sarangarh", "Khairagarh", "Manendragarh"
];

const CG_KEYWORDS = /chhattisgarh|cgpsc|vyapam|raipur|bilaspur|durg|bhilai|korba|raigarh|bastar|jagdalpur|rajnandgaon|surguja|ambikapur|janjgir|mahasamund|dhamtari|kanker|kabirdham|kawardha|balod|bemetara|gariaband|mungeli|surajpur|balrampur|jashpur|koriya|kondagaon|dantewada|sukma|bijapur|narayanpur|sakti|sarangarh|khairagarh|manendragarh/i;

function extractTag(xml, tag) {
  const match = xml.match(
    new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i")
  );
  return (match ? (match[1] || match[2] || "") : "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

function detectDistrict(text, fallback) {
  for (const dist of CG_DISTRICTS) {
    if (new RegExp(`\\b${dist}\\b`, "i").test(text)) {
      if (dist === "Bhilai") return "Durg";
      if (dist === "Jagdalpur") return "Bastar";
      if (dist === "Ambikapur") return "Surguja";
      if (dist === "Kawardha") return "Kabirdham";
      return dist;
    }
  }
  return fallback;
}

function getPrivateTag(district) {
  if (/raipur/i.test(district)) return "[रायपुर प्राइवेट जॉब] ";
  if (/bilaspur/i.test(district)) return "[बिलासपुर प्राइवेट जॉब] ";
  if (/durg|bhilai/i.test(district)) return "[दुर्ग-भिलाई प्राइवेट जॉब] ";
  if (/korba/i.test(district)) return "[कोरबा प्राइवेट जॉब] ";
  if (/raigarh/i.test(district)) return "[रायगढ़ प्राइवेट जॉब] ";
  if (/bastar|jagdalpur/i.test(district)) return "[बस्तर प्राइवेट जॉब] ";
  return "[अन्य जिला प्राइवेट जॉब] ";
}

function makeSlug(title) {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 55) +
    "-" +
    Math.random().toString(36).slice(2, 7)
  );
}

async function fetchAndSync() {
  const today = new Date().toISOString().split("T")[0];

  // 1. Purani expired auto-fetched jobs ko clean karein (jinki last_date nikal chuki hai)
  await fetch(`${SUPABASE_URL}/rest/v1/jobs?last_date=lt.${today}&source_name=neq.Admin`, {
    method: "DELETE",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`
    }
  });

  // 2. Duplicate rokne ke liye maujooda URLs aur Titles nikaalein
  const existingRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=source_url,official_url,title`, {
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`
    }
  });
  const existingRows = existingRes.ok ? await existingRes.json() : [];
  const seenUrls = new Set();
  const seenTitles = new Set();
  for (const r of existingRows) {
    if (r.source_url) seenUrls.add(r.source_url);
    if (r.official_url) seenUrls.add(r.official_url);
    if (r.title) seenTitles.add(r.title.toLowerCase().trim());
  }

  const newJobs = [];
  const defaultLastDate = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const nowIso = new Date().toISOString();

  for (const feed of FEEDS) {
    try {
      const res = await fetch(feed.url, { headers: { "User-Agent": "Mozilla/5.0" } });
      const xml = await res.text();
      const items = xml.split("<item>").slice(1, 10);

      for (const item of items) {
        const rawTitle = extractTag(item, "title");
        const title = rawTitle.replace(/\s-\s[^-]+$/, "").trim();
        const link = extractTag(item, "link");
        const source = extractTag(item, "source") || feed.source_name;

        if (!title || !link) continue;
        if (seenUrls.has(link) || seenTitles.has(title.toLowerCase())) continue;

        // CG-specific categories mein bahar ke rajyon ki khabar filter karein
        if (feed.requireCG && !CG_KEYWORDS.test(title)) continue;

        seenUrls.add(link);
        seenTitles.add(title.toLowerCase());

        const district = feed.district === "All India" ? "All India" : detectDistrict(title, feed.district);
        const privatePrefix = feed.board === "private" ? getPrivateTag(district) : "";

        // Title se post count nikalne ki koshish (e.g. "450 Posts" ya "1200 Vacancies")
        const postMatch = title.match(/(\d{1,6})\s*(posts?|vacanc(?:y|ies)|पद)/i);
        const postsCount = postMatch ? `${postMatch[1]} पद` : "नोटिफिकेशन देखें";

        newJobs.push({
          title,
          slug: makeSlug(title),
          board: feed.board,
          district,
          department: `${feed.department} (${source})`,
          posts: postsCount,
          qualification: "10th / 12th / Graduate (नोटिफिकेशन देखें)",
          salary: "नियमानुसार",
          age_limit: "18 - 40 वर्ष",
          selection_process: "लिखित परीक्षा / मेरिट / साक्षात्कार",
          application_start: today,
          last_date: defaultLastDate,
          summary: `${privatePrefix}${title} — आधिकारिक सूचना और आवेदन विवरण के लिए नीचे दिए गए लिंक पर जाएं।`,
          details: `${title}\n\nप्रकाशित स्रोत: ${source}\nजिला / क्षेत्र: ${district}\n\nमहत्वपूर्ण सूचना: यह अपडेट आधिकारिक भर्ती समाचार फीड से लिया गया है। आवेदन करने से पहले संबंधित विभाग/कंपनी के आधिकारिक पोर्टल पर अंतिम तिथि और पात्रता की पुष्टि जरूर करें।`,
          official_url: link,
          source_name: source,
          source_url: link,
          status: "published",
          discovered_at: nowIso,
          published_at: nowIso
        });
      }
    } catch (err) {
      console.error(`Failed feed ${feed.board}:`, err.message);
    }
  }

  console.log(`Found ${newJobs.length} clean new jobs to insert.`);

  if (newJobs.length === 0) {
    console.log("All jobs are already up to date!");
    return;
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/jobs`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(newJobs)
  });

  if (!response.ok) {
    console.error("Supabase Insert Error:", await response.text());
    process.exit(1);
  }

  console.log(`Successfully inserted ${newJobs.length} clean jobs into Supabase!`);
}

fetchAndSync();
