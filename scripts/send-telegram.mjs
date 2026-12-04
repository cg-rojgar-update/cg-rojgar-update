// scripts/send-telegram.mjs
// Har published bharti ko ALAG-ALAG (Single) Telegram post me full details aur alag-alag caption ke saath bhejta hai.

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TG_BOT_TOKEN = String(process.env.TELEGRAM_BOT_TOKEN || "").trim().replace(/^bot/i, "");
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID;

const SITE_URL = (process.env.SITE_BASE_URL || "https://cg-rojgar-update.github.io/").replace(/\/?$/, "/");
const MAX_POSTS_PER_RUN = Number(process.env.MAX_POSTS_PER_RUN || 5);
const FRESH_HOURS = Number(process.env.TG_FRESH_HOURS || 48);
const DELAY_BETWEEN_POSTS_MS = Number(process.env.DELAY_BETWEEN_POSTS_MS || 3500);

if (!SUPABASE_URL || !SERVICE_KEY || !TG_BOT_TOKEN || !TG_CHAT_ID) {
  console.error("❌ Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY / TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID.");
  process.exit(1);
}

const auth = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` };
const SKIP_SLUGS = ["site-master-config", "config-channel-links", "quiz-auto-bank"];

// Doosre rajyon ki local bharti ko Telegram par jane se rokne ke liye
const OTHER_STATES_REGEX =
  /\b(uttar pradesh|uppsc|upsssc|upessc|up police|up tet|bihar|bpsc|bssc|btsc|madhya pradesh|mppsc|mponline|mpesb|vyapam mp|rajasthan|rpsc|rsmssb|haryana|hssc|hpsc|maharashtra|mpsc|gujarat|gpsc|odisha|ossc|opsc|jharkhand|jssc|jpsc|west bengal|wbpsc|punjab|psssb|ppsc|tamil nadu|tnpsc|karnataka|kpsc|kerala|telangana|tspsc|andhra|appsc|assam|apsc|ukpsc|uksssc|hppsc)\b/i;

const TYPE_BADGES = {
  job: "📢 नई भर्ती विज्ञापन",
  result: "🏆 परीक्षा परिणाम / मेरिट लिस्ट",
  admit_card: "🎫 प्रवेश पत्र (Admit Card)",
  answer_key: "📝 मॉडल उत्तर कुंजी (Answer Key)",
  syllabus: "📚 परीक्षा पाठ्यक्रम (Syllabus)",
  exam: "🗓️ परीक्षा तिथि सूचना",
};

function detectType(job) {
  const pt = String(job.post_type || "");
  if (pt && pt !== "job" && TYPE_BADGES[pt]) return pt;
  const t = String(job.title || "").toLowerCase();
  if (/answer\s*key|model\s*answer|उत्तर\s*कुंजी/.test(t)) return "answer_key";
  if (/admit\s*card|hall\s*ticket|प्रवेश\s*पत्र/.test(t)) return "admit_card";
  if (/result|merit\s*list|परिणाम|चयन\s*सूची|रिज़ल्ट|रिजल्ट/.test(t)) return "result";
  if (/syllabus|पाठ्यक्रम|सिलेबस/.test(t)) return "syllabus";
  return "job";
}

function escHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function cleanText(v) {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

function fieldVal(v, fallback = "आधिकारिक नोटिफिकेशन देखें") {
  const s = cleanText(v);
  if (!s || /^(not verified|not available|n\/a|na|null|undefined|-)$/i.test(s)) {
    return fallback;
  }
  return s;
}

function formatLastDate(raw) {
  const s = cleanText(raw);
  if (!s || /^(not verified|not available|n\/a|null|undefined|-)$/i.test(s)) {
    return "आधिकारिक नोटिफिकेशन देखें";
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    return s.slice(0, 10).split("-").reverse().join("-");
  }
  return s;
}

// Har post ke liye alag-alag unique caption aur intro hooks
const UNIQUE_CAPTIONS = [
  (job, badge) => ({
    top: `🚨 <b>${badge} | ब्रेकिंग रोजगार समाचार!</b>`,
    hook: `📢 <b>${escHtml(fieldVal(job.district, "छत्तीसगढ़"))}</b> और राज्य के युवाओं के लिए <b>${escHtml(fieldVal(job.department))}</b> में नया अवसर जारी हुआ है। पूरी जानकारी नीचे पढ़ें:`
  }),
  (job, badge) => ({
    top: `🔥 <b>${badge} • आवेदन / अपडेट जारी</b>`,
    hook: `🎯 <b>${escHtml(fieldVal(job.department))}</b> द्वारा जारी इस महत्वपूर्ण सूचना को बिल्कुल न चूकें! योग्यता, आयु सीमा और आवेदन प्रक्रिया नीचे देखें:`
  }),
  (job, badge) => ({
    top: `⚡ <b>${badge} | महत्वपूर्ण रोजगार अलर्ट</b>`,
    hook: `📋 <b>${escHtml(job.title)}</b> से जुड़ी आधिकारिक अधिसूचना पोर्टल पर लाइव कर दी गई है। समय रहते पूरी जानकारी जांच लें:`
  }),
  (job, badge) => ({
    top: `🌟 <b>CG Rojgar Special • ${badge}</b>`,
    hook: `💼 नौकरी की तैयारी कर रहे अभ्यर्थियों के लिए बड़ी खबर! <b>${escHtml(fieldVal(job.department))}</b> की इस अपडेट का पूरा विवरण यहाँ दिया गया है:`
  }),
  (job, badge) => ({
    top: `📌 <b>${badge} | पद, पात्रता एवं पूरी जानकारी</b>`,
    hook: `✅ <b>${escHtml(fieldVal(job.district, "छत्तीसगढ़"))}</b> क्षेत्र के उम्मीदवारों के लिए उपयोगी अपडेट। आवेदन करने से पहले नीचे दिए गए सभी बिंदु ध्यान से पढ़ें:`
  }),
  (job, badge) => ({
    top: `🔔 <b>ताज़ा रोजगार समाचार • ${badge}</b>`,
    hook: `🏛️ <b>${escHtml(fieldVal(job.department))}</b> में करियर और परीक्षा से जुड़ी नई सूचना प्रकाशित हुई है। विस्तृत विवरण नीचे उपलब्ध है:`
  })
];

const UNIQUE_CTAS = [
  `👉 <b>पूरी जानकारी व ऑफिशियल नोटिफिकेशन लिंक के लिए नीचे क्लिक करें:</b>`,
  `🔗 <b>विस्तृत विज्ञापन पढ़ने और आवेदन करने के लिए यहाँ जाएं:</b>`,
  `📲 <b>ऑफिशियल PDF व अप्लाई लिंक खोलने के लिए नीचे टच करें:</b>`,
  `⬇️ <b>आधिकारिक वेबसाइट और संपूर्ण विवरण का लिंक नीचे है:</b>`
];

function buildSingleDetailedPost(job, index) {
  const type = detectType(job);
  const badge = TYPE_BADGES[type] || TYPE_BADGES.job;

  // Har post ko alag caption dene ke liye unique seed
  const seed = String(job.id || "").split("").reduce((sum, ch) => sum + ch.charCodeAt(0), index * 11);
  const cap = UNIQUE_CAPTIONS[seed % UNIQUE_CAPTIONS.length](job, badge);
  const cta = UNIQUE_CTAS[seed % UNIQUE_CTAS.length];

  const postLink = `${SITE_URL}#job=${encodeURIComponent(String(job.id))}`;

  // Clean full explanation/details
  const rawDesc = String(job.details || job.summary || "")
    .replace(/\[TG_SENT\]/g, "")
    .replace(/\[AI_ARTICLE\]/g, "")
    .replace(/महत्वपूर्ण सूचना: यह अपडेट स्वचालित फीड स्कैनर[^\n]*/g, "")
    .trim();

  const fullExplanation = rawDesc.length > 420
    ? `${rawDesc.slice(0, 417)}...`
    : (rawDesc || `${job.title} से जुड़ी संपूर्ण शैक्षणिक योग्यता, चयन प्रक्रिया, आवेदन शुल्क और आधिकारिक नोटिफिकेशन लिंक हमारी वेबसाइट पर उपलब्ध है।`);

  const distTag = String(job.district || "Chhattisgarh").replace(/[^a-zA-Z0-9\u0900-\u097F]/g, "") || "CGJobs";

  return [
    cap.top,
    ``,
    cap.hook,
    ``,
    `📌 <b>पद / शीर्षक:</b> ${escHtml(cleanText(job.title))}`,
    `🏢 <b>विभाग / बोर्ड:</b> ${escHtml(fieldVal(job.department))}`,
    `📍 <b>जिला / क्षेत्र:</b> ${escHtml(fieldVal(job.district, "छत्तीसगढ़ / All India"))}`,
    `👥 <b>कुल पद:</b> ${escHtml(fieldVal(job.posts))}`,
    `🎓 <b>शैक्षणिक योग्यता:</b> ${escHtml(fieldVal(job.qualification))}`,
    `🎂 <b>आयु सीमा:</b> ${escHtml(fieldVal(job.age_limit))}`,
    `💰 <b>वेतनमान (Salary):</b> ${escHtml(fieldVal(job.salary))}`,
    `📅 <b>अंतिम तिथि (Last Date):</b> <b>${escHtml(formatLastDate(job.last_date))}</b>`,
    ``,
    `📝 <b>विस्तृत जानकारी (Full Details):</b>`,
    `${escHtml(fullExplanation)}`,
    ``,
    cta,
    `🌐 <a href="${postLink}">${postLink}</a>`,
    ``,
    `━━━━━━━━━━━━━━━━━━━━`,
    `⚠️ <i>आवेदन करने से पहले आधिकारिक नोटिफिकेशन अवश्य जांच लें।</i>`,
    `#CGRojgarUpdate #ChhattisgarhJobs #${distTag} #SarkariNaukri`
  ].join("\n").slice(0, 4096);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  const since = new Date(Date.now() - FRESH_HOURS * 3600 * 1000).toISOString();
  const query =
    `${SUPABASE_URL}/rest/v1/jobs?select=*` +
    `&status=eq.published&order=created_at.desc&limit=80&created_at=gte.${encodeURIComponent(since)}`;

  const res = await fetch(query, { headers: auth });
  if (!res.ok) {
    throw new Error(`Failed to fetch published jobs: ${res.status} ${(await res.text()).slice(0, 200)}`);
  }

  const allRows = await res.json();
  const todayIso = new Date().toISOString().slice(0, 10);

  const queue = allRows
    .filter((j) => j && j.id && !SKIP_SLUGS.includes(j.slug))
    .filter((j) => !String(j.details || "").includes("[TG_SENT]"))
    .filter((j) => !OTHER_STATES_REGEX.test(String(j.title || "")))
    .filter((j) => !(j.last_date && /^\d{4}-\d{2}-\d{2}$/.test(String(j.last_date)) && String(j.last_date) < todayIso))
    .sort((a, b) => (detectType(a) === "job" ? 0 : 1) - (detectType(b) === "job" ? 0 : 1))
    .slice(0, MAX_POSTS_PER_RUN)
    .reverse(); // Purane se naye kram me bhejein

  if (!queue.length) {
    console.log("✅ Koi nayi unposted bharti nahi hai. Telegram par kuch nahi bheja.");
    return;
  }

  console.log(`🚀 Kul ${queue.length} jobs ko alag-alag single detailed post me bheja ja raha hai...`);

  let markFailed = 0;
  for (let i = 0; i < queue.length; i++) {
    const job = queue[i];
    const messageText = buildSingleDetailedPost(job, i);

    const tg = await fetch(`${process.env.TG_API_BASE || "https://api.telegram.org"}/bot${TG_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: TG_CHAT_ID,
        text: messageText,
        parse_mode: "HTML",
        disable_web_page_preview: false
      }),
    });

    const tgData = await tg.json().catch(() => ({}));
    if (!tg.ok || !tgData.ok) {
      console.error(`❌ Job (${job.id}) Telegram error:`, JSON.stringify(tgData));
      continue;
    }

    // Supabase me [TG_SENT] mark karo taaki dobara repeat na ho
    const updatedDetails = job.details ? `${job.details}\n[TG_SENT]` : "[TG_SENT]";
    const patch = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`, {
      method: "PATCH",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({ details: updatedDetails }),
    });

    if (!patch.ok) {
      markFailed++;
      console.error(`⚠️ TG_SENT mark nahi hua (${job.id}): ${patch.status}`);
    } else {
      console.log(`✅ [${i + 1}/${queue.length}] Single Detailed Post Sent: ${job.title}`);
    }

    if (i < queue.length - 1) {
      await sleep(DELAY_BETWEEN_POSTS_MS);
    }
  }

  if (markFailed) process.exitCode = 1;
}

run().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
