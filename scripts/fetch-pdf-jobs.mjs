const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const OFFICIAL_PDF_PAGES = [
  { name: "CGPSC Notifications", url: "https://psc.cg.gov.in/", board: "cg_govt", district: "All Chhattisgarh" },
  { name: "CG Vyapam Notifications", url: "https://vyapam.cgstate.gov.in/", board: "cg_govt", district: "All Chhattisgarh" },
  { name: "CG High Court Recruitment", url: "https://highcourt.cg.gov.in/", board: "cg_govt", district: "Bilaspur" },
  { name: "CG Health / NHM", url: "https://govthealth.cg.gov.in/", board: "samvida", district: "All Chhattisgarh" },
  { name: "CG Tribal Welfare", url: "https://tribal.cg.gov.in/en/recruitment", board: "cg_govt", district: "All Chhattisgarh" },
  { name: "CG Forest Dept", url: "https://forest.cg.gov.in/", board: "cg_govt", district: "All Chhattisgarh" }
];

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
  return `${parts.find(p => p.type === "year").value}-${parts.find(p => p.type === "month").value}-${parts.find(p => p.type === "day").value}`;
}

function makeSlug(title) {
  return (
    String(title || "cg-pdf-notification")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) +
    "-" +
    Math.random().toString(36).slice(2, 7)
  );
}

function extractPdfLinksFromHtml(html, baseUrl) {
  const results = [];
  const seen = new Set();
  const regex = /<a\b[^>]*href=["']([^"']*\.pdf(?:\?[^"']*)?)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    try {
      const absUrl = new URL(match[1], baseUrl).href;
      if (!/^https?:\/\//i.test(absUrl)) continue;
      if (seen.has(absUrl)) continue;
      seen.add(absUrl);

      const rawLabel = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      const fileName = decodeURIComponent(absUrl.split("/").pop().split("?")[0].replace(/\.pdf$/i, "")).replace(/[_-]+/g, " ").trim();
      const title = (rawLabel && rawLabel.length >= 4 ? rawLabel : fileName) || "Official Notification PDF";
      results.push({ pdfUrl: absUrl, title: title.slice(0, 180) });
    } catch (_) {}
  }
  return results.slice(0, 12);
}

