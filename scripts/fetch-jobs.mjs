import crypto from "node:crypto";

// Indian Govt websites ke weak SSL certificates ko allow karne ke liye
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TELEGRAM_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

// Agar aap chahte hain ki jobs bina Admin approval ke seedha website par live hon, toh ise "published" rakhein.
// Agar pehle Admin panel mein check karna hai, toh ise "pending" kar dein.
const DEFAULT_JOB_STATUS = process.env.DEFAULT_JOB_STATUS || "published";

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY.");
  process.exit(1);
}

const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 25000);
const MAX_RETRIES = Number(process.env.FETCH_RETRIES || 3);

// Real Chrome Browser User-Agent taaki Govt websites block na karein
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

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
  return decodeEntities(
    String(html)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<!--[\s\S]*?-->/gi, " ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .trim();
}

function makeSlug(title, url) {
  const base =
    String(title || "recruitment")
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
  return (
    {
      job: "detailed_professional",
      result: "exam_oriented_informative",
      admit_card: "step_by_step_guide",
      answer_key: "question_answer",
      syllabus: "simple_hindi_explainer",
    }[postType] || "detailed_professional"
  );
}

function sourceBoard(source, postType) {
  if (postType !== "job") return "admit_result";
  const category = String(source.category || source.board || "").toLowerCase().trim();
  const name = String(source.name || "").toLowerCase();
  if (/samvida|contract|संविदा/.test(category) || /nhm|samvida|संविदा/.test(name)) return "samvida";
  if (/private|निजी/.test(category) || /apna|ncs|national career|indeed|naukri|workindia/.test(name)) return "private";
  if (/central|all india|national/.test(category) || /upsc|ssc|railway|india post|employment news/.test(name))
    return "central";
  if (/cg_govt|state|chhattisgarh|छत्तीसगढ़/.test(category)) return "cg_govt";
  try {
    if (/(^|\.)cg\.gov\.in$|(^|\.)cgstate\.gov\.in$/i.test(new URL(source.url || source.source_url).hostname))
      return "cg_govt";
  } catch {}
  return "cg_govt"; // Default fallback taaki valid CG jobs skip na hon
}

const CG_LOCATIONS =
  /\b(raipur|bilaspur|durg|bhilai|korba|raigarh|jagdalpur|bastar|sukma|kanker|kondagaon|dhamtari|mahasamund|rajnandgaon|balod|bemetara|kawardha|kabirdham|mungeli|janjgir|champa|surajpur|surguja|ambikapur|jashpur|gariaband|balodabazar|baloda bazar|manendragarh|mohla|khairagarh|chhattisgarh|chattisgarh|छत्तीसगढ़|रायपुर|बिलासपुर|दुर्ग|भिलाई|कोरबा|जगदलपुर)\b/i;

const GENERIC_PATH =
  /\/(jobs-in-[^/]+|[^/]*jobs?[-_](?:in|for)[^/]*|full[_-]?time[-_]?jobs|part[_-]?time[-_]?jobs|female[-_]?jobs|women[-_]?jobs|freshers[-_]?jobs|work[-_]?from[-_]?home[-_]?jobs|career[-_]?center|job[-_]?fairs?|tenders?|recruitmentrules|gazzette?notifications|all-notification|question-papers?)(?:\/|$)/i;
const GENERIC_TITLE =
  /^(jobs?|vacancies|career|careers|recruitment|notifications?|सूचनाएँ?|नोटिस|tenders?|question papers?|provisional answer key|job fairs?|find candidates|post new jobs|find career center)$/i;
const EXCLUDE_TERMS =
  /\b(tender|e-?tender|security audit|audit report|newsletter|competition|letter writing|gazette|recruitment rules|career center|job fair|training document|blacklisted entities|question papers?)\b/i;

