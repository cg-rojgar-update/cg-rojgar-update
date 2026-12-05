// scripts/fetch-question-papers.mjs
// Chhattisgarh (CGPSC, Vyapam, Police...) aur Central (SSC, UPSC, Railway, Bank, NTA, CTET...) ki
// AADHIKARIK websites par jaakar previous year question paper / answer key / model paper ke PDF links
// dhoondhta hai aur Supabase `question_papers` table me daalta hai.
// Sirf official sites ke link save hote hain — PDF hum khud host nahi karte.
// Naya source jodna ho to neeche OFFICIAL_SOURCES me ek line jodein, ya env PAPER_EXTRA_SOURCES (JSON array) dein.

import { fileURLToPath } from "node:url";

const SUPABASE_URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TIMEOUT = Number(process.env.FETCH_TIMEOUT_MS || 20000);
const MAX_SUBPAGES = Number(process.env.PAPER_MAX_SUBPAGES || 8);
const MAX_PER_SOURCE = Number(process.env.PAPER_MAX_PER_SOURCE || 150);
const UA = "Mozilla/5.0 (compatible; CGRojgarUpdateBot/1.0; +https://cg-rojgar-update.github.io/)";

export const OFFICIAL_SOURCES = [
  // ---- Chhattisgarh ----
  { org: "CGPSC", level: "cg", url: "https://psc.cg.gov.in/" },
  { org: "CG Vyapam", level: "cg", url: "https://vyapam.cgstate.gov.in/" },
  { org: "CG Police", level: "cg", url: "https://cgpolice.gov.in/" },
  { org: "CG High Court", level: "cg", url: "https://highcourt.cg.gov.in/" },
  // ---- Central ----
  { org: "UPSC", level: "central", url: "https://upsc.gov.in/examinations/previous-question-papers" },
  { org: "SSC", level: "central", url: "https://ssc.gov.in/" },
  { org: "RRB (Railway)", level: "central", url: "https://www.rrbcdg.gov.in/" },
  { org: "IBPS", level: "central", url: "https://www.ibps.in/" },
  { org: "NTA", level: "central", url: "https://nta.ac.in/" },
  { org: "CTET", level: "central", url: "https://ctet.nic.in/" },
  { org: "KVS", level: "central", url: "https://kvsangathan.nic.in/" },
  { org: "Navodaya (NVS)", level: "central", url: "https://navodaya.gov.in/" },
];

// link ya text me ye shabd ho to wo "papers wala page" mana jayega (us par ek star aur andar jaate hain)
const PAPER_NAV = /question[\s_-]*paper|previous[\s_-]*(year)?|old[\s_-]*paper|model[\s_-]*paper|sample[\s_-]*paper|answer[\s_-]*key|papers?\b|प्रश्न\s*पत्र|प्रश्नपत्र|पूर्व\s*वर्ष|पुराने\s*प्रश्न|मॉडल\s*पेपर|उत्तर\s*कुंजी/i;
// PDF ka label/file-naam ye ho to seedha question paper maana jayega
const PAPER_SIGNAL = /question[\s_-]*paper|previous[\s_-]*year|old[\s_-]*paper|model[\s_-]*paper|sample[\s_-]*paper|answer[\s_-]*key|paper[\s_-]*(i{1,3}|iv|[1-4])\b|gs[\s_-]*paper|csat|prelim|mains|\bqp\b|प्रश्न\s*पत्र|प्रश्नपत्र|पूर्व\s*वर्ष|पुराने\s*प्रश्न|मॉडल\s*पेपर|उत्तर\s*कुंजी/i;
const EXCLUDE = /tender|corrigendum|advertis|notification\s*for|recruitment\s*notice|circular|gazette|rti\b|office\s*order|annual\s*report|newsletter|brochure|admit[\s_-]*card|tentative|schedule|calendar|syllabus|vacanc|bharti|nibandh|निविदा|परिपत्र/i;

export const clean = (s) => String(s || "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/&#39;|&apos;/gi, "'").replace(/&quot;/gi, '"').replace(/\s+/g, " ").trim();

export function extractAnchors(html, baseUrl) {
  const out = [];
  const re = /<a\b[^>]*?href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(html)) !== null) {
    try {
      const href = new URL(m[1].replace(/&amp;/g, "&").trim(), baseUrl).href;
      if (!/^https?:/i.test(href)) continue;
      out.push({ href, text: clean(m[2]) });
    } catch { /* kharab link chhod do */ }
  }
  return out;
}

export function detectYear(text) {
  const now = new Date().getFullYear();
  const years = [...String(text).matchAll(/(?<!\d)((?:19[89]\d|20[0-3]\d))(?!\d)/g)].map((x) => Number(x[1])).filter((y) => y <= now + 1);
  return years.length ? years[0] : null;
}

export function detectPaperType(text) {
  if (/answer[\s_-]*key|उत्तर\s*कुंजी|\bkey\b/i.test(text)) return "answer_key";
  if (/model|sample|mock|मॉडल/i.test(text)) return "model_paper";
  return "question_paper";
}

function fileLabel(url) {
  try {
    return decodeURIComponent(new URL(url).pathname.split("/").pop() || "").replace(/\.pdf$/i, "").replace(/[_\-+.]+/g, " ").replace(/\s+/g, " ").trim();
  } catch { return ""; }
}

