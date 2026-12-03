import crypto from "node:crypto";
import https from "node:https";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY.");
  process.exit(1);
}

const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 22000);
const MAX_RETRIES = Number(process.env.FETCH_RETRIES || 2);
const DEFAULT_USER_AGENT =
  process.env.SCANNER_USER_AGENT ||
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

const insecureLegacyAgent = new https.Agent({
  rejectUnauthorized: false,
  keepAlive: true,
  secureOptions:
    (crypto.constants.SSL_OP_LEGACY_SERVER_CONNECT || 0) |
    (crypto.constants.SSL_OP_ALLOW_UNSAFE_LEGACY_RENEGOTIATION || 0),
});

const sbHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cleanText(html = "") {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#039;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function resolveUrl(baseUrl, href) {
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return null;
  }
}

function makeSlug(title = "") {
  const base = String(title)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return `${base || "cg-rojgar-update"}-${Math.random().toString(36).slice(2, 7)}`;
}

function detectPostType(text = "", fallback = "job") {
  const t = text.toLowerCase();
  if (/answer\s*key|model\s*answer|उत्तर\s*कुंजी|दावा\s*आपत्ति/.test(t)) return "answer_key";
  if (/admit\s*card|hall\s*ticket|call\s*letter|प्रवेश\s*पत्र/.test(t)) return "admit_card";
  if (/result|merit\s*list|selection\s*list|score\s*card|परिणाम|चयन\s*सूची/.test(t)) return "result";
  if (/syllabus|exam\s*pattern|पाठ्यक्रम/.test(t)) return "syllabus";
  return fallback || "job";
}

function selectWritingStyle(postType) {
  const map = {
    job: "detailed_professional",
    result: "exam_oriented_informative",
    admit_card: "step_by_step_guide",
    answer_key: "question_answer",
    syllabus: "simple_hindi_explainer",
  };
  return map[postType] || "detailed_professional";
}

function normalizeBoard(rawBoard = "", postType = "job") {
  if (["result", "admit_card", "answer_key"].includes(postType)) return "admit_result";
  const b = String(rawBoard || "").trim().toLowerCase();
  if (["cg_govt", "samvida", "central", "private", "admit_result"].includes(b)) return b;
  if (b === "admitresult") return "admit_result";
  return "cg_govt";
}

function extractCandidateLinks(html, baseUrl) {
  const results = [];
  const seen = new Set();
  const anchorRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  let match;
  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = match[1]?.trim();
    const rawLabel = cleanText(match[2] || "");
    if (
      !rawHref ||
      rawHref.startsWith("javascript:") ||
      rawHref.startsWith("mailto:") ||
      rawHref.startsWith("tel:") ||
      rawHref.startsWith("#")
    ) {
      continue;
    }

    const fullUrl = resolveUrl(baseUrl, rawHref);
    if (!fullUrl || seen.has(fullUrl)) continue;

    const combined = `${rawLabel} ${fullUrl}`.toLowerCase();
    const looksRelevant =
      /recruit|vacancy|bharti|job|notification|admit|result|syllabus|answer|exam|samvida|rojgar|career|tender|walk.?in|pdf/.test(
        combined
      );

    if (looksRelevant && rawLabel.length >= 6) {
      seen.add(fullUrl);
      results.push({
        title: rawLabel.slice(0, 240),
        apply_url: fullUrl,
        source_url: fullUrl,
      });
    }
  }
  return results.slice(0, 30);
}

