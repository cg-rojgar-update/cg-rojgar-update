const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TG_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const SITE_URL = "https://cg-rojgar-update.github.io/cg-rojgar-update/";

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const DEFAULT_FEEDS = [
  {
    url: "https://news.google.com/rss/search?q=(PRSU+OR+CSVTU+OR+%22Atal+Bihari+Vajpayee+University%22+OR+%22Hemchand+Yadav+University%22+OR+%22Sant+Gahira+Guru%22+OR+%22Shaheed+Mahendra+Karma%22+OR+PSSOU)+(result+OR+%22exam+form%22+OR+%22time+table%22+OR+%22admit+card%22)+when:10d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "admit_result",
    district: "All Chhattisgarh",
    department: "CG University Exam Form & Result",
    source_name: "CG University Updates",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=(CGPSC+OR+%22CG+Police%22+OR+%22Bilaspur+High+Court%22+OR+Chhattisgarh)+(recruitment+OR+vacancy+OR+bharti)+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CGPSC / High Court / CG Police",
    source_name: "CGPSC & Police News",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=(%22CG+Vyapam%22+OR+%22Chhattisgarh+govt+job%22+OR+%22Chhattisgarh+recruitment%22+OR+CSPDCL+OR+%22CG+Forest%22)+(vacancy+OR+bharti+OR+notification)+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "CG Vyapam & State Depts",
    source_name: "CG Vyapam News",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=Chhattisgarh+(samvida+OR+collectorate+OR+CMHO+OR+NHM+OR+SAGES+OR+Anganwadi+OR+%22placement+camp%22+OR+%22rojgar+mela%22)+(vacancy+OR+bharti)+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "samvida",
    district: "All Chhattisgarh",
    department: "जिला प्रशासन / CMHO / संविदा / प्लेसमेंट",
    source_name: "CG District Samvida",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=(SSC+OR+%22Railway+RRB%22+OR+%22India+Post+GDS%22+OR+IBPS+OR+SBI+OR+PSU+OR+SECL+OR+SAIL+OR+NMDC)+recruitment+notification+when:12d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "central",
    district: "All India",
    department: "Central Govt & PSU (SSC / Railway / PSU)",
    source_name: "Central Govt & PSU",
    requireCG: false
  },
  {
    url: "https://news.google.com/rss/search?q=(Raipur+OR+Bilaspur+OR+Durg+OR+Bhilai+OR+Korba+OR+Raigarh+OR+Jagdalpur+OR+Ambikapur+OR+Rajnandgaon)+(%22walk+in%22+OR+%22private+job%22+OR+hiring+OR+vacancy)+when:15d&hl=en-IN&gl=IN&ceid=IN:en",
    board: "private",
    district: "Raipur",
    department: "CG Private Companies & Walk-In",
    source_name: "CG Private Jobs",
    requireCG: true
  },
  {
    url: "https://news.google.com/rss/search?q=(CGPSC+OR+%22CG+Vyapam%22+OR+SSC+OR+RRB)+(%22admit+card%22+OR+result+OR+%22answer+key%22)+when:10d&hl=en-IN&gl=IN&ceid=IN:en",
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

const CG_KEYWORDS = /chhattisgarh|cgpsc|vyapam|raipur|bilaspur|durg|bhilai|korba|raigarh|bastar|jagdalpur|rajnandgaon|surguja|ambikapur|janjgir|mahasamund|dhamtari|kanker|kabirdham|kawardha|balod|bemetara|gariaband|mungeli|surajpur|balrampur|jashpur|koriya|kondagaon|dantewada|sukma|bijapur|narayanpur|sakti|sarangarh|khairagarh|manendragarh|prsu|csvtu|abvv|sggu|pssou/i;

const sbHeaders = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=representation"
};

function getIstDateIso() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());
  return `${parts.find(p => p.type === "year")?.value}-${parts.find(p => p.type === "month")?.value}-${parts.find(p => p.type === "day")?.value}`;
}