// ek page ke anchors se paper PDFs nikaalo. onPapersPage=true ho to dheela filter (sirf year/paper ka sanket).
export function pickPapers(anchors, source, pageUrl, onPapersPage) {
  const found = [];
  const seen = new Set();
  for (const a of anchors) {
    if (!/\.pdf(\?|$)/i.test(a.href) || seen.has(a.href)) continue;
    const fname = fileLabel(a.href);
    const label = a.text.length >= 6 ? a.text : fname;
    const combined = `${label} ${fname}`;
    if (EXCLUDE.test(combined)) continue;
    const signal = PAPER_SIGNAL.test(combined);
    const looseOk = onPapersPage && (detectYear(combined) || /paper|exam|test|set|shift|code|प्रश्न|परीक्षा/i.test(combined));
    if (!signal && !looseOk) continue;
    seen.add(a.href);
    const year = detectYear(combined);
    const title = (label.toLowerCase().includes(source.org.toLowerCase().split(" ")[0]) ? label : `${source.org} — ${label}`).slice(0, 200);
    found.push({
      title,
      exam_name: label.slice(0, 160),
      organization: source.org,
      level: source.level,
      exam_year: year,
      paper_type: detectPaperType(combined),
      pdf_url: a.href,
      source_page_url: pageUrl,
      status: "published",
    });
  }
  return found;
}

async function getHtml(url) {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "text/html,*/*" }, redirect: "follow", signal: AbortSignal.timeout(TIMEOUT) });
    if (!r.ok) return { ok: false, error: `HTTP ${r.status}` };
    const type = r.headers.get("content-type") || "";
    if (!/html|xml/i.test(type)) return { ok: false, error: `not html (${type})` };
    return { ok: true, html: await r.text() };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

async function crawlSource(source) {
  const papers = new Map();
  const errors = [];
  const root = await getHtml(source.url);
  if (!root.ok) return { papers: [], errors: [`${source.org}: ${root.error}`] };

  const rootAnchors = extractAnchors(root.html, source.url);
  const rootHost = new URL(source.url).hostname.replace(/^www\./, "");
  const isRootPapersPage = PAPER_NAV.test(source.url);
  for (const p of pickPapers(rootAnchors, source, source.url, isRootPapersPage)) papers.set(p.pdf_url, p);

  // ek star andar: sirf wahi same-site links jinke naam me paper/question jaisa kuch ho
  const subpages = [];
  const seenPages = new Set([source.url]);
  for (const a of rootAnchors) {
    if (/\.(pdf|docx?|xlsx?|zip|jpg|png)(\?|$)/i.test(a.href) || seenPages.has(a.href)) continue;
    let host = "";
    try { host = new URL(a.href).hostname.replace(/^www\./, ""); } catch { continue; }
    if (host !== rootHost) continue;
    if (!(PAPER_NAV.test(a.text) || PAPER_NAV.test(a.href))) continue;
    if (EXCLUDE.test(a.text)) continue;
    seenPages.add(a.href);
    subpages.push(a.href);
    if (subpages.length >= MAX_SUBPAGES) break;
  }
  for (const sp of subpages) {
    const page = await getHtml(sp);
    if (!page.ok) { errors.push(`${source.org} › ${sp.slice(0, 70)}: ${page.error}`); continue; }
    for (const p of pickPapers(extractAnchors(page.html, sp), source, sp, true)) if (!papers.has(p.pdf_url)) papers.set(p.pdf_url, p);
    await new Promise((r) => setTimeout(r, 400));
  }
  return { papers: [...papers.values()].slice(0, MAX_PER_SOURCE), errors };
}

async function run() {
  if (!SUPABASE_URL || !KEY) { console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY"); process.exit(1); }
  const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

  let sources = [...OFFICIAL_SOURCES];
  try { if (process.env.PAPER_EXTRA_SOURCES) sources.push(...JSON.parse(process.env.PAPER_EXTRA_SOURCES)); } catch { console.warn("PAPER_EXTRA_SOURCES JSON galat hai, ignore."); }

  const ex = await fetch(`${SUPABASE_URL}/rest/v1/question_papers?select=pdf_url&limit=10000`, { headers });
  if (!ex.ok) {
    throw new Error(`question_papers table padh nahi paye (${ex.status}). Pehle supabase/question_papers.sql chalayein. ${(await ex.text()).slice(0, 150)}`);
  }
  const known = new Set((await ex.json()).map((r) => r.pdf_url));

  const errors = [];
  const fresh = [];
  for (const src of sources) {
    const { papers, errors: errs } = await crawlSource(src);
    errors.push(...errs);
    const add = papers.filter((p) => !known.has(p.pdf_url));
    add.forEach((p) => known.add(p.pdf_url));
    fresh.push(...add);
    console.log(`${papers.length ? "✅" : "⚪"} ${src.org}: ${papers.length} PDF mile, ${add.length} naye.`);
  }

  let inserted = 0;
  for (let i = 0; i < fresh.length; i += 40) {
    const chunk = fresh.slice(i, i + 40);
    const r = await fetch(`${SUPABASE_URL}/rest/v1/question_papers?on_conflict=pdf_url`, {
      method: "POST",
      headers: { ...headers, Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(chunk),
    });
    if (r.ok) { inserted += chunk.length; continue; }
    errors.push(`Insert chunk fail: ${(await r.text()).slice(0, 160)}`);
  }

  console.log(`Done: ${inserted} naye question papers jude. Errors: ${errors.length}`);
  errors.slice(0, 15).forEach((e) => console.log("  ⚠️", e));

  await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST", headers,
    body: JSON.stringify([{
      run_source: "auto_question_paper_scanner", ran_at: new Date().toISOString(),
      status: errors.length === 0 ? "success" : inserted > 0 ? "partial" : "partial_or_failed",
      sources_checked: sources.length, new_pending_count: inserted, updated_jobs_count: 0, duplicates_skipped: 0,
      error_message: errors.length ? errors.join(" | ").slice(0, 1400) : null,
    }]),
  }).catch(() => {});
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((e) => { console.error(e.message); process.exit(1); });
}