function normalizeKey(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[^a-z0-9\u0900-\u097f]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

async function runAutomaticPdfLinkFinder() {
  const todayIst = getIstDateIso();
  const nowIso = new Date().toISOString();
  const errors = [];
  const insertedPending = [];
  let updatedPdfLinksCount = 0;
  let duplicatesCount = 0;

  // 1. Fetch existing jobs so we can attach missing PDF links or skip duplicates
  const existingRes = await fetch(
    `${SUPABASE_URL}/rest/v1/jobs?select=id,slug,title,notification_pdf_url,official_url`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
  );
  const existingRows = existingRes.ok ? await existingRes.json() : [];

  const byPdfUrl = new Map();
  const byTitleKey = new Map();

  for (const r of existingRows) {
    if (!r || r.slug === "site-master-config" || r.slug === "config-channel-links" || r.slug === "quiz-auto-bank") continue;
    if (r.notification_pdf_url) byPdfUrl.set(String(r.notification_pdf_url).trim(), r);
    if (r.title) {
      const k = normalizeKey(r.title);
      if (k && !byTitleKey.has(k)) byTitleKey.set(k, r);
    }
  }

  // 2. Scan official pages for direct .pdf links
  for (const page of OFFICIAL_PDF_PAGES) {
    try {
      const res = await fetch(page.url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(15000)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const html = await res.text();
      const pdfItems = extractPdfLinksFromHtml(html, page.url);

      for (const item of pdfItems) {
        if (byPdfUrl.has(item.pdfUrl)) {
          duplicatesCount++;
          continue;
        }

        const key = normalizeKey(item.title);
        const existingMatch = key ? byTitleKey.get(key) : null;

        if (existingMatch) {
          if (!existingMatch.notification_pdf_url) {
            const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(existingMatch.id)}`, {
              method: "PATCH",
              headers: sbHeaders,
              body: JSON.stringify({
                notification_pdf_url: item.pdfUrl,
                updated_at: nowIso
              })
            });
            if (patchRes.ok) {
              existingMatch.notification_pdf_url = item.pdfUrl;
              byPdfUrl.set(item.pdfUrl, existingMatch);
              updatedPdfLinksCount++;
              continue;
            }
          }
          duplicatesCount++;
          continue;
        }

        const newRow = {
          title: item.title,
          slug: makeSlug(item.title),
          board: page.board,
          district: page.district,
          department: page.name,
          posts: "Not Available",
          qualification: "Not Available",
          salary: "Not Available",
          age_limit: "Not Available",
          application_fee: "Not Available",
          exam_date: "Not Available",
          required_documents: "Not Available",
          selection_process: "Not Available",
          last_date: null,
          notification_pdf_url: item.pdfUrl,
          official_url: page.url,
          source_name: page.name,
          source_url: item.pdfUrl,
          status: "pending",
          is_expired: false,
          application_start: todayIst,
          summary: `${item.title} — आधिकारिक PDF सूचना (${page.name}) से स्वचालित रूप से प्राप्त लिंक।`,
          details: `आधिकारिक पोर्टल (${page.name}) से प्राप्त PDF अधिसूचना लिंक: ${item.pdfUrl}\nप्रकाशित करने से पहले PDF खोलकर अंतिम तिथि, पद और योग्यता की पुष्टि करें।`,
          discovered_at: nowIso,
          updated_at: nowIso
        };

        insertedPending.push(newRow);
        byPdfUrl.set(item.pdfUrl, newRow);
        if (key) byTitleKey.set(key, newRow);
      }
    } catch (err) {
      errors.push(`${page.name}: ${err.message}`);
      console.error(`Failed scanning ${page.name}:`, err.message);
    }
  }

  // 3. Also check existing published jobs that have an official_url but no notification_pdf_url
  const candidatesWithoutPdf = existingRows
    .filter(r =>
      r &&
      r.slug !== "site-master-config" &&
      r.slug !== "config-channel-links" &&
      r.slug !== "quiz-auto-bank" &&
      !r.notification_pdf_url &&
      /^https?:\/\//i.test(String(r.official_url || "")) &&
      !/news\.google\.com/i.test(String(r.official_url || ""))
    )
    .slice(0, 12);

  for (const job of candidatesWithoutPdf) {
    try {
      const res = await fetch(job.official_url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(12000)
      });
      if (!res.ok) continue;
      const html = await res.text();
      const foundPdfs = extractPdfLinksFromHtml(html, job.official_url);
      if (foundPdfs.length > 0 && foundPdfs[0].pdfUrl) {
        const patchRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`, {
          method: "PATCH",
          headers: sbHeaders,
          body: JSON.stringify({
            notification_pdf_url: foundPdfs[0].pdfUrl,
            updated_at: nowIso
          })
        });
        if (patchRes.ok) updatedPdfLinksCount++;
      }
    } catch (_) {}
  }

  if (insertedPending.length > 0) {
    const insRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify(insertedPending)
    });
    if (!insRes.ok) {
      const errTxt = await insRes.text();
      errors.push(`Supabase insert failed: ${errTxt}`);
    }
  }

  await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST",
    headers: sbHeaders,
    body: JSON.stringify([{
      run_source: "auto_pdf_link_scanner",
      status: errors.length === 0 ? "success" : (insertedPending.length > 0 || updatedPdfLinksCount > 0 ? "partial" : "failed"),
      sources_checked: OFFICIAL_PDF_PAGES.length,
      new_pending_count: insertedPending.length,
      updated_jobs_count: updatedPdfLinksCount,
      duplicates_skipped: duplicatesCount,
      error_message: errors.length ? errors.join(" | ").slice(0, 1000) : null,
      details: { todayIst, errors }
    }])
  }).catch(() => {});

  console.log(`Automatic PDF Link Scanner done. New pending: ${insertedPending.length}, Updated PDF links: ${updatedPdfLinksCount}, Duplicates: ${duplicatesCount}, Errors: ${errors.length}`);
}

runAutomaticPdfLinkFinder();
