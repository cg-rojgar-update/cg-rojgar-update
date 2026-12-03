import crypto from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY.");
  process.exit(1);
}

const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 22000);
const MAX_RETRIES = Number(process.env.FETCH_RETRIES || 2);
const USER_AGENT = process.env.SCANNER_USER_AGENT ||
  "Mozilla/5.0 (compatible; CGRojgarUpdateBot/1.0; +https://cg-rojgar-update.github.io/cg-rojgar-update/)";

const headers = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function decodeEntities(value = "") {
  return String(value)
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#039;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, " ")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

function cleanText(html = "") {
  return decodeEntities(String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function makeSlug(title, url) {
  const base = String(title || "recruitment")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 42) || "recruitment";
  const hash = crypto.createHash("sha256").update(String(url)).digest("hex").slice(0, 8);
  return `${base}-${hash}`;
}

function detectPostType(text = "") {
  const t = text.toLowerCase();
  if (/answer\s*key|model\s*answer|उत्तर\s*कुंजी|दावा\s*आपत्ति/.test(t)) return "answer_key";
  if (/admit\s*card|hall\s*ticket|call\s*letter|प्रवेश\s*पत्र/.test(t)) return "admit_card";
  if (/result|merit\s*list|selection\s*list|score\s*card|परिणाम|चयन\s*सूची/.test(t)) return "result";
  if (/syllabus|exam\s*pattern|पाठ्यक्रम/.test(t)) return "syllabus";
  return "job";
}

function selectWritingStyle(postType) {
  return ({
    job: "detailed_professional",
    result: "exam_oriented_informative",
    admit_card: "step_by_step_guide",
    answer_key: "question_answer",
    syllabus: "simple_hindi_explainer",
  })[postType] || "detailed_professional";
}

function sourceBoard(source, postType, title) {
  if (postType !== "job") return "admit_result";
  const category = String(source.category || source.board || "").toLowerCase().trim();
  const name = String(source.name || "").toLowerCase();
  if (/samvida|contract|संविदा/.test(category) || /nhm|samvida|संविदा/.test(name)) return "samvida";
  if (/private|निजी/.test(category) || /apna|ncs|national career|indeed|naukri|workindia/.test(name)) return "private";
  if (/central|all india|national/.test(category) || /upsc|ssc|railway|india post|employment news/.test(name)) return "central";
  if (/cg_govt|state|chhattisgarh|छत्तीसगढ़/.test(category)) return "cg_govt";
  try {
    if (/(^|\.)cg\.gov\.in$|(^|\.)cgstate\.gov\.in$/i.test(new URL(source.url || source.source_url).hostname)) return "cg_govt";
  } catch {}
  return null; // Unknown source classification must not silently become CG Govt.
}

const CG_LOCATIONS = /\b(raipur|bilaspur|durg|bhilai|korba|raigarh|jagdalpur|bastar|sukma|kanker|kondagaon|dhamtari|mahasamund|rajnandgaon|balod|bemetara|kawardha|kabirdham|mungeli|janjgir|champa|surajpur|surguja|ambikapur|jashpur|gariaband|balodabazar|baloda bazar|manendragarh|mohla|khairagarh|chhattisgarh|chattisgarh|छत्तीसगढ़|रायपुर|बिलासपुर|दुर्ग|भिलाई|कोरबा|जगदलपुर)\b/i;

const GENERIC_PATH = /\/(jobs-in-[^/]+|[^/]*jobs?[-_](?:in|for)[^/]*|full[_-]?time[-_]?jobs|part[_-]?time[-_]?jobs|female[-_]?jobs|women[-_]?jobs|freshers[-_]?jobs|work[-_]?from[-_]?home[-_]?jobs|career[-_]?center|job[-_]?fairs?|tenders?|recruitmentrules|gazzette?notifications|all-notification|question-papers?)(?:\/|$)/i;
const GENERIC_TITLE = /^(jobs?|vacancies|career|careers|recruitment|notifications?|सूचनाएँ?|नोटिस|tenders?|question papers?|provisional answer key|job fairs?|find candidates|post new jobs|find career center)$/i;
const EXCLUDE_TERMS = /\b(tender|e-?tender|security audit|audit report|newsletter|competition|letter writing|gazette|recruitment rules|career center|job fair|training document|blacklisted entities|question papers?)\b/i;
function inferCgDistrict(text = "") {
  const t = String(text).toLowerCase();
  const map = [
    ["Bhilai", "Durg"], ["Durg", "Durg"], ["Raipur", "Raipur"],
    ["Bilaspur", "Bilaspur"], ["Korba", "Korba"], ["Raigarh", "Raigarh"],
    ["Jagdalpur", "Bastar"], ["Bastar", "Bastar"], ["Sukma", "Sukma"],
    ["Kanker", "Kanker"], ["Kondagaon", "Kondagaon"], ["Dhamtari", "Dhamtari"],
    ["Mahasamund", "Mahasamund"], ["Rajnandgaon", "Rajnandgaon"], ["Balod", "Balod"],
    ["Bemetara", "Bemetara"], ["Kawardha", "Kabirdham"], ["Kabirdham", "Kabirdham"],
    ["Mungeli", "Mungeli"], ["Janjgir", "Janjgir-Champa"], ["Champa", "Janjgir-Champa"],
    ["Surajpur", "Surajpur"], ["Ambikapur", "Surguja"], ["Surguja", "Surguja"],
    ["Jashpur", "Jashpur"], ["Gariaband", "Gariaband"], ["Balodabazar", "Baloda Bazar"],
    ["Baloda Bazar", "Baloda Bazar"], ["Manendragarh", "Manendragarh-Chirmiri-Bharatpur"],
    ["Khairagarh", "Khairagarh-Chhuikhadan-Gandai"],
  ];
  for (const [city, district] of map) {
    if (t.includes(city.toLowerCase())) return district;
  }
  return null;
}

const VACANCY_TERMS = /\b(recruitment|vacancy|vacancies|bharti|appointment|advertisement|notification|walk.?in|apply online|application form|shortlisted|merit list|admit card|hall ticket|answer key|result|syllabus|selection list)\b|भर्ती|रिक्ति|विज्ञापन|नियुक्ति|प्रवेश पत्र|परिणाम|मेरिट सूची|उत्तर कुंजी/i;

function extractCandidateLinks(html, baseUrl, source) {
  const results = [];
  const seen = new Set();
  const anchorRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const baseHost = new URL(baseUrl).hostname.replace(/^www\./, "");
  let match;

  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = decodeEntities(match[1] || "").trim();
    const title = cleanText(match[2] || "").slice(0, 240);
    if (!rawHref || !title || title.length < 8 || GENERIC_TITLE.test(title)) continue;
    if (/^(javascript:|mailto:|tel:|#)/i.test(rawHref)) continue;

    let url;
    try { url = new URL(rawHref, baseUrl); } catch { continue; }
    if (!/^https?:$/.test(url.protocol)) continue;
    const isOfficialPdf = /\.pdf$/i.test(url.pathname) && /\.(gov|nic)\.in$/i.test(url.hostname);
    if (url.hostname.replace(/^www\./, "") !== baseHost && !isOfficialPdf) continue;
    url.hash = "";
    const fullUrl = url.toString();
    if (seen.has(fullUrl) || GENERIC_PATH.test(url.pathname)) continue;

    const combined = `${title} ${url.pathname}`.replace(/[_-]+/g, " ");
    if (EXCLUDE_TERMS.test(combined) || !VACANCY_TERMS.test(combined)) continue;

    const postType = detectPostType(combined);
    const board = sourceBoard(source, postType, title);
    if (!board) continue;

    // Private listings are accepted only when the individual link itself identifies a CG location.
    if (board === "private" && !CG_LOCATIONS.test(combined)) continue;

    // Generic category/search pages are not individual job notifications.
    if (/\/(jobs?|search|category|categories|career|careers)\/?$/i.test(url.pathname)) continue;

    seen.add(fullUrl);
    results.push({ title, url: fullUrl, postType, board });
  }
  return results.slice(0, 30);
}

async function fetchPage(url) {
  let lastError = "Unknown fetch error";
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "hi-IN,hi;q=0.9,en-US;q=0.8,en;q=0.7",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        if (response.status === 403 || response.status === 404) break;
      } else {
        const contentType = response.headers.get("content-type") || "";
        if (!/text\/html|application\/xhtml\+xml|application\/xml/i.test(contentType)) {
          return { ok: false, error: `Unsupported content type: ${contentType || "unknown"}` };
        }
        return { ok: true, bodyText: await response.text() };
      }
    } catch (error) {
      lastError = `${error.message || "Fetch error"}${error.cause?.code ? ` (${error.cause.code})` : ""}`;
    }
    if (attempt < MAX_RETRIES) await sleep(1000 * attempt);
  }
  return { ok: false, error: lastError };
}

