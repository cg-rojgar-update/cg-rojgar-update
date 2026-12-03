// Har published job ka alag HTML page aur sitemap banata hai.
import fs from "node:fs";
const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: KEY } = process.env;
const SITE = "https://cg-rojgar-update.github.io/cg-rojgar-update/";
if (!SUPABASE_URL || !KEY) { console.error("Missing env vars"); process.exit(1); }
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clean = (v) => String(v ?? "").replace(/\[(TG_SENT|AI_ARTICLE)\]/g, "").replace(/महत्वपूर्ण सूचना: यह अपडेट स्वचालित फीड स्कैनर[^\n]*/g, "").trim();
const res = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=*&status=eq.published&order=created_at.desc&limit=1000`, { headers: { apikey: KEY, Authorization: `Bearer ${KEY}` } });
if (!res.ok) { console.error("Read failed", res.status); process.exit(1); }
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date());
const jobs = (await res.json()).filter((j) => !["site-master-config", "config-channel-links", "quiz-auto-bank"].includes(j.slug) && !(/^\d{4}-\d{2}-\d{2}/.test(j.last_date || "") && j.last_date.slice(0, 10) < today));
fs.rmSync("jobs", { recursive: true, force: true });
fs.mkdirSync("jobs");
const urls = [SITE];
for (const j of jobs) {
  const id = String(j.id).replace(/[^a-zA-Z0-9-]/g, "");
  const url = `${SITE}jobs/${id}.html`;
  urls.push(url);
  const rows = [["विभाग", j.department], ["जिला", j.district], ["पद", j.posts], ["योग्यता", j.qualification], ["आयु सीमा", j.age_limit], ["वेतन", j.salary], ["अंतिम तिथि", j.last_date]]
    .filter(([, v]) => v && !/^not (verified|available)$/i.test(v)).map(([k, v]) => `<tr><th align="left">${k}</th><td>${esc(v)}</td></tr>`).join("");
  const official = /^https?:\/\//i.test(j.official_url || "") ? `<p><a href="${esc(j.official_url)}" rel="noopener">Official Website / Notification</a></p>` : "";
  fs.writeFileSync(`jobs/${id}.html`, `<!doctype html><html lang="hi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(j.title)} | CG Rojgar Update</title><meta name="description" content="${esc(clean(j.summary).slice(0, 155))}"><link rel="canonical" href="${url}"><style>body{font-family:sans-serif;max-width:720px;margin:auto;padding:16px;line-height:1.7;overflow-wrap:anywhere}td,th{padding:6px 10px 6px 0;vertical-align:top}</style></head><body><p><a href="${SITE}">← CG Rojgar Update</a></p><h1>${esc(j.title)}</h1><table>${rows}</table><div style="white-space:pre-line">${esc(clean(j.details || j.summary))}</div>${official}<p>आवेदन से पहले आधिकारिक सूचना ज़रूर जाँचें।</p></body></html>`);
}
fs.writeFileSync("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${u}</loc></url>`).join("\n")}\n</urlset>\n`);
console.log(`Built ${jobs.length} job pages.`);
