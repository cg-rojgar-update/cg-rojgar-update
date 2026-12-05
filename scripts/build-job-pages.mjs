// Har published job ka alag SEO-friendly HTML page, previous-year papers ka page aur sitemap banata hai.
import fs from "node:fs";
import { esc, articleToHtml } from "./lib/render.mjs";
import { stripMarkers, known } from "./lib/article.mjs";

const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: KEY } = process.env;
const SITE = "https://cg-rojgar-update.github.io/";
if (!SUPABASE_URL || !KEY) { console.error("Missing env vars"); process.exit(1); }
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };

const clean = (v) => stripMarkers(v);
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const SKIP = ["site-master-config", "config-channel-links", "quiz-auto-bank"];

const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=*&status=eq.published&order=created_at.desc&limit=1000`, { headers: H });
if (!res.ok) { console.error("Read failed", res.status); process.exit(1); }
const jobs = (await res.json()).filter((j) => !SKIP.includes(j.slug) && !(/^\d{4}-\d{2}-\d{2}/.test(j.last_date || "") && j.last_date.slice(0, 10) < today));

// question_papers table na ho to bhi baaki build na ruke
let papers = [];
try {
  const pr = await fetch(`${SUPABASE_URL}/rest/v1/question_papers?select=*&status=eq.published&order=exam_year.desc.nullslast,created_at.desc&limit=2000`, { headers: H });
  if (pr.ok) papers = await pr.json(); else console.warn("question_papers nahi mili:", pr.status);
} catch (e) { console.warn("papers skip:", e.message); }

const STYLE = `
:root{--navy:#0f172a;--saf:#ea580c;--bg:#f1f5f9}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:#1e293b;font-family:"Noto Sans Devanagari",Inter,system-ui,sans-serif;line-height:1.8;overflow-wrap:anywhere}
header{background:var(--navy);color:#fff;border-bottom:4px solid var(--saf);padding:12px 16px}header a{color:#fff;text-decoration:none;font-weight:800}header span{color:var(--saf)}
main{max-width:760px;margin:0 auto;padding:18px 16px 60px}.card{background:#fff;border:1px solid #e2e8f0;border-radius:16px;padding:18px;margin:14px 0}
h1{font-size:1.45rem;line-height:1.4;margin:.2em 0 .4em;color:var(--navy)}h2{font-size:1.1rem;margin:1.4em 0 .3em;color:var(--saf)}p{margin:.5em 0}ul{padding-left:1.2em}
table{border-collapse:collapse;width:100%;font-size:.92rem}th{text-align:left;color:#475569;padding:7px 10px 7px 0;white-space:nowrap;vertical-align:top}td{padding:7px 0;border-bottom:1px solid #f1f5f9}
.btn{display:inline-block;background:var(--saf);color:#fff;text-decoration:none;font-weight:800;padding:11px 18px;border-radius:12px;margin:6px 8px 6px 0}.btn.alt{background:var(--navy)}
.tag{display:inline-block;background:#fff7ed;color:#c2410c;border:1px solid #fed7aa;font-size:.75rem;font-weight:800;padding:2px 10px;border-radius:99px;margin-right:6px}
.small{font-size:.8rem;color:#64748b}a{color:#1d4ed8}.rel li{margin:.4em 0}nav.crumb{font-size:.85rem;margin-bottom:6px}`;

const head = (title, desc, url, extra = "") => `<!doctype html><html lang="hi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title><meta name="description" content="${esc(desc)}"><link rel="canonical" href="${url}"><meta property="og:type" content="article"><meta property="og:site_name" content="CG Rojgar Update"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${url}"><meta name="twitter:card" content="summary"><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Devanagari:wght@400;700;800&display=swap" rel="stylesheet"><style>${STYLE}</style>${extra}</head><body><header><a href="${SITE}">CG ROJGAR <span>UPDATE</span></a></header><main>`;
const foot = `<p class="small">⚠️ यह सरकारी वेबसाइट नहीं है। आवेदन से पहले आधिकारिक नोटिफिकेशन / वेबसाइट जरूर जाँचें। <a href="${SITE}">पूरी वेबसाइट देखें</a></p></main></body></html>`;

const isoDate = (v) => (/^\d{4}-\d{2}-\d{2}/.test(v || "") ? v.slice(0, 10) : "");
const isNews = (u) => /news\.google\.com/i.test(u || "");

fs.rmSync("jobs", { recursive: true, force: true });
fs.mkdirSync("jobs");
const urls = [{ loc: SITE, lastmod: today }, { loc: `${SITE}question-papers.html`, lastmod: today }];

for (const j of jobs) {
  const id = String(j.id).replace(/[^a-zA-Z0-9-]/g, "");
  const url = `${SITE}jobs/${id}.html`;
  const lastmod = isoDate(j.published_at) || isoDate(j.created_at) || today;
  urls.push({ loc: url, lastmod });

  const body = clean(j.details || j.summary);
  const rows = [["विभाग", j.department], ["जिला / क्षेत्र", j.district], ["कुल पद", j.posts], ["योग्यता", j.qualification], ["आयु सीमा", j.age_limit], ["वेतन", j.salary], ["आवेदन शुल्क", j.application_fee], ["चयन प्रक्रिया", j.selection_process], ["परीक्षा तिथि", j.exam_date], ["अंतिम तिथि", j.last_date]]
    .filter(([, v]) => known(v))
    .map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join("");

  const off = /^https?:\/\//i.test(j.official_url || "") ? j.official_url : "";
  const pdf = /^https?:\/\//i.test(j.notification_pdf_url || "") ? j.notification_pdf_url : "";
  const buttons = [
    pdf && `<a class="btn" href="${esc(pdf)}" rel="noopener nofollow" target="_blank">📄 Official Notification PDF</a>`,
    off && `<a class="btn ${pdf ? "alt" : ""}" href="${esc(off)}" rel="noopener nofollow" target="_blank">${isNews(off) ? "📰 समाचार स्रोत देखें" : "🔗 Official Website / Apply"}</a>`,
  ].filter(Boolean).join("");

  const desc = (known(j.summary) ? clean(j.summary) : body).replace(/\s+/g, " ").slice(0, 155);
  const validThrough = isoDate(j.last_date);
  const ld = validThrough && (j.post_type || "job") === "job"
    ? `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org/", "@type": "JobPosting", title: j.title, description: desc || j.title,
      datePosted: isoDate(j.application_start) || lastmod, validThrough: `${validThrough}T23:59:59+05:30`,
      hiringOrganization: { "@type": "Organization", name: known(j.department) || "Government / Employer" },
      jobLocation: { "@type": "Place", address: { "@type": "PostalAddress", addressRegion: "Chhattisgarh", addressCountry: "IN" } },
    }).replace(/</g, "\\u003c")}</script>` : "";

  const related = jobs.filter((x) => x.id !== j.id && (x.board === j.board)).slice(0, 5)
    .map((x) => `<li><a href="${SITE}jobs/${String(x.id).replace(/[^a-zA-Z0-9-]/g, "")}.html">${esc(x.title)}</a></li>`).join("");

  fs.writeFileSync(`jobs/${id}.html`,
    head(`${j.title} | CG Rojgar Update`, desc, url, ld) +
    `<nav class="crumb"><a href="${SITE}">होम</a> › <a href="${SITE}question-papers.html">Previous Papers</a></nav>
<article><span class="tag">${esc(j.district || "Chhattisgarh")}</span><h1>${esc(j.title)}</h1>
${rows ? `<div class="card"><table>${rows}</table></div>` : ""}
<div class="card">${articleToHtml(body)}</div>
<p>${buttons}<a class="btn alt" href="${SITE}#job=${encodeURIComponent(j.id)}">वेबसाइट पर खोलें</a></p></article>
${related ? `<div class="card rel"><b>और भी देखें</b><ul>${related}</ul></div>` : ""}` + foot);
}

// ---------- Previous year question papers (static, SEO ke liye) ----------
const LEVEL = { cg: "छत्तीसगढ़", central: "केंद्रीय (Central)", other: "अन्य" };
const byOrg = new Map();
for (const p of papers) { const k = p.organization || "Other"; (byOrg.get(k) || byOrg.set(k, []).get(k)).push(p); }
const sections = [...byOrg.entries()].map(([org, list]) => `<h2>${esc(org)} <span class="small">(${esc(LEVEL[list[0].level] || "")})</span></h2><ul>${list.slice(0, 80).map((p) =>
  `<li><a href="${esc(p.pdf_url)}" rel="noopener nofollow" target="_blank">${esc(p.exam_name || p.title)}</a> ${p.exam_year ? `<span class="small">• ${p.exam_year}</span>` : ""} ${p.paper_type === "answer_key" ? '<span class="tag">Answer Key</span>' : ""}</li>`).join("")}</ul>`).join("");
fs.writeFileSync("question-papers.html",
  head("Previous Year Question Papers – CGPSC, Vyapam, SSC, UPSC, Railway | CG Rojgar Update",
    "छत्तीसगढ़ और केंद्र स्तर की सभी बड़ी परीक्षाओं (CGPSC, CG Vyapam, SSC, UPSC, Railway, Bank) के पिछले वर्षों के प्रश्न पत्र और उत्तर कुंजी, आधिकारिक स्रोत से।",
    `${SITE}question-papers.html`) +
  `<nav class="crumb"><a href="${SITE}">होम</a></nav><h1>पिछले वर्षों के प्रश्न पत्र (Previous Year Papers)</h1>
<p>सभी लिंक संबंधित विभाग की आधिकारिक वेबसाइट के हैं। लिस्ट अपने-आप अपडेट होती रहती है। फ़िल्टर और खोज के लिए <a href="${SITE}#papers">वेबसाइट का Papers सेक्शन</a> देखें।</p>
<div class="card">${sections || "<p>पेपर लिस्ट जल्द उपलब्ध होगी।</p>"}</div>` + foot);

fs.writeFileSync("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u.loc}</loc><lastmod>${u.lastmod}</lastmod></url>`).join("\n")}\n</urlset>\n`);
console.log(`Built ${jobs.length} job pages + question-papers.html (${papers.length} papers).`);