async function sbSelect(table, query = "") {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok) throw new Error(`Supabase GET ${table} failed (${response.status}): ${(await response.text()).slice(0, 240)}`);
  return response.json();
}

async function getExistingSets() {
  const urls = new Set();
  const titles = new Set();
  const rows = [];
  for (let offset = 0; ; ) {
    const page = await sbSelect("jobs", `?select=title,source_url,official_url,notification_pdf_url&order=id&limit=1000&offset=${offset}`);
    if (!page.length) break;
    rows.push(...page);
    offset += page.length;
  }
  for (const row of rows || []) {
    for (const value of [row.source_url, row.official_url, row.notification_pdf_url]) {
      if (value) urls.add(String(value).trim());
    }
    if (row.title) titles.add(String(row.title).toLowerCase().replace(/\s+/g, " ").trim());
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
    status: summary.errors.length === 0 ? "success" : "partial_or_failed",
    sources_checked: summary.enabledCount,
    new_pending_count: summary.newPending,
    updated_jobs_count: 0,
    duplicates_skipped: summary.duplicatesSkipped,
    error_message: summary.errors.length ? summary.errors.join(" | ").slice(0, 1500) : null,
  };
  const response = await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST",
    headers,
    body: JSON.stringify([payload]),
  });
  if (!response.ok) console.warn("Scanner log write failed:", (await response.text()).slice(0, 200));
}