function inferCgDistrict(text = "") {
  const t = String(text).toLowerCase();
  const map = [
    ["Bhilai", "Durg"],
    ["Durg", "Durg"],
    ["Raipur", "Raipur"],
    ["Bilaspur", "Bilaspur"],
    ["Korba", "Korba"],
    ["Raigarh", "Raigarh"],
    ["Jagdalpur", "Bastar"],
    ["Bastar", "Bastar"],
    ["Sukma", "Sukma"],
    ["Kanker", "Kanker"],
    ["Kondagaon", "Kondagaon"],
    ["Dhamtari", "Dhamtari"],
    ["Mahasamund", "Mahasamund"],
    ["Rajnandgaon", "Rajnandgaon"],
    ["Balod", "Balod"],
    ["Bemetara", "Bemetara"],
    ["Kawardha", "Kabirdham"],
    ["Kabirdham", "Kabirdham"],
    ["Mungeli", "Mungeli"],
    ["Janjgir", "Janjgir-Champa"],
    ["Champa", "Janjgir-Champa"],
    ["Surajpur", "Surajpur"],
    ["Ambikapur", "Surguja"],
    ["Surguja", "Surguja"],
    ["Jashpur", "Jashpur"],
    ["Gariaband", "Gariaband"],
    ["Balodabazar", "Baloda Bazar"],
    ["Baloda Bazar", "Baloda Bazar"],
    ["Manendragarh", "Manendragarh-Chirmiri-Bharatpur"],
    ["Khairagarh", "Khairagarh-Chhuikhadan-Gandai"],
  ];
  for (const [city, district] of map) {
    if (t.includes(city.toLowerCase())) return district;
  }
  return null;
}

const VACANCY_TERMS =
  /\b(recruitment|vacancy|vacancies|bharti|appointment|advertisement|notification|walk.?in|apply online|application form|shortlisted|merit list|admit card|hall ticket|answer key|result|syllabus|selection list|post|posts)\b|भर्ती|रिक्ति|विज्ञापन|नियुक्ति|प्रवेश पत्र|परिणाम|मेरिट सूची|उत्तर कुंजी|पद/i;

function extractCandidateLinks(html, baseUrl, source) {
  const results = [];
  const seen = new Set();
  const anchorRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const baseHost = new URL(baseUrl).hostname.replace(/^www\./, "");
  let match;

  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = decodeEntities(match[1] || "").trim();
    const title = cleanText(match[2] || "").slice(0, 240);
    if (!rawHref || !title || title.length < 6 || GENERIC_TITLE.test(title)) continue;
    if (/^(javascript:|mailto:|tel:|#)/i.test(rawHref)) continue;

    let url;
    try {
      url = new URL(rawHref, baseUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    const isOfficialPdf = /\.pdf$/i.test(url.pathname) && /\.(gov|nic)\.in$/i.test(url.hostname);
    if (url.hostname.replace(/^www\./, "") !== baseHost && !isOfficialPdf) continue;
    url.hash = "";
    const fullUrl = url.toString();
    if (seen.has(fullUrl) || GENERIC_PATH.test(url.pathname)) continue;

    const combined = `${title} ${url.pathname}`.replace(/[_-]+/g, " ");
    if (EXCLUDE_TERMS.test(combined) || !VACANCY_TERMS.test(combined)) continue;

    const postType = detectPostType(combined);
    const board = sourceBoard(source, postType);
    if (!board) continue;

    if (board === "private" && !CG_LOCATIONS.test(combined)) continue;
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
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8",
          "Accept-Language": "en-IN,en-GB;q=0.9,en-US;q=0.8,hi;q=0.7",
          "Cache-Control": "no-cache",
          Pragma: "no-cache",
          "Upgrade-Insecure-Requests": "1",
        },
        redirect: "follow",
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });
      if (!response.ok) {
        lastError = `HTTP ${response.status}`;
        if (response.status === 404) break;
      } else {
        const contentType = response.headers.get("content-type") || "";
        if (!/text\/html|application\/xhtml\+xml|application\/xml|text\/plain/i.test(contentType)) {
          return { ok: false, error: `Unsupported content type: ${contentType || "unknown"}` };
        }
        return { ok: true, bodyText: await response.text() };
      }
    } catch (error) {
      lastError = `${error.message || "Fetch error"}${error.cause?.code ? ` (${error.cause.code})` : ""}`;
    }
    if (attempt < MAX_RETRIES) await sleep(1500 * attempt);
  }
  return { ok: false, error: lastError };
}

async function sbSelect(table, query = "") {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!response.ok)
    throw new Error(`Supabase GET ${table} failed (${response.status}): ${(await response.text()).slice(0, 240)}`);
  return response.json();
}

