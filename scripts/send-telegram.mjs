const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TG_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN;
const TG_CHAT_ID = process.env.TELEGRAM_CHAT_ID;
const SITE_URL = "https://cg-rojgar-update.github.io/cg-rojgar-update/";

if (!SUPABASE_URL || !SERVICE_KEY || !TG_BOT_TOKEN || !TG_CHAT_ID) {
  console.error("Missing required environment variables.");
  process.exit(1);
}

const sbHeaders = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=representation"
};

function formatTelegramCaption(job) {
  const postLink = `${SITE_URL}#job=${encodeURIComponent(String(job.id))}`;
  return [
    `📢 CG ROJGAR UPDATE`,
    ``,
    `${job.title}`,
    ``,
    ``,
    `🔗 Poori Jankari: ${postLink}`,
    ``,
    `Apply karne se pehle official notification zaroor verify karein.`
  ].join("\n");
}

async function run() {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/jobs?select=id,slug,title,status,details&status=eq.published&order=created_at.desc&limit=25`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
  );

  if (!res.ok) {
    console.error("Failed to fetch published jobs:", res.status);
    process.exit(1);
  }

  const jobs = await res.json();
  let sent = 0;

  for (const job of jobs) {
    if (!job || job.slug === "site-master-config" || job.slug === "config-channel-links" || job.slug === "quiz-auto-bank") {
      continue;
    }
    const detailsStr = String(job.details || "");
    if (detailsStr.includes("[TG_SENT]")) continue;

    const tgRes = await fetch(`https://api.telegram.org/bot${TG_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: TG_CHAT_ID,
        text: formatTelegramCaption(job),
        disable_web_page_preview: false
      })
    });

    const tgData = await tgRes.json().catch(() => ({}));
    if (tgRes.ok && tgData.ok) {
      const nextDetails = detailsStr ? `${detailsStr}\n[TG_SENT]` : "[TG_SENT]";
      await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`, {
        method: "PATCH",
        headers: sbHeaders,
        body: JSON.stringify({ details: nextDetails })
      });
      sent++;
      console.log(`Sent: ${job.title}`);
    } else {
      console.error(`Failed for ${job.title}:`, JSON.stringify(tgData));
    }
  }

  console.log(`Done. Sent ${sent} post(s).`);
}

run();
