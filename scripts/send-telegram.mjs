// scripts/send-telegram.mjs
// Telegram par SHORT post bhejta hai (title + 3-4 mukhya baatein + chhota teaser + "पूरी जानकारी" button).
// Poora 500+ shabd ka lekh website ke post page par rehta hai.
// Message ka dhaancha har post me alag (dynamic) hota hai. Sab kuch env se badal sakte hain.

import { hasArticle, known, hashSeed, detectType } from "./lib/article.mjs";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TG_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || "").trim().replace(/^bot/i, "");
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

const SITE_URL = (process.env.SITE_BASE_URL || "https://cg-rojgar-update.github.io/").replace(/\/?$/, "/");
const MAX_POSTS_PER_RUN = Number(process.env.MAX_POSTS_PER_RUN || 2);
const FRESH_HOURS = Number(process.env.TG_FRESH_HOURS || 24);
const DELAY_BETWEEN_POSTS_MS = Number(process.env.DELAY_BETWEEN_POSTS_MS || 3500);
// Lekh taiyar hone ka intezaar: itni der (minute) tak lekh na bane to bina lekh ke bhi bhej do
const WAIT_FOR_ARTICLE_MIN = Number(process.env.TG_WAIT_FOR_ARTICLE_MIN || 90);
// short = chhota message (default), compact = aur bhi chhota (sirf title + button)
const TG_STYLE = (process.env.TG_STYLE || "short").toLowerCase();
const TG_SHOW_TEASER = String(process.env.TG_SHOW_TEASER ?? "true") !== "false";

if (!SUPABASE_URL || !SERVICE_KEY || !TG_BOT_TOKEN || !TG_CHAT_ID) {
  console.error("❌ Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID.");
  process.exit(1);
}

const auth = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };
const SKIP_SLUGS = ["site-master-config", "config-channel-links", "quiz-auto-bank"];

const OTHER_STATES_REGEX =
  /\b(uttar pradesh|uppsc|upsssc|upessc|up police|up tet|bihar|bpsc|bssc|btsc|madhya pradesh|mppsc|mponline|mpesb|vyapam mp|rajasthan|rpsc|rsmssb|haryana|hssc|hpsc|maharashtra|mpsc|gujarat|gpsc|odisha|ossc|opsc|jharkhand|jssc|jpsc|west bengal|wbpsc|punjab|psssb|ppsc|tamil nadu|tnpsc|karnataka|kpsc|kerala|telangana|tspsc|andhra|appsc|assam|apsc|ukpsc|uksssc|hppsc)\b/i;

const TYPE_BADGES = {
  job: { icon: "📢", label: "नई भर्ती" },
  result: { icon: "🏆", label: "रिजल्ट / मेरिट लिस्ट" },
  admit_card: { icon: "🎫", label: "एडमिट कार्ड" },
  answer_key: { icon: "📝", label: "उत्तर कुंजी" },
  syllabus: { icon: "📚", label: "सिलेबस" },
  exam: { icon: "🗓️", label: "परीक्षा सूचना" },
};

const escHtml = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const clip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };

function formatLastDate(raw) {
  const s = known(raw);
  if (!s) return "";
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10).split("-").reverse().join("-") : s;
}

// Sirf wahi fields dikhao jo asli me pata hain (placeholder wali line nahi)
function keyFacts(job, max) {
  const rows = [
    ["🏢", known(job.department) && clip(job.department.replace(/\s*\([^)]*\)\s*$/, ""), 60)],
    ["👥", known(job.posts) && `${clip(job.posts, 40)} पद`],
    ["🎓", known(job.qualification) && clip(job.qualification, 60)],
    ["📍", known(job.district) && job.district],
    ["📅", formatLastDate(job.last_date) && `अंतिम तिथि: <b>${escHtml(formatLastDate(job.last_date))}</b>`],
  ];
  return rows
    .filter(([, v]) => v)
    .map(([icon, v]) => `${icon} ${String(v).startsWith("<") || /<b>/.test(String(v)) ? v : escHtml(v)}`)
    .slice(0, max);
}

