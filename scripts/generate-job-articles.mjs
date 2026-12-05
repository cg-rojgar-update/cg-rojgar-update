// scripts/generate-job-articles.mjs
// Un published posts ko dhoondhta hai jinme abhi lamba lekh nahi hai (scanner sirf title daalta hai)
// aur unme 500+ shabdon ka dynamic-format lekh bhar deta hai. Purana bug: ye script naye RSS items
// dhoondhti thi, jo scanner pehle hi daal chuka hota tha, isliye kisi post me lekh kabhi nahi judta tha.

import { writeArticle, hasArticle, stripMarkers, countWords, ARTICLE_MARKER, teaserFrom, detectType } from "./lib/article.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const MAX_PER_RUN = Number(process.env.MAX_ARTICLES_PER_RUN || 8);
const LOOKBACK = Number(process.env.ARTICLE_LOOKBACK_ROWS || 150);
const SKIP_SLUGS = ["site-master-config", "config-channel-links", "quiz-auto-bank"];

if (!SUPABASE_URL || !KEY) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };

async function getRow(id) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=*&id=eq.${encodeURIComponent(id)}&limit=1`, { headers });
  if (!r.ok) return null;
  return (await r.json())[0] || null;
}

async function run() {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/jobs?select=*&status=eq.published&order=created_at.desc&limit=${LOOKBACK}`,
    { headers }
  );
  if (!res.ok) throw new Error(`Read failed: ${res.status} ${(await res.text()).slice(0, 200)}`);
  const rows = await res.json();

  const todayIso = new Date().toISOString().slice(0, 10);
  const todo = rows
    .filter((j) => j?.id && !SKIP_SLUGS.includes(j.slug))
    .filter((j) => !hasArticle(j))
    // admin ne haath se jo lamba (300+ shabd) lekh likha hai use na chhedein
    .filter((j) => countWords(stripMarkers(j.details)) < 300)
    .filter((j) => !(j.last_date && /^\d{4}-\d{2}-\d{2}/.test(String(j.last_date)) && String(j.last_date).slice(0, 10) < todayIso))
    .slice(0, MAX_PER_RUN);

  if (!todo.length) {
    console.log("✅ Sabhi published posts me lamba lekh pehle se maujood hai.");
    return;
  }
  console.log(`✍️ ${todo.length} posts ke liye lekh banaya ja raha hai...`);

  let ok = 0, fail = 0, viaAi = 0;
  for (const job of todo) {
    try {
      const { text, source, format } = await writeArticle(job, { log: console.log });
      // patch se theek pehle taaza row padho taaki beech me lage [TG_SENT] ya admin edit na ud jaye
      const fresh = (await getRow(job.id)) || job;
      if (hasArticle(fresh)) continue;
      const tgSent = String(fresh.details || "").includes("[TG_SENT]");
      const details = `${ARTICLE_MARKER}\n${text}${tgSent ? "\n[TG_SENT]" : ""}`;

      const body = { details, writing_style: format };
      // summary tabhi badlo jab abhi wo scanner ki auto-line ho
      const oldSummary = String(fresh.summary || "");
      if (!oldSummary || /आधिकारिक नोटिफिकेशन देखें\s*$|नोटिफिकेशन देखें\s*।?\s*$/.test(oldSummary)) {
        body.summary = teaserFrom(text, 220, job.title);
      }

      const p = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`, {
        method: "PATCH", headers, body: JSON.stringify(body),
      });
      if (!p.ok) throw new Error(`PATCH ${p.status} ${(await p.text()).slice(0, 160)}`);
      ok++;
      if (source === "gemini") viaAi++;
      console.log(`✅ [${detectType(job)}|${source}|${countWords(text)} shabd] ${String(job.title).slice(0, 60)}`);
    } catch (e) {
      fail++;
      console.error(`❌ ${String(job.title).slice(0, 50)}: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 1200));
  }

  console.log(`Done: ${ok} lekh bane (${viaAi} AI se, ${ok - viaAi} template se), ${fail} fail.`);
  await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST", headers,
    body: JSON.stringify([{
      run_source: "auto_job_articles", ran_at: new Date().toISOString(),
      status: fail && !ok ? "failed" : "success", sources_checked: todo.length,
      new_pending_count: 0, updated_jobs_count: ok, duplicates_skipped: 0,
      error_message: fail ? `${fail} articles fail hue` : null,
    }]),
  }).catch(() => {});
  if (fail && !ok) process.exitCode = 1;
}

run().catch((e) => { console.error(e.message); process.exit(1); });
