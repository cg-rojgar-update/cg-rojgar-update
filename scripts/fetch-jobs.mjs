const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const FEEDS = [
  {
    url: "https://news.google.com/rss/search?q=CGPSC+OR+%22CG+Police%22+OR+%22Bilaspur+High+Court%22+recruitment+vacancy+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CGPSC / High Court / CG Police",
    source_name: "CGPSC & Police News"
  },
  {
    url: "https://news.google.com/rss/search?q=%22CG+Vyapam%22+OR+Chhattisgarh+govt+job+vacancy+recruitment+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CG Vyapam & State Depts",
    source_name: "CG Vyapam News"
  },
  {
    url: "https://news.google.com/rss/search?q=Chhattisgarh+samvida+OR+collectorate+OR+CMHO+OR+NHM+vacancy+recruitment+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "samvida",
    district: "All Chhattisgarh",
    department: "जिला प्रशासन / CMHO / संविदा भर्ती",
    source_name: "CG District Samvida"
  },
  {
    url: "https://news.google.com/rss/search?q=SSC+OR+Railway+RRB+OR+India+Post+GDS+recruitment+notification+when:10d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "central",
    district: "All India",
    department: "Central Govt (SSC / Railway / Defence)",
    source_name: "Central Govt Jobs"
  },
  {
    url: "https://news.google.com/rss/search?q=Raipur+OR+Bilaspur+OR+Durg+Bhilai+walk+in+interview+private+job+vacancy+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "private",
    district: "Raipur",
    department: "CG Private Companies & Walk-In",
    source_name: "CG Private Jobs"
  },
  {
    url: "https://news.google.com/rss/search?q=CGPSC+OR+%22CG+Vyapam%22+OR+SSC+%22admit+card%22+OR+result+when:10d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "admit_result",
    district: "All Chhattisgarh",
    department: "Exam Cell / Admit Card & Result",
    source_name: "Admit Card & Results"
  }
];

const CG_DISTRICTS = [
  "Raipur", "Bilaspur", "Durg", "Korba", "Raigarh", "Bastar", "Rajnandgaon",
  "Surguja", "Janjgir-Champa", "Mahasamund", "Dhamtari", "Kanker", "Kabirdham",
  "Balod", "Baloda Bazar", "Bemetara", "Gariaband", "Mungeli", "Surajpur",
  "Balrampur", "Jashpur", "Koriya", "Kondagaon", "Dantewada", "Sukma",
  "Bijapur", "Narayanpur", "Sakti", "Sarangarh", "Khairagarh", "Manendragarh"
];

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
    if (new RegExp(`\\b${dist}\\b`, "i").test(text)) return dist;
  }
  return fallback;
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
  // 1. Pehle se Supabase mein maujood URLs aur Titles nikaalein taaki duplicate na ho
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
  const today = new Date().toISOString().split("T")[0];
  const defaultLastDate = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const nowIso = new Date().toISOString();

  for (const feed of FEEDS) {
    try {
      const res = await fetch(feed.url, { headers: { "User-Agent": "Mozilla/5.0" } });
      const xml = await res.text();
      const items = xml.split("<item>").slice(1, 9);

      for (const item of items) {
        const rawTitle = extractTag(item, "title");
        const title = rawTitle.replace(/\s-\s[^-]+$/, "").trim();
        const link = extractTag(item, "link");
        const source = extractTag(item, "source") || feed.source_name;

        if (!title || !link) continue;
        if (seenUrls.has(link) || seenTitles.has(title.toLowerCase())) continue;

        seenUrls.add(link);
        seenTitles.add(title.toLowerCase());

        const district = feed.district === "All India" ? "All India" : detectDistrict(title, feed.district);
        const privatePrefix = feed.board === "private" ? "[रायपुर प्राइवेट जॉब] " : "";

        newJobs.push({
          title,
          slug: makeSlug(title),
          board: feed.board,
          district,
          department: `${feed.department} (${source})`,
          posts: "नोटिफिकेशन देखें",
          qualification: "10th / 12th / Graduate (नोटिफिकेशन देखें)",
          salary: "नियमानुसार",
          age_limit: "18 - 40 वर्ष",
          selection_process: "लिखित परीक्षा / मेरिट / साक्षात्कार",
          application_start: today,
          last_date: defaultLastDate,
          summary: `${privatePrefix}${title} — पूरी जानकारी और आवेदन लिंक के लिए आधिकारिक नोटिफिकेशन देखें।`,
          details: `${title}\n\nस्रोत: ${source}\n\nआवेदन करने से पहले संबंधित विभाग/कंपनी के आधिकारिक पोर्टल और नोटिफिकेशन से सभी तिथियों और योग्यताओं की पुष्टि जरूर करें।`,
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

  console.log(`Found ${newJobs.length} new jobs to insert.`);

  if (newJobs.length === 0) {
    console.log("All jobs are already up to date!");
    return;
  }

  // Bina on_conflict ke direct insert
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

  console.log(`Successfully inserted ${newJobs.length} new jobs into Supabase!`);
}

fetchAndSync();
