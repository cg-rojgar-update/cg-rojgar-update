import { createRequire } from "module";
const require = createRequire(import.meta.url);
const pdfParse = require("pdf-parse");

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

// Official public pages that publish recruitment / notification PDFs
const PDF_SOURCE_PAGES = [
  { name: "CGPSC Notifications", url: "https://psc.cg.gov.in/", board: "cg_govt", district: "All Chhattisgarh" },
  { name: "CG Vyapam Notifications", url: "https://vyapam.cgstate.gov.in/", board: "cg_govt", district: "All Chhattisgarh" },
  { name: "CG High Court Recruitment", url: "https://highcourt.cg.gov.in/", board: "cg_govt", district: "Bilaspur" }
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
    String(title || "cg-pdf-job")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) +
    "-" +
    Math.random().toString(36).slice(2, 7)
  );
}

function extractPdfLinks(html, baseUrl) {
  const links = [];
  const seen = new Set();
  const regex = /<a\b[^>]*href=["']([^"']*\.pdf(?:\?[^"']*)?)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = regex.exec(html)) !== null) {
    try {
      const absUrl = new URL(match[1], baseUrl).href;
      const anchorText = match[2].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
      if (!seen.has(absUrl)) {
        seen.add(absUrl);
        links.push({
          pdfUrl: absUrl,
          linkTitle: anchorText || decodeURIComponent(absUrl.split("/").pop().replace(/\.pdf$/i, ""))
        });
      }
    } catch (_) {}
  }
  return links.slice(0, 8);
}

async function parsePdfDetailsWithGemini(pdfText, fallbackTitle) {
  const trimmed = String(pdfText || "").slice(0, 8000);
  if (!GEMINI_API_KEY || !trimmed) {
    return {
      title: fallbackTitle,
      posts: "Not Available",
      qualification: "Not Available",
      salary: "Not Available",
      age_limit: "Not Available",
      application_fee: "Not Available",
      selection_process: "Not Available",
      last_date: "Not Available"
    };
  }

  try {
    const prompt = `Extract recruitment details from this official PDF text. Return ONLY a JSON object with keys:
title, posts, qualification, salary, age_limit, application_fee, selection_process, last_date (use YYYY-MM-DD if clear date found, else "Not Available").
If any value is not clearly in the text, return "Not Available".
PDF TEXT:
${trimmed}`;

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: "application/json" }
        })
      }
    );
    if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
    const json = await res.json();
    const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = JSON.parse(raw);
    return {
      title: String(parsed.title || fallbackTitle).trim().slice(0, 180),
      posts: String(parsed.posts || "Not Available").trim(),
      qualification: String(parsed.qualification || "Not Available").trim(),
      salary: String(parsed.salary || "Not Available").trim(),
      age_limit: String(parsed.age_limit || "Not Available").trim(),
      application_fee: String(parsed.application_fee || "Not Available").trim(),
      selection_process: String(parsed.selection_process || "Not Available").trim(),
      last_date: String(parsed.last_date || "Not Available").trim()
    };
  } catch (_) {
    return {
      title: fallbackTitle,
      posts: "Not Available",
      qualification: "Not Available",
      salary: "Not Available",
      age_limit: "Not Available",
      application_fee: "Not Available",
      selection_process: "Not Available",
      last_date: "Not Available"
    };
  }
}

async function runPdfScanner() {
  const todayIst = getIstDateIso();
  const nowIso = new Date().toISOString();
  const errors = [];
  const pendingToInsert = [];

  const existingRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=notification_pdf_url,official_url,title`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }
  });
  const existing = existingRes.ok ? await existingRes.json() : [];
  const seenPdf = new Set();
  const seenTitle = new Set();
  for (const r of existing) {
    if (r.notification_pdf_url) seenPdf.add(r.notification_pdf_url.trim());
    if (r.official_url) seenPdf.add(r.official_url.trim());
    if (r.title) seenTitle.add(r.title.toLowerCase().trim());
  }

  for (const src of PDF_SOURCE_PAGES) {
    try {
      const pageRes = await fetch(src.url, {
        headers: { "User-Agent": "Mozilla/5.0" },
        signal: AbortSignal.timeout(15000)
      });
      if (!pageRes.ok) throw new Error(`Page HTTP ${pageRes.status}`);
      const html = await pageRes.text();
      const pdfItems = extractPdfLinks(html, src.url);

      for (const item of pdfItems) {
        if (seenPdf.has(item.pdfUrl)) continue;
        seenPdf.add(item.pdfUrl);

        let pdfText = "";
        try {
          const pdfRes = await fetch(item.pdfUrl, {
            headers: { "User-Agent": "Mozilla/5.0" },
            signal: AbortSignal.timeout(20000)
          });
          if (pdfRes.ok) {
            const arrBuf = await pdfRes.arrayBuffer();
            const parsedPdf = await pdfParse(Buffer.from(arrBuf));
            pdfText = parsedPdf?.text || "";
          }
        } catch (pdfErr) {
          errors.push(`${src.name} PDF read (${item.pdfUrl}): ${pdfErr.message}`);
        }

        const info = await parsePdfDetailsWithGemini(pdfText, item.linkTitle);
        if (!info.title || seenTitle.has(info.title.toLowerCase())) continue;
        seenTitle.add(info.title.toLowerCase());

        pendingToInsert.push({
          title: info.title,
          slug: makeSlug(info.title),
          board: src.board,
          district: src.district,
          department: src.name,
          posts: info.posts,
          qualification: info.qualification,
          salary: info.salary,
          age_limit: info.age_limit,
          application_fee: info.application_fee,
          selection_process: info.selection_process,
          last_date: /^\d{4}-\d{2}-\d{2}$/.test(info.last_date) ? info.last_date : null,
          notification_pdf_url: item.pdfUrl,
          official_url: src.url,
          source_name: src.name,
          source_url: item.pdfUrl,
          status: "pending",
          is_expired: false,
          application_start: todayIst,
          summary: `${info.title} — आधिकारिक PDF नोटिफिकेशन (${src.name}) से प्राप्त विवरण।`,
          details: pdfText ? pdfText.slice(0, 2500) : "PDF text extract उपलब्ध नहीं हो सका; कृपया आधिकारिक PDF देखें।",
          discovered_at: nowIso,
          updated_at: nowIso
        });
      }
    } catch (err) {
      errors.push(`${src.name}: ${err.message}`);
      console.error(`Error scanning ${src.name}:`, err.message);
    }
  }

  if (pendingToInsert.length > 0) {
    const insRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify(pendingToInsert)
    });
    if (!insRes.ok) {
      const txt = await insRes.text();
      errors.push(`Supabase insert failed: ${txt}`);
    }
  }

  // Record run in scanner_logs table created in Step 1
  await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST",
    headers: sbHeaders,
    body: JSON.stringify([{
      run_source: "pdf_scanner",
      status: errors.length === 0 ? "success" : (pendingToInsert.length > 0 ? "partial" : "failed"),
      sources_checked: PDF_SOURCE_PAGES.length,
      new_pending_count: pendingToInsert.length,
      updated_jobs_count: 0,
      duplicates_skipped: 0,
      error_message: errors.length ? errors.join(" | ").slice(0, 1000) : null,
      details: { todayIst, errors }
    }])
  }).catch(() => {});

  console.log(`PDF Scanner finished. Added ${pendingToInsert.length} pending records. Errors: ${errors.length}`);
}

runPdfScanner();