async function runScanner() {
  console.log("Starting validated CG Rojgar Update scanner.");
  const allSources = await sbSelect("job_sources", "?select=*");
  const enabledSources = (allSources || []).filter((source) => source.is_enabled === true);
  console.log(`Sources enabled: ${enabledSources.length}/${allSources.length}`);

  if (!enabledSources.length) {
    await writeScannerLog({
      newPending: 0, duplicatesSkipped: 0, enabledCount: 0,
      errors: ["No sources enabled. No jobs were scanned or inserted."],
    });
    return;
  }

  const { urls: existingUrls, titles: existingTitles } = await getExistingSets();
  let newPending = 0;
  let duplicatesSkipped = 0;
  let rejectedCandidates = 0;
  const errors = [];

  for (const source of enabledSources) {
    const name = source.name || `Source ${source.id}`;
    const targetUrl = source.url || source.source_url;
    if (!targetUrl) {
      errors.push(`${name}: missing URL`);
      continue;
    }

    const page = await fetchPage(targetUrl);
    if (!page.ok) {
      errors.push(`${name}: ${page.error}`);
      continue;
    }

    let candidates;
    try { candidates = extractCandidateLinks(page.bodyText, targetUrl, source); }
    catch (error) {
      errors.push(`${name}: parsing failed: ${error.message}`);
      continue;
    }

    console.log(`${name}: ${candidates.length} qualifying candidate links.`);
    for (const candidate of candidates) {
      const normalizedTitle = candidate.title.toLowerCase().replace(/\s+/g, " ").trim();
      if (existingUrls.has(candidate.url) || existingTitles.has(normalizedTitle)) {
        duplicatesSkipped++;
        continue;
      }

      const record = {
        title: candidate.title,
        slug: makeSlug(candidate.title, candidate.url),
        department: source.department || name,
        district: candidate.board === "private" ? (inferCgDistrict(`${candidate.title} ${candidate.url}`) || "All Chhattisgarh") : (candidate.board === "central" ? "All India" : (source.district || "All Chhattisgarh")),
        board: candidate.board,
        post_type: candidate.postType,
        writing_style: selectWritingStyle(candidate.postType),
        posts: "Not Verified",
        qualification: "Not Verified",
        salary: "Not Verified",
        age_limit: "Not Verified",
        application_fee: "Not Verified",
        selection_process: "Not Verified",
        required_documents: "Not Verified",
        notification_pdf_url: /\.pdf(?:[?#]|$)/i.test(candidate.url) ? candidate.url : null,
        summary: `${candidate.title} — ${name} से प्राप्त संभावित सूचना। पद, तिथि और पात्रता की पुष्टि Admin द्वारा आधिकारिक अधिसूचना से की जानी बाकी है।`,
        details: `स्रोत: ${name}\nस्रोत लिंक: ${candidate.url}\nसत्यापन स्थिति: Admin Review आवश्यक। Scanner ने पदों की संख्या, योग्यता, वेतन या अंतिम तिथि का अनुमान नहीं लगाया है।`,
        official_url: candidate.url,
        source_name: name,
        source_url: candidate.url,
        status: "pending",
      };

      const inserted = await insertJob(record);
      if (inserted.ok) {
        existingUrls.add(candidate.url);
        existingTitles.add(normalizedTitle);
        newPending++;
      } else if (inserted.duplicate) {
        duplicatesSkipped++;
      } else {
        errors.push(`${name}: insert failed: ${inserted.error}`);
      }
    }
    await sleep(400);
  }

  console.log(`Done. New pending=${newPending}; duplicates=${duplicatesSkipped}; errors=${errors.length}; generic/invalid links excluded by filters.`);
  await writeScannerLog({ newPending, duplicatesSkipped, enabledCount: enabledSources.length, errors });
  // Sab sources fail hon to GitHub Actions mein run lal dikhe.
  if (errors.length && !newPending && !duplicatesSkipped) {
    console.error(errors.join("\n"));
    process.exitCode = 1;
  }
}

runScanner().catch(async (error) => {
  console.error("Fatal scanner error:", error);
  process.exit(1);
});
                         