function fetchViaHttpsAgent(targetUrl, timeoutMs = FETCH_TIMEOUT_MS, maxRedirects = 5) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (payload) => {
      if (!settled) {
        settled = true;
        resolve(payload);
      }
    };

    const requestOnce = (currentUrl, redirectsLeft) => {
      let parsed;
      try {
        parsed = new URL(currentUrl);
      } catch {
        return finish({ ok: false, bodyText: "", error: "Invalid URL" });
      }

      const options = {
        protocol: parsed.protocol,
        hostname: parsed.hostname,
        port: parsed.port || (parsed.protocol === "https:" ? 443 : 80),
        path: `${parsed.pathname || "/"}${parsed.search || ""}`,
        method: "GET",
        agent: parsed.protocol === "https:" ? insecureLegacyAgent : undefined,
        headers: {
          "User-Agent": DEFAULT_USER_AGENT,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "hi-IN,hi;q=0.9,en-US;q=0.8,en;q=0.7",
          Connection: "close",
        },
      };

      const req = https.request(options, (res) => {
        const status = res.statusCode || 0;
        const location = res.headers?.location;

        if ([301, 302, 303, 307, 308].includes(status) && location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = resolveUrl(currentUrl, location);
          if (nextUrl) {
            requestOnce(nextUrl, redirectsLeft - 1);
            return;
          }
        }

        let raw = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          raw += chunk;
        });
        res.on("end", () => {
          if (status >= 200 && status < 300) {
            finish({ ok: true, bodyText: raw, error: null });
          } else {
            finish({
              ok: false,
              bodyText: "",
              error: `HTTP ${status} ${res.statusMessage || ""}`.trim(),
            });
          }
        });
      });

      req.setTimeout(timeoutMs, () => {
        req.destroy(new Error(`Timeout after ${timeoutMs}ms`));
      });

      req.on("error", (err) => {
        const code = err?.code ? ` (${err.code})` : "";
        finish({
          ok: false,
          bodyText: "",
          error: `${err?.message || "Fetch error"}${code}`,
        });
      });

      req.end();
    };

    requestOnce(targetUrl, maxRedirects);
  });
}

async function fetchWithRetry(url) {
  let lastResult = { ok: false, bodyText: "", error: "Unknown error" };
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const res = await fetchViaHttpsAgent(url, FETCH_TIMEOUT_MS);
    if (res.ok) return res;
    lastResult = res;
    if (/HTTP 403/i.test(res.error || "")) {
      break;
    }
    if (attempt < MAX_RETRIES) {
      await sleep(1200 * attempt);
    }
  }
  return lastResult;
}

async function sbSelect(table, query = "") {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}${query}`, {
    headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Supabase GET ${table} failed (${res.status}): ${txt.slice(0, 200)}`);
  }
  return res.json();
}

async function getExistingSets() {
  const existingUrls = new Set();
  const existingTitles = new Set();
  try {
    const data = await sbSelect(
      "jobs",
      "?select=title,source_url,official_url,notification_pdf_url&limit=5000"
    );
    for (const row of data || []) {
      if (row.source_url) existingUrls.add(String(row.source_url).trim());
      if (row.official_url) existingUrls.add(String(row.official_url).trim());
      if (row.notification_pdf_url) existingUrls.add(String(row.notification_pdf_url).trim());
      if (row.title) existingTitles.add(String(row.title).toLowerCase().replace(/\s+/g, " ").trim());
    }
  } catch (err) {
    console.warn("⚠️ Prefetch existing jobs warning:", err.message);
  }
  return { existingUrls, existingTitles };
}

async function insertJobSafe(record) {
  const payload = { ...record };
  for (let i = 0; i < 6; i++) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify([payload]),
    });
    if (res.ok) return { ok: true };
    const errText = await res.text();
    if (errText.includes("23505") || /duplicate key/i.test(errText)) {
      return { ok: false, duplicate: true };
    }
    const colMatch = errText.match(/column "([^"]+)"/i) || errText.match(/'([^']+)' column/i);
    if (colMatch && colMatch[1] && colMatch[1] in payload) {
      delete payload[colMatch[1]];
      continue;
    }
    return { ok: false, duplicate: false, error: errText.slice(0, 220) };
  }
  return { ok: false, duplicate: false, error: "Insert retry exhausted" };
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
    error_message: summary.errors.length > 0 ? summary.errors.join(" | ").slice(0, 1500) : null,
  };
  await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST",
    headers: sbHeaders,
    body: JSON.stringify([payload]),
  }).catch(() => {});
}