function parseFlexibleDateToIso(raw) {
  if (!raw || typeof raw !== "string") return null;
  const s = raw.trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (m) {
    const dt = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (dt.getUTCFullYear() === Number(m[1]) && dt.getUTCMonth() === Number(m[2]) - 1 && dt.getUTCDate() === Number(m[3])) {
      return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
    }
    return null;
  }
  m = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
  if (m) {
    const day = Number(m[1]), month = Number(m[2]), year = Number(m[3]);
    const dt = new Date(Date.UTC(year, month - 1, day));
    if (dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return null;
}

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

function extractNotificationNo(text) {
  const m = String(text || "").match(/(?:advt\.?|notification|no\.?|क्रमांक|विज्ञापन)\s*(?:no\.?|नं\.?)?\s*[:\-]?\s*([A-Z0-9\/\-]{4,30})/i);
  return m ? m[1].trim() : null;
}

function normalizeTitleKey(title, dept = "") {
  const cleanTitle = String(title || "")
    .toLowerCase()
    .replace(/\b(apply online|notification|recruitment|vacancy|vacancies|last date|new|update|2025|2026|2027)\b/gi, " ")
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
  const cleanDept = String(dept || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().slice(0, 30);
  return `${cleanTitle}::${cleanDept}`;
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

async function fetchWithRetry(url, retries = 3, baseDelayMs = 1500) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; CGRojgarBot/2.0; +https://cg-rojgar-update.github.io/cg-rojgar-update/)",
          "Accept": "application/rss+xml, application/xml, text/xml, text/html;q=0.9, */*;q=0.8"
        },
        signal: AbortSignal.timeout(15000)
      });
      if (res.status === 429 || res.status === 503 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        if (attempt < retries) {
          await new Promise(r => setTimeout(r, baseDelayMs * attempt));
          continue;
        }
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise(r => setTimeout(r, baseDelayMs * attempt));
      }
    }
  }
  throw lastErr || new Error("Fetch failed");
}

async function loadDbEnabledSources() {
  try {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/job_sources?select=id,name,url,category,district,is_enabled,adapter_key&is_enabled=eq.true`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
    );
    if (!res.ok) return [];
    const rows = await res.json();
    const validBoards = new Set(["cg_govt", "samvida", "central", "private", "admit_result"]);
    return (rows || []).filter(r => r && /^https?:\/\//i.test(r.url || "")).map(r => ({
      dbSourceId: r.id,
      url: r.url.trim(),
      board: validBoards.has(r.category) ? r.category : "cg_govt",
      district: r.district || "All Chhattisgarh",
      department: r.name || "Official Source",
      source_name: r.name || "DB Source",
      requireCG: r.category !== "central"
    }));
  } catch (_) {
    return [];
  }
}

async function updateJobSourceStatus(sourceId, ok, errMsg = null) {
  if (!sourceId) return;
  const nowIso = new Date().toISOString();
  const patch = ok
    ? { last_checked_at: nowIso, last_success_at: nowIso, last_error: null, consecutive_failures: 0, updated_at: nowIso }
    : { last_checked_at: nowIso, last_error: String(errMsg || "Fetch failed").slice(0, 500), updated_at: nowIso };
  await fetch(`${SUPABASE_URL}/rest/v1/job_sources?id=eq.${encodeURIComponent(sourceId)}`, {
    method: "PATCH",
    headers: sbHeaders,
    body: JSON.stringify(patch)
  }).catch(() => {});
}

async function writeScannerLog(payload) {
  try {
    await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify([payload])
    });
  } catch (e) {
    console.error("Failed to write scanner_logs:", e.message);
  }
}

function formatTelegramCaption(job) {
  const postLink = `${SITE_URL}#job=${encodeURIComponent(String(job.id))}`;
  return [
    `📢 CG ROJGAR UPDATE`,
    ``,
    `${job.title}`,
    ``,
    `🔗 Poori Jankari: ${postLink}`,
    ``,
    `Apply karne se pehle official notification zaroor verify karein.`
  ].join("\n");
}

async function sendPublishedJobsToTelegram() {
  if (!TG_BOT_TOKEN || !TG_CHAT_ID) return;
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/jobs?select=id,slug,title,status,details&status=eq.published&order=created_at.desc&limit=25`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
  );
  if (!res.ok) return;
  const publishedRows = await res.json();
  let sentCount = 0;

  for (const job of publishedRows) {
    if (!job || job.slug === "site-master-config" || job.slug === "config-channel-links" || job.slug === "quiz-auto-bank") continue;
    const detailsStr = String(job.details || "");
    if (detailsStr.includes("[TG_SENT]")) continue;

    const tgRes = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: TG_CHAT_ID,
        text: formatTelegramCaption(job),
        disable_web_page_preview: false
      })
    });
    const tgData = await tgRes.json().catch(() => ({}));
    if (tgRes.ok && tgData.ok) {
      const nextDetails = detailsStr ? `${detailsStr}\n[TG_SENT]` : "[TG_SENT]";
      await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`, {
        method: "PATCH",
        headers: sbHeaders,
        body: JSON.stringify({ details: nextDetails })
      });
      sentCount++;
    }
  }
  console.log(`Telegram summary: ${sentCount} new message(s) sent.`);
}

