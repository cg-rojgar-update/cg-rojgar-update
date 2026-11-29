const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const FEEDS = [
  {
    url: "https://www.freejobalert.com/chhattisgarh-government-jobs/feed/",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CG Govt / Vyapam / District",
    source_name: "FreeJobAlert CG"
  },
  {
    url: "https://www.freejobalert.com/ssc-jobs/feed/",
    board: "central",
    district: "All India",
    department: "SSC / Central Govt",
    source_name: "FreeJobAlert SSC"
  },
  {
    url: "https://www.freejobalert.com/railway-jobs/feed/",
    board: "central",
    district: "All India",
    department: "Indian Railways (RRB)",
    source_name: "FreeJobAlert Railway"
  }
];

function extractTag(xml, tag) {
  const match = xml.match(
    new RegExp(`<${tag}[^>]*><!\\[CDATA\\[([\\s\\S]*?)\\]\\]><\\/${tag}>|<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i")
  );
  return (match ? (match[1] || match[2] || "") : "").replace(/<[^>]+>/g, "").trim();
}

function makeSlug(title) {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) +
    "-" +
    Math.random().toString(36).slice(2, 7)
  );
}

async function fetchAndSync() {
  const allJobs = [];
  const today = new Date().toISOString().split("T")[0];
  const defaultLastDate = new Date(Date.now() + 25 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];
  const nowIso = new Date().toISOString();

  for (const feed of FEEDS) {
    try {
      const res = await fetch(feed.url, { headers: { "User-Agent": "Mozilla/5.0" } });
      const xml = await res.text();
      const items = xml.split("<item>").slice(1, 11);

      for (const item of items) {
        const title = extractTag(item, "title");
        const link = extractTag(item, "link");
        const desc = extractTag(item, "description").slice(0, 300);

        if (!title || !link) continue;

        let board = feed.board;
        if (/samvida|collector|cmho|nhm|sages|swami atmanand|zila/i.test(title)) {
          board = "samvida";
        } else if (/admit card|result|answer key|merit list/i.test(title)) {
          board = "admit_result";
        }

        allJobs.push({
          title,
          slug: makeSlug(title),
          board,
          district: feed.district,
          department: feed.department,
          posts: "Various",
          qualification: "10th / 12th / Graduate (Check Notification)",
          salary: "As per Govt Rules",
          age_limit: "18 - 40 Years",
          selection_process: "Written Exam / Merit / Interview",
          application_start: today,
          last_date: defaultLastDate,
          summary: desc || title,
          details: `${title}\n\n${desc}\n\nआवेदन करने से पहले आधिकारिक नोटिफिकेशन PDF जरूर जाँचें।`,
          official_url: link,
          source_name: feed.source_name,
          source_url: feed.url,
          status: "published",
          discovered_at: nowIso,
          published_at: nowIso
        });
      }
    } catch (err) {
      console.error(`Failed feed ${feed.url}:`, err.message);
    }
  }

  if (allJobs.length === 0) {
    console.log("No jobs fetched.");
    return;
  }

  const response = await fetch(`${SUPABASE_URL}/rest/v1/jobs?on_conflict=official_url`, {
    method: "POST",
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      "Content-Type": "application/json",
      Prefer: "resolution=ignore-duplicates"
    },
    body: JSON.stringify(allJobs)
  });

  if (!response.ok) {
    console.error("Supabase Insert Error:", await response.text());
    process.exit(1);
  }

  console.log(`Successfully synced ${allJobs.length} jobs!`);
}

fetchAndSync();
