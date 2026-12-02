import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY =
  process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error(
    "❌ Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY / SUPABASE_ANON_KEY in environment."
  );
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

const FETCH_TIMEOUT_MS = Number(process.env.FETCH_TIMEOUT_MS || 12000);
const DEFAULT_USER_AGENT =
  process.env.SCANNER_USER_AGENT ||
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function cleanText(html = "") {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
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

function extractCandidateLinks(html, baseUrl) {
  const results = [];
  const seen = new Set();
  const anchorRegex = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;

  let match;
  while ((match = anchorRegex.exec(html)) !== null) {
    const rawHref = match[1]?.trim();
    const rawLabel = cleanText(match[2] || "");

    if (!rawHref || rawHref.startsWith("javascript:") || rawHref.startsWith("#")) {
      continue;
    }

    const fullUrl = resolveUrl(baseUrl, rawHref);
    if (!fullUrl || seen.has(fullUrl)) continue;

    // भर्ती / नोटिफिकेशन / एडमिट कार्ड / रिजल्ट / सिलेबस से जुड़े संभावित लिंक छांटना
    const combined = `${rawLabel} ${fullUrl}`.toLowerCase();
    const looksRelevant =
      /recruit|vacancy|bharti|job|notification|admit|result|syllabus|answer|tender|exam|samvida|rojgar|pdf/.test(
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

  return results.slice(0, 25);
}

async function fetchWithDiagnostics(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      redirect: "follow",
      headers: {
        "User-Agent": DEFAULT_USER_AGENT,
        Accept:
          "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "hi-IN,hi;q=0.9,en-US;q=0.8,en;q=0.7",
      },
    });

    const bodyText = await response.text();
    return {
      ok: response.ok,
      status: response.status,
      statusText: response.statusText,
      bodyText,
      error: response.ok
        ? null
        : `HTTP ${response.status} ${response.statusText}`,
    };
  } catch (err) {
    const isTimeout = err?.name === "AbortError";
    const causeCode = err?.cause?.code ? ` (${err.cause.code})` : "";
    return {
      ok: false,
      status: null,
      statusText: "",
      bodyText: "",
      error: isTimeout
        ? `Timeout after ${FETCH_TIMEOUT_MS}ms`
        : `${err?.message || "Fetch error"}${causeCode}`,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function getExistingUrlSet() {
  const existing = new Set();
  const { data, error } = await supabase
    .from("jobs")
    .select("source_url, apply_url")
    .limit(5000);

  if (error) {
    console.warn("⚠️ Could not prefetch existing jobs for duplicate check:", error.message);
    return existing;
  }

  for (const row of data || []) {
    if (row.source_url) existing.add(String(row.source_url).trim());
    if (row.apply_url) existing.add(String(row.apply_url).trim());
  }
  return existing;
}

async function writeScannerLog(summary) {
  // यदि scanner_logs टेबल मौजूद है तो सुरक्षित रूप से लॉग जोड़ें; fail होने पर स्क्रिप्ट न रोकें
  const payload = {
    status: summary.errors.length === 0 ? "success" : "partial_or_failed",
    new_pending: summary.newPending,
    updated_count: 0,
    duplicates_skipped: summary.duplicatesSkipped,
    enabled_sources: summary.enabledCount,
    total_sources: summary.totalCount,
    error_message: summary.errors.length > 0 ? summary.errors.join(" | ").slice(0, 1500) : null,
    created_at: new Date().toISOString(),
  };

  const { error } = await supabase.from("scanner_logs").insert(payload);
  if (error) {
    console.log("ℹ️ Scanner log table note:", error.message);
  }
}

async function runScanner() {
  console.log("🚀 Starting CG Rojgar Update Job Scanner...");

  const { data: sources, error: sourcesError } = await supabase
    .from("job_sources")
    .select("*")
    .order("id", { ascending: true });

  if (sourcesError) {
    console.error("❌ Failed to read job_sources:", sourcesError.message);
    process.exit(1);
  }

  const allSources = sources || [];
  const enabledSources = allSources.filter((s) => Boolean(s.enabled));

  console.log(
    `📊 Sources summary: ${enabledSources.length} enabled out of ${allSources.length} total.`
  );

  if (enabledSources.length === 0) {
    console.log(
      "⏸️ No sources are enabled (0 enabled). Verify a source URL first and set enabled = true for tested sources only."
    );
    await writeScannerLog({
      newPending: 0,
      duplicatesSkipped: 0,
      enabledCount: 0,
      totalCount: allSources.length,
      errors: ["0 sources enabled"],
    });
    return;
  }

  const existingUrls = await getExistingUrlSet();
  let newPending = 0;
  let duplicatesSkipped = 0;
  const errors = [];

  for (const src of enabledSources) {
    const sourceName = src.name || src.title || `Source #${src.id}`;
    const targetUrl = src.url || src.source_url;

    if (!targetUrl) {
      const msg = `${sourceName}: missing URL`;
      console.error(`❌ ${msg}`);
      errors.push(msg);
      continue;
    }

    console.log(`🔍 Scanning: ${sourceName} (${targetUrl})`);
    const res = await fetchWithDiagnostics(targetUrl);

    if (!res.ok) {
      const msg = `${sourceName}: ${res.error}`;
      console.error(`❌ ${msg}`);
      errors.push(msg);
      continue;
    }

    const candidates = extractCandidateLinks(res.bodyText, targetUrl);
    console.log(`   Found ${candidates.length} candidate links on ${sourceName}`);

    for (const item of candidates) {
      if (existingUrls.has(item.source_url) || existingUrls.has(item.apply_url)) {
        duplicatesSkipped++;
        continue;
      }

      // केवल उन सामान्य/सुरक्षित कॉलमों का उपयोग जो आमतौर पर jobs टेबल में होते हैं;
      // नए जॉब्स हमेशा 'pending' स्टेटस में ताकि Admin Approve करे तभी दिखें।
      const jobRecord = {
        title: item.title,
        department: src.department || sourceName,
        district: src.district || "Chhattisgarh",
        board: src.board || "cg_govt",
        post_type: src.post_type || "job",
        source_url: item.source_url,
        apply_url: item.apply_url,
        status: "pending",
      };

      const { error: insertError } = await supabase
        .from("jobs")
        .insert(jobRecord);

      if (insertError) {
        // Unique constraint violation (23505) को duplicate मानें
        if (insertError.code === "23505") {
          duplicatesSkipped++;
        } else {
          const msg = `${sourceName} insert error (${item.title.slice(0, 40)}): ${insertError.message}`;
          console.error(`   ❌ ${msg}`);
          errors.push(msg);
        }
      } else {
        existingUrls.add(item.source_url);
        newPending++;
      }
    }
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