function extractItemsFromResponse(bodyText, feed) {
  if (/<item>|<entry>/i.test(bodyText)) {
    const splitter = /<item>/i.test(bodyText) ? "<item>" : "<entry>";
    return bodyText.split(splitter).slice(1, 14).map(chunk => {
      const rawTitle = extractTag(chunk, "title");
      const title = rawTitle.replace(/\s-\s[^-]+$/, "").trim();
      let link = extractTag(chunk, "link");
      if (!link) {
        const hrefM = chunk.match(/<link[^>]*href=["']([^"']+)["']/i);
        if (hrefM) link = hrefM[1].trim();
      }
      const source = extractTag(chunk, "source") || feed.source_name;
      const pubDate = extractTag(chunk, "pubDate") || extractTag(chunk, "updated");
      return { title, link, source, pubDate };
    }).filter(x => x.title && x.link);
  }

  const results = [];
  const seen = new Set();
  const aRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = aRegex.exec(bodyText)) !== null) {
    try {
      const absUrl = new URL(m[1], feed.url).href;
      if (!/^https?:\/\//i.test(absUrl) || seen.has(absUrl)) continue;
      const label = m[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (label.length < 12) continue;
      if (!/(recruitment|vacancy|bharti|notification|advt|result|admit|exam|walk-in|interview|विज्ञापन|भर्ती|परिणाम)/i.test(`${label} ${absUrl}`)) continue;
      seen.add(absUrl);
      results.push({ title: label.slice(0, 180), link: absUrl, source: feed.source_name, pubDate: "" });
    } catch (_) {}
  }
  return results.slice(0, 12);
}

async function fetchAndSync() {
  const todayIst = getIstDateIso();
  const nowIso = new Date().toISOString();
  let updatedJobsCount = 0;
  let duplicatesSkipped = 0;
  let feedErrors = 0;
  const errorMessages = [];

  try {
    const listRes = await fetch(
      `${SUPABASE_URL}/rest/v1/jobs?select=id,slug,last_date,is_expired,status`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
    );
    const allJobs = listRes.ok ? await listRes.json() : [];
    for (const row of allJobs) {
      if (!row || row.slug === "site-master-config" || row.slug === "config-channel-links" || row.slug === "quiz-auto-bank") continue;
      const parsedDate = parseFlexibleDateToIso(String(row.last_date || ""));
      if (!parsedDate) continue;
      if (parsedDate < todayIst && !row.is_expired) {
        const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(row.id)}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify({ is_expired: true, expired_at: nowIso, updated_at: nowIso })
        });
        if (patchRes.ok) updatedJobsCount++;
      }
    }
  } catch (e) {
    feedErrors++;
    errorMessages.push(`Expiry check warning: ${e.message}`);
  }

  const existingRes = await fetch(
    `${SUPABASE_URL}/rest/v1/jobs?select=id,title,department,source_url,official_url,notification_no,recruitment_id,last_date,details`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
  );
  const existingRows = existingRes.ok ? await existingRes.json() : [];

  const byUrl = new Map();
  const byNotif = new Map();
  const byNormKey = new Map();

  for (const r of existingRows) {
    if (r.source_url) byUrl.set(r.source_url.trim(), r);
    if (r.official_url) byUrl.set(r.official_url.trim(), r);
    if (r.notification_no) byNotif.set(String(r.notification_no).trim().toLowerCase(), r);
    if (r.recruitment_id) byNotif.set(String(r.recruitment_id).trim().toLowerCase(), r);
    if (r.title) {
      const k = normalizeTitleKey(r.title, r.department);
      if (k && k !== "::") byNormKey.set(k, r);
    }
  }

  const dbSources = await loadDbEnabledSources();
  const activeFeeds = [...dbSources, ...DEFAULT_FEEDS];
  const newJobs = [];
  const defaultLastDate = new Date(Date.now() + 20 * 24 * 60 * 60 * 1000).toISOString().split("T")[0];

  for (const feed of activeFeeds) {
    try {
      const res = await fetchWithRetry(feed.url, 3, 1500);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bodyText = await res.text();
      const items = extractItemsFromResponse(bodyText, feed);
      await updateJobSourceStatus(feed.dbSourceId, true, null);

      for (const item of items) {
        const { title, link, source, pubDate } = item;
        if (!title || !link) continue;
        if (feed.requireCG && !feed.dbSourceId && !CG_KEYWORDS.test(title)) continue;

        const notifNo = extractNotificationNo(title);
        const normKey = normalizeTitleKey(title, feed.department);

        const matchedExisting =
          byUrl.get(link.trim()) ||
          (notifNo ? byNotif.get(notifNo.toLowerCase()) : null) ||
          byNormKey.get(normKey);

        if (matchedExisting) {
          const parsedItemDate = parseFlexibleDateToIso(pubDate) || null;
          if (parsedItemDate && parsedItemDate >= todayIst && (!matchedExisting.last_date || matchedExisting.last_date < parsedItemDate)) {
            await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(matchedExisting.id)}`, {
              method: "PATCH",
              headers: sbHeaders,
              body: JSON.stringify({ last_date: parsedItemDate, is_expired: false, expired_at: null, updated_at: nowIso })
            });
            updatedJobsCount++;
          } else {
            duplicatesSkipped++;
          }
          continue;
        }

        byUrl.set(link.trim(), { title });
        if (notifNo) byNotif.set(notifNo.toLowerCase(), { title });
        byNormKey.set(normKey, { title });

        const district = feed.district === "All India" ? "All India" : detectDistrict(title, feed.district);
        const privatePrefix = feed.board === "private" ? getPrivateTag(district) : "";
        const postMatch = title.match(/(\d{1,6})\s*(posts?|vacanc(?:y|ies)|पद)/i);
        const postsCount = postMatch ? `${postMatch[1]} पद` : "Not Available";

        newJobs.push({
          title,
          slug: makeSlug(title),
          board: feed.board,
          district,
          department: `${feed.department} (${source})`,
          notification_no: notifNo,
          posts: postsCount,
          qualification: "Not Available",
          salary: "Not Available",
          age_limit: "Not Available",
          application_fee: "Not Available",
          exam_date: "Not Available",
          notification_pdf_url: /\.pdf(\?|$)/i.test(link) ? link : null,
          required_documents: "Not Available",
          selection_process: "Not Available",
          application_start: todayIst,
          last_date: defaultLastDate,
          summary: `${privatePrefix}${title} — आधिकारिक सूचना और आवेदन विवरण के लिए नीचे दिए गए लिंक पर जाएं।`,
          details: `${title}\n\nप्रकाशित स्रोत: ${source}\nजिला / क्षेत्र: ${district}\n\nमहत्वपूर्ण सूचना: यह अपडेट स्वचालित फीड स्कैनर से Pending समीक्षा के लिए लाया गया है। प्रकाशित करने से पहले आधिकारिक अधिसूचना से सभी विवरण सत्यापित करें।`,
          official_url: link,
          source_name: source,
          source_url: link,
          status: "pending",
          is_expired: false,
          discovered_at: nowIso,
          updated_at: nowIso
        });
      }
    } catch (err) {
      feedErrors++;
      errorMessages.push(`${feed.source_name}: ${err.message}`);
      await updateJobSourceStatus(feed.dbSourceId, false, err.message);
      console.error(`Failed feed ${feed.source_name}:`, err.message);
    }
  }

  let insertedCount = 0;
  const rowErrors = [];
  for (const job of newJobs) {
    const response = await fetch(`${SUPABASE_URL}/rest/v1/jobs`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify([job])
    });
    if (response.ok) {
      insertedCount++;
    } else {
      const errText = await response.text();
      if (/23505|duplicate key/i.test(errText)) {
        duplicatesSkipped++;
      } else {
        rowErrors.push(errText.slice(0, 180));
      }
    }
  }

  await writeScannerLog({
    run_source: "github_action",
    status: (feedErrors === 0 && rowErrors.length === 0) ? "success" : (insertedCount > 0 ? "partial" : "failed"),
    sources_checked: activeFeeds.length,
    new_pending_count: insertedCount,
    updated_jobs_count: updatedJobsCount,
    duplicates_skipped: duplicatesSkipped,
    error_message: [...errorMessages, ...rowErrors].length ? [...errorMessages, ...rowErrors].join(" | ").slice(0, 1000) : null,
    details: { todayIst, dbSourcesCount: dbSources.length, feedErrors, rowErrorsCount: rowErrors.length }
  });

  await sendPublishedJobsToTelegram();
  console.log(`Sync complete! Added ${insertedCount} pending jobs, updated ${updatedJobsCount}, skipped ${duplicatesSkipped}.`);
}

fetchAndSync();