// 4 alag dhaanche — post ki id se tay hota hai, isliye har baar ek jaisa nahi lagta
const LAYOUTS = [
  (b) => [`${b.icon} <b>${b.label}</b>`, ``, `<b>${b.title}</b>`, ``, ...b.facts, ...(b.teaser ? [``, `💬 <i>${b.teaser}</i>`] : []), ``, `👇 <b>पूरी जानकारी (विस्तार से) नीचे बटन पर</b>`],
  (b) => [`🚨 <b>${b.label} | CG Rojgar Update</b>`, `<b>${b.title}</b>`, ``, ...b.facts.map((f) => `▪️ ${f}`), ...(b.teaser ? [``, b.teaser] : []), ``, `📖 पूरा लेख पढ़ें 👇`],
  (b) => [`<b>${b.title}</b>`, `${b.icon} ${b.label}`, ``, ...b.facts, ``, ...(b.teaser ? [`✨ ${b.teaser}`, ``] : []), `🔗 आवेदन / डाउनलोड व पूरा विवरण 👇`],
  (b) => [`🔔 <b>ताज़ा अपडेट</b> • ${b.label}`, ``, `📌 <b>${b.title}</b>`, ...b.facts.map((f) => `   ${f}`), ...(b.teaser ? [``, `ℹ️ ${b.teaser}`] : []), ``, `⬇️ <b>पूरा विवरण, पात्रता व प्रक्रिया यहाँ पढ़ें</b>`],
];

const BUTTON_TEXTS = ["📖 पूरी जानकारी पढ़ें", "🔍 पूरा विवरण देखें", "✅ विस्तार से जानें", "📄 पूरा लेख खोलें"];

// Har type ke liye chhoti hook line (teaser) — post ke seed se ek chuni jaati hai
const HOOKS = {
  job: ["पात्रता, आवेदन प्रक्रिया, जरूरी दस्तावेज और तैयारी की पूरी जानकारी वेबसाइट पर।", "कौन आवेदन कर सकता है और कैसे — सब कुछ आसान भाषा में।", "आवेदन से पहले यह पूरा विवरण जरूर पढ़ें।"],
  result: ["रिजल्ट कैसे देखें, कट-ऑफ और अगला चरण — पूरी जानकारी वेबसाइट पर।", "अंक, मेरिट और दस्तावेज सत्यापन की तैयारी का पूरा विवरण।"],
  admit_card: ["डाउनलोड प्रक्रिया, जाँचने योग्य बातें और परीक्षा-दिन के नियम वेबसाइट पर।", "परीक्षा केंद्र पर क्या ले जाएँ — पूरी गाइड।"],
  answer_key: ["अंक कैसे निकालें और आपत्ति कैसे दर्ज करें — पूरी प्रक्रिया वेबसाइट पर।", "उत्तर मिलाने से लेकर आपत्ति तक की पूरी गाइड।"],
  syllabus: ["परीक्षा पैटर्न और विषयवार तैयारी की पूरी रणनीति वेबसाइट पर।", "सिलेबस को समझकर तैयारी की सही शुरुआत करें।"],
  exam: ["परीक्षा से पहले की तैयारी और जरूरी बातें वेबसाइट पर।", "तारीख, केंद्र और रणनीति की पूरी जानकारी।"],
};