async function getExistingSets() {
  const urls = new Set();
  const titles = new Set();
  const rows = [];
  for (let offset = 0; ; ) {
    const page = await sbSelect(
      "jobs",
      `?select=title,source_url,official_url,notification_pdf_url&order=id&limit=1000&offset=${offset}`
    );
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

async function sendTelegramAlert(job) {
  if (!TELEGRAM_BOT_TOKEN || !TELEGRAM_CHAT_ID) return;
  try {
    const siteUrl = `https://cg-rojgar-update.github.io/#job/${job.slug}`;
    const text =
      `📢 <b>नई भर्ती / अपडेट (CG Rojgar Update)</b>\n\n` +
      `📌 <b>${job.title}</b>\n` +
      `🏢 <b>विभाग:</b> ${job.department}\n` +
      `📍 <b>जिला:</b> ${job.district}\n\n` +
      `🔗 <b>पूरी जानकारी एवं आवेदन लिंक:</b>\n${siteUrl}\n\n` +
      `📄 <b>आधिकारिक लिंक:</b> ${job.official_url}`;

    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: TELEGRAM_CHAT_ID,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: false,
      }),
    });
  } catch (err) {
    console.warn("Telegram alert failed:", err.message);
  }
}

async function writeScannerLog(summary) {
  const payload = {
    run_source: "auto_job_scanner",
    ran_at: new Date().toISOString(),
    status: summary.errors.length === 0 ? "success" : "partial_or_failed",
    sources_checked: summary.enabledCount,
    new_pending_count: summary.newCount,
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
  console.log(`Starting CG Rojgar Update scanner (Status mode: ${DEFAULT_JOB_STATUS})...`);
  const allSources = await sbSelect("job_sources", "?select=*");
  const enabledSources = (allSources || []).filter((source) => source.is_enabled === true);
  console.log(`Sources enabled: ${enabledSources.length}/${allSources.length}`);

  if (!enabledSources.length) {
    await writeScannerLog({
      newCount: 0,
      duplicatesSkipped: 0,
      enabledCount: 0,
      errors: ["No sources enabled in job_sources table."],
    });
    return;
  }

  const { urls: existingUrls, titles: existingTitles } = await getExistingSets();
  let newCount = 0;
  let duplicatesSkipped = 0;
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
      console.warn(`⚠️ ${name} failed: ${page.error}`);
      errors.push(`${name}: ${page.error}`);
      continue;
    }

    let candidates;
    try {
      candidates = extractCandidateLinks(page.bodyText, targetUrl, source);
    } catch (error) {
      errors.push(`${name}: parsing failed: ${error.message}`);
      continue;
    }

    console.log(`✅ ${name}: ${candidates.length} qualifying candidate links.`);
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
        district:
          candidate.board === "private"
            ? inferCgDistrict(`${candidate.title} ${candidate.url}`) || "All Chhattisgarh"
            : candidate.board === "central"
              ? "All India"
              : source.district || "All Chhattisgarh",
        board: candidate.board,
        post_type: candidate.postType,
        writing_style: selectWritingStyle(candidate.postType),
        posts: "आधिकारिक विज्ञापन देखें",
        qualification: "आधिकारिक विज्ञापन देखें",
        salary: "नियमानुसार",
        age_limit: "नियमानुसार",
        application_fee: "नियमानुसार",
        selection_process: "आधिकारिक विज्ञापन देखें",
        required_documents: "आवश्यक दस्तावेज",
        notification_pdf_url: /\.pdf(?:[?#]|$)/i.test(candidate.url) ? candidate.url : null,
        summary: `${candidate.title} — ${name} द्वारा जारी नई सूचना। विस्तृत जानकारी और आवेदन के लिए नीचे दिए गए आधिकारिक लिंक पर जाएं।`,
        details: `विभाग / स्रोत: ${name}\nआधिकारिक लिंक: ${candidate.url}\n\nनोट: आवेदन करने से पहले आधिकारिक अधिसूचना (Notification) का अवलोकन अवश्य करें।`,
        official_url: candidate.url,
        source_name: name,
        source_url: candidate.url,
        status: DEFAULT_JOB_STATUS,
      };

      const inserted = await insertJob(record);
      if (inserted.ok) {
        existingUrls.add(candidate.url);
        existingTitles.add(normalizedTitle);
        newCount++;
        if (DEFAULT_JOB_STATUS === "published") {
          await sendTelegramAlert(record);
        }
      } else if (inserted.duplicate) {
        duplicatesSkipped++;
      } else {
        errors.push(`${name}: insert failed: ${inserted.error}`);
      }
    }
    await sleep(500);
  }

  console.log(`Done. New jobs=${newCount}; duplicates=${duplicatesSkipped}; errors=${errors.length}`);
  await writeScannerLog({ newCount, duplicatesSkipped, enabledCount: enabledSources.length, errors });
}

runScanner().catch(async (error) => {
  console.error("Fatal scanner error:", error);
  process.exit(1);
});
