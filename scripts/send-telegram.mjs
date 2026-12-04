// Telegram par kam aur kaam ke messages bhejta hai.
//  - Har run me MAX 1 message (naye updates ka digest, max 5 items)
//  - Sirf pichhle FRESH_HOURS ghante ki published bharti
//  - Link hamesha website ka sahi link: https://cg-rojgar-update.github.io/#job=<id>
//  - Koi AI caption nahi (lambi posts hi spam lag rahi thi)

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TG_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || "").trim().replace(/^bot/i, "");
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

const SITE_URL = (process.env.SITE_BASE_URL || "https://cg-rojgar-update.github.io/").replace(/\/?$/, "/");
const MAX_ITEMS_PER_MESSAGE = Number(process.env.TG_MAX_ITEMS || 5);
const FRESH_HOURS = Number(process.env.TG_FRESH_HOURS || 24);

if (!SUPABASE_URL || !SERVICE_KEY || !TG_BOT_TOKEN || !TG_CHAT_ID) {
  console.error("Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID.");
  process.exit(1);
}

const auth = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };

const SKIP_SLUGS = ["site-master-config", "config-channel-links", "quiz-auto-bank"];

// Doosre rajyon ki local bharti ko Telegram par jane se rokne ke liye
const OTHER_STATES_REGEX =
  /\b(uttar pradesh|uppsc|upsssc|upessc|up police|up tet|bihar|bpsc|bssc|btsc|madhya pradesh|mppsc|mponline|mpesb|vyapam mp|rajasthan|rpsc|rsmssb|haryana|hssc|hpsc|maharashtra|mpsc|gujarat|gpsc|odisha|ossc|opsc|jharkhand|jssc|jpsc|west bengal|wbpsc|punjab|psssb|ppsc|tamil nadu|tnpsc|karnataka|kpsc|kerala|telangana|tspsc|andhra|appsc|assam|apsc|ukpsc|uksssc|hppsc)\b/i;

const HEADS = {
  job: "📢 नई भर्ती",
  result: "🏆 रिज़ल्ट",
  admit_card: "🎫 एडमिट कार्ड",
  answer_key: "📝 आंसर की",
  syllabus: "📚 सिलेबस",
  exam: "🗓️ परीक्षा सूचना",
};

function detectType(job) {
  const pt = String(job.post_type || "");
  if (pt && pt !== "job" && HEADS[pt]) return pt;
  const t = String(job.title || "").toLowerCase();
  if (/answer\s*key|model\s*answer|उत्तर\s*कुंजी/.test(t)) return "answer_key";
  if (/admit\s*card|hall\s*ticket|प्रवेश\s*पत्र/.test(t)) return "admit_card";
  if (/result|merit\s*list|परिणाम|चयन\s*सूची|रिज़ल्ट|रिजल्ट/.test(t)) return "result";
  if (/syllabus|पाठ्यक्रम|सिलेबस/.test(t)) return "syllabus";
  return "job";
}

const clean = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
const known = (v) => {
  const s = clean(v);
  return s && !/^(not verified|not available|n\/a|null|नोटिफिकेशन देखें)$/i.test(s) ? s : "";
};

function linkFor(job) {
  return `${SITE_URL}#job=${encodeURIComponent(String(job.id))}`;
}

function formatItem(job, withNumber) {
  const type = detectType(job);
  const title = clean(job.title).slice(0, 160);
  const meta = [];
  const dept = known(job.department);
  if (dept) meta.push(`🏢 ${dept.slice(0, 60)}`);
  const dist = known(job.district);
  if (dist && !/^all\b/i.test(dist)) meta.push(`📍 ${dist}`);
  const last = known(job.last_date);
  if (last && /^\d{4}-\d{2}-\d{2}/.test(last)) meta.push(`📅 अंतिम तिथि: ${last.slice(0, 10).split("-").reverse().join("-")}`);
  return `${withNumber ? `${withNumber}. ` : ""}${HEADS[type]}: ${title}${meta.length ? `\n${meta.join("  ")}` : ""}\n🔗 ${linkFor(job)}`;
}

function buildMessage(jobs) {
  if (jobs.length === 1) {
    return `${formatItem(jobs[0])}\n\nआवेदन से पहले आधिकारिक सूचना ज़रूर जाँचें।`.slice(0, 4096);
  }
  const body = jobs.map((j, i) => formatItem(j, i + 1)).join("\n\n");
  return `📋 CG Rojgar Update — ${jobs.length} नए अपडेट\n\n${body}\n\n🌐 सभी अपडेट: ${SITE_URL}\nआवेदन से पहले आधिकारिक सूचना ज़रूर जाँचें।`.slice(0, 4096);
}

async function run() {
  const since = new Date(Date.now() - FRESH_HOURS * 3600 * 1000).toISOString();
  const query =
    `${SUPABASE_URL}/rest/v1/jobs?select=id,title,slug,post_type,department,district,last_date,details,published_at,created_at` +
    `&status=eq.published&order=created_at.desc&limit=60&created_at=gte.${encodeURIComponent(since)}`;
  const res = await fetch(query, { headers: auth });
  if (!res.ok) throw new Error(`Failed to fetch published jobs: ${res.status} ${(await res.text()).slice(0, 200)}`);

  const queue = (await res.json())
    .filter((j) => j && j.id && !SKIP_SLUGS.includes(j.slug))
    .filter((j) => !String(j.details || "").includes("[TG_SENT]"))
    .filter((j) => !OTHER_STATES_REGEX.test(String(j.title || "")))
    // Nayi bharti pehle, phir result/admit card; purani pehle nahi
    .sort((a, b) => (detectType(a) === "job" ? 0 : 1) - (detectType(b) === "job" ? 0 : 1))
    .slice(0, MAX_ITEMS_PER_MESSAGE);

  if (!queue.length) {
    console.log("Koi naya update nahi hai. Telegram par kuch nahi bheja.");
    return;
  }

  const text = buildMessage(queue);
  const tg = await fetch(`${process.env.TG_API_BASE || "https://api.telegram.org"}/bot${TG_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: TG_CHAT_ID, text, disable_web_page_preview: queue.length > 1 }),
  });
  const tgData = await tg.json().catch(() => ({}));
  if (!tg.ok || !tgData.ok) throw new Error(`Telegram error: ${JSON.stringify(tgData)}`);
  console.log(`Sent 1 Telegram message with ${queue.length} update(s).`);

  // Bheje gaye items ko mark karo taaki dobara na jaye
  let markFailed = 0;
  for (const job of queue) {
    const details = job.details ? `${job.details}\n[TG_SENT]` : "[TG_SENT]";
    const patch = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ details }),
    });
    if (!patch.ok) {
      markFailed++;
      console.error(`TG_SENT mark nahi hua (${job.id}): ${patch.status}`);
    }
  }
  if (markFailed) process.exitCode = 1;
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