export function buildShortPost(job) {
  const type = detectType(job);
  const badge = TYPE_BADGES[type] || TYPE_BADGES.job;
  const seed = hashSeed(String(job.id));
  const hooks = HOOKS[type] || HOOKS.job;
  const teaser = TG_SHOW_TEASER && hasArticle(job) ? escHtml(hooks[seed % hooks.length]) : "";
  const parts = {
    ...badge,
    title: escHtml(clip(job.title, 140)),
    facts: keyFacts(job, TG_STYLE === "compact" ? 1 : 4),
    teaser: TG_STYLE === "compact" ? "" : teaser,
  };
  const link = `${SITE_URL}#job=${encodeURIComponent(String(job.id))}`;
  const text = [
    ...LAYOUTS[seed % LAYOUTS.length](parts),
    ``,
    `#CGRojgarUpdate #${type === "job" ? "SarkariNaukri" : "ExamUpdate"} #Chhattisgarh`,
  ].join("\n").replace(/\n{3,}/g, "\n\n").slice(0, 1000);

  return {
    text,
    link,
    buttonText: BUTTON_TEXTS[(seed >>> 3) % BUTTON_TEXTS.length],
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function run() {
  const since = new Date(Date.now() - FRESH_HOURS * 3600 * 1000).toISOString();
  const query =
    `${SUPABASE_URL}/rest/v1/jobs?select=*` +
    `&status=eq.published&order=created_at.desc&limit=80&created_at=gte.${encodeURIComponent(since)}`;
  const res = await fetch(query, { headers: auth });
  if (!res.ok) throw new Error(`Failed to fetch published jobs: ${res.status} ${(await res.text()).slice(0, 200)}`);

  const rows = await res.json();
  const todayIso = new Date().toISOString().slice(0, 10);
  const waitMs = WAIT_FOR_ARTICLE_MIN * 60 * 1000;

  const eligible = rows
    .filter((j) => j && j.id && !SKIP_SLUGS.includes(j.slug))
    .filter((j) => !String(j.details || "").includes("[TG_SENT]"))
    .filter((j) => !OTHER_STATES_REGEX.test(String(j.title || "")))
    .filter((j) => !(j.last_date && /^\d{4}-\d{2}-\d{2}$/.test(String(j.last_date)) && String(j.last_date) < todayIso))
    // lekh ban chuka ho, ya intezaar ka samay nikal chuka ho
    .filter((j) => hasArticle(j) || Date.now() - new Date(j.created_at).getTime() >= waitMs);

  const waiting = rows.filter((j) => j?.id && !String(j.details || "").includes("[TG_SENT]") && !hasArticle(j)).length - eligible.filter((j) => !hasArticle(j)).length;
  if (waiting > 0) console.log(`⏳ ${waiting} posts ka lekh abhi ban raha hai, unhe agli baar bheja jayega.`);

  const queue = eligible
    .sort((a, b) => (detectType(a) === "job" ? 0 : 1) - (detectType(b) === "job" ? 0 : 1))
    .slice(0, MAX_POSTS_PER_RUN)
    .reverse();

  if (!queue.length) {
    console.log("✅ Koi nayi unposted bharti nahi hai. Telegram par kuch nahi bheja.");
    return;
  }
  console.log(`🚀 ${queue.length} post short format me bheji ja rahi hain (style=${TG_STYLE})...`);

  let markFailed = 0;
  for (let i = 0; i < queue.length; i++) {
    const job = queue[i];
    const post = buildShortPost(job);

    const tg = await fetch(`${process.env.TG_API_BASE || "https://api.telegram.org"}/bot${TG_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: TG_CHAT_ID,
        text: post.text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: { inline_keyboard: [[{ text: post.buttonText, url: post.link }]] },
      }),
    });

    const tgData = await tg.json().catch(() => ({}));
    if (!tg.ok || !tgData.ok) {
      console.error(`❌ Job (${job.id}) Telegram error:`, JSON.stringify(tgData));
      continue;
    }

    // re-read karke [TG_SENT] jodo, taaki beech me bane lekh ya admin edit ud na jaye
    const freshRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?select=details&id=eq.${encodeURIComponent(job.id)}&limit=1`, { headers: auth });
    const freshDetails = freshRes.ok ? ((await freshRes.json())[0]?.details ?? job.details) : job.details;
    const updatedDetails = freshDetails ? `${freshDetails}\n[TG_SENT]` : "[TG_SENT]";
    const patch = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ details: updatedDetails }),
    });

    if (!patch.ok) {
      markFailed++;
      console.error(`⚠️ TG_SENT mark nahi hua (${job.id}): ${patch.status}`);
    } else {
      console.log(`✅ [${i + 1}/${queue.length}] Sent: ${job.title}`);
    }
    if (i < queue.length - 1) await sleep(DELAY_BETWEEN_POSTS_MS);
  }
  if (markFailed) process.exitCode = 1;
}

// sirf seedha chalane par run ho (test me import karne par nahi)
import { fileURLToPath } from "node:url";
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  run().catch((e) => { console.error(e.message); process.exit(1); });
}