async function runScanner() {
  console.log("🚀 Starting Smooth CG Rojgar Update Job Scanner...");

  const allSources = await sbSelect("job_sources", "?select=*");
  const enabledSources = (allSources || []).filter((s) =>
    typeof s.is_enabled === "boolean" ? s.is_enabled : Boolean(s.enabled)
  );

  console.log(`📊 Sources summary: ${enabledSources.length} enabled out of ${allSources.length} total.`);

  if (enabledSources.length === 0) {
    await writeScannerLog({
      newPending: 0,
      duplicatesSkipped: 0,
      enabledCount: 0,
      totalCount: allSources.length,
      errors: ["0 sources enabled in job_sources"],
    });
    return;
  }

  const { existingUrls, existingTitles } = await getExistingSets();
  let newPending = 0;
  let duplicatesSkipped = 0;
  const errors = [];

  for (const src of enabledSources) {
    const sourceName = src.name || src.title || `Source #${src.id}`;
    const targetUrl = src.url || src.source_url;

    if (!targetUrl) {
      errors.push(`${sourceName}: missing URL`);
      continue;
    }

    console.log(`🔍 Scanning: ${sourceName} (${targetUrl})`);
    const res = await fetchWithRetry(targetUrl);
    if (!res.ok) {
      const msg = `${sourceName}: ${res.error}`;
      console.error(`❌ ${msg}`);
      errors.push(msg);
      await sleep(500);
      continue;
    }

    const candidates = extractCandidateLinks(res.bodyText, targetUrl);
    for (const item of candidates) {
      const normTitle = item.title.toLowerCase().replace(/\s+/g, " ").trim();
      if (
        existingUrls.has(item.source_url) ||
        existingUrls.has(item.apply_url) ||
        existingTitles.has(normTitle)
      ) {
        duplicatesSkipped++;
        continue;
      }

      const detectedType = detectPostType(`${item.title} ${item.source_url}`, src.post_type || "job");
      const isPdf = /\.pdf(\?|$)/i.test(item.source_url);

      const jobRecord = {
        title: item.title,
        slug: makeSlug(item.title),
        department: src.department || sourceName,
        district: src.district || "All Chhattisgarh",
        board: normalizeBoard(src.board, detectedType),
        post_type: detectedType,
        writing_style: selectWritingStyle(detectedType),
        posts: "Not Verified",
        qualification: "Not Verified",
        salary: "Not Verified",
        age_limit: "Not Verified",
        application_fee: "Not Verified",
        selection_process: "Not Verified",
        required_documents: "Not Verified",
        notification_pdf_url: isPdf ? item.source_url : null,
        summary: `${item.title} — ${sourceName} से प्राप्त आधिकारिक लिंक। Admin सत्यापन के बाद विस्तृत विवरण प्रकाशित होगा।`,
        details: `स्रोत विभाग: ${sourceName}\nआधिकारिक लिंक: ${item.apply_url}\nनोट: किसी भी जानकारी का अनुमान नहीं लगाया गया है; प्रकाशित करने से पहले आधिकारिक PDF से पुष्टि करें।`,
        official_url: item.apply_url,
        source_name: sourceName,
        source_url: item.source_url,
        fact_check_status: "pending_verification",
        status: "pending",
      };

      const ins = await insertJobSafe(jobRecord);
      if (ins.ok) {
        existingUrls.add(item.source_url);
        existingTitles.add(normTitle);
        newPending++;
      } else if (ins.duplicate) {
        duplicatesSkipped++;
      } else {
        errors.push(`${sourceName}: ${ins.error}`);
      }
    }

    await sleep(600);
  }

  console.log(
    `✅ Scan finished. New Pending: ${newPending} | Duplicates Skipped: ${duplicatesSkipped} | Errors: ${errors.length}`
  );
  await writeScannerLog({
    newPending,
    duplicatesSkipped,
    enabledCount: enabledSources.length,
    totalCount: allSources.length,
    errors,
  });
}

runScanner().catch((err) => {
  console.error("💥 Fatal scanner error:", err);
  process.exit(1);
});
