import crypto from "node:crypto";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

if (!SUPABASE_URL || !SERVICE_KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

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

function makeQuestionHash(category, qHi, qEn) {
  const norm = `${category}::${String(qHi || "").toLowerCase().replace(/\s+/g, " ").trim()}::${String(qEn || "").toLowerCase().replace(/\s+/g, " ").trim()}`;
  return crypto.createHash("sha256").update(norm).digest("hex");
}

function verifyQuestionItem(item, expectedCategory) {
  if (!item || typeof item !== "object") return null;
  const qHi = String(item.question_hi || "").trim();
  const qEn = String(item.question_en || "").trim();
  const optHi = Array.isArray(item.options_hi) ? item.options_hi.map(s => String(s || "").trim()) : [];
  const optEn = Array.isArray(item.options_en) ? item.options_en.map(s => String(s || "").trim()) : [];
  const ans = Number(item.correct_option);

  if (qHi.length < 8 || qEn.length < 8) return null;
  if (optHi.length !== 4 || optEn.length !== 4) return null;
  if (optHi.some(o => !o) || optEn.some(o => !o)) return null;

  const uniqueHi = new Set(optHi.map(o => o.toLowerCase()));
  const uniqueEn = new Set(optEn.map(o => o.toLowerCase()));
  if (uniqueHi.size < 4 || uniqueEn.size < 4) return null;
  if (!Number.isInteger(ans) || ans < 0 || ans > 3) return null;

  const expHi = String(item.explanation_hi || "").trim();
  const expEn = String(item.explanation_en || "").trim();
  if (!expHi || !expEn) return null;

  return {
    category: expectedCategory,
    subject: String(item.subject || expectedCategory).trim().slice(0, 80),
    question_hi: qHi,
    question_en: qEn,
    option_a_hi: optHi[0],
    option_b_hi: optHi[1],
    option_c_hi: optHi[2],
    option_d_hi: optHi[3],
    option_a_en: optEn[0],
    option_b_en: optEn[1],
    option_c_en: optEn[2],
    option_d_en: optEn[3],
    correct_option: ans,
    explanation_hi: expHi,
    explanation_en: expEn,
    source_ref: String(item.source_ref || "Verified Exam Reference").trim().slice(0, 120),
    question_hash: makeQuestionHash(expectedCategory, qHi, qEn),
    is_verified: false,
    is_published: true
  };
}

async function generateBatch(category, count, topicDesc, todayIst) {
  if (!GEMINI_API_KEY) return [];
  const prompt = `Generate exactly ${count} accurate, exam-grade multiple-choice questions for category "${category}" (${topicDesc}) as of date ${todayIst}.
Target exams: CGPSC, CG Vyapam, SSC, Railway, and competitive exams.
Every question MUST be factually verifiable, non-ambiguous, and provided in BOTH Hindi and English.
Return ONLY a valid JSON array of ${count} objects with exact keys:
- subject (string)
- question_hi (string in Hindi)
- question_en (string in English)
- options_hi (array of 4 distinct strings in Hindi)
- options_en (array of 4 distinct strings in English)
- correct_option (integer 0, 1, 2, or 3)
- explanation_hi (concise factual explanation in Hindi)
- explanation_en (concise factual explanation in English)
- source_ref (short factual source/topic label)`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" }
      })
    }
  );
  if (!res.ok) { console.error("Gemini API error:", res.status, (await res.text()).slice(0, 200)); return []; }
  const json = await res.json();
  const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map(x => verifyQuestionItem(x, category)).filter(Boolean);
  } catch (_) {
    return [];
  }
}

// Doosri baar AI se bina answer dikhaye solve karwao; mel na khaye to question hatao.
async function crossCheck(rows) {
  if (!rows.length) return [];
  const list = rows.map((r, i) => ({ i, q: r.question_en, options: [r.option_a_en, r.option_b_en, r.option_c_en, r.option_d_en] }));
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: `Solve each MCQ independently. Return ONLY a JSON array of {"i": number, "answer": 0-3, or -1 if unsure, ambiguous or more than one option is correct}.\n${JSON.stringify(list)}` }] }], generationConfig: { responseMimeType: "application/json" } })
  });
  if (!res.ok) { console.error("Cross-check failed:", res.status); return []; }
  try {
    const out = JSON.parse((await res.json()).candidates[0].content.parts[0].text);
    const ans = new Map(out.map(x => [Number(x.i), Number(x.answer)]));
    return rows.filter((r, i) => ans.get(i) === r.correct_option);
  } catch (_) { return []; }
}

async function main() {
  const todayIst = getIstDateIso();
  if (!GEMINI_API_KEY) { console.error("GEMINI_API_KEY missing"); process.exit(1); }

  const existingRes = await fetch(
    `${SUPABASE_URL}/rest/v1/daily_gk_questions?select=question_hash`,
    { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
  );
  const existingRows = existingRes.ok ? await existingRes.json() : [];
  const seenHashes = new Set(existingRows.map(r => r.question_hash).filter(Boolean));

  const cgBatch1 = await generateBatch("cg_gk", 15, "Chhattisgarh Geography, Districts, Rivers, History, Tribes", todayIst);
  const cgBatch2 = await generateBatch("cg_gk", 15, "Chhattisgarh Culture, Economy, Minerals, Schemes, Polity", todayIst);
  const inBatch1 = await generateBatch("india_gk", 15, "Indian Polity, Constitution, History, Geography", todayIst);
  const inBatch2 = await generateBatch("india_gk", 15, "Indian Economy, General Science, Computer, Static GK", todayIst);
  const caBatch1 = await generateBatch("current_affairs", 15, "Verified Chhattisgarh, National & International Current Affairs", todayIst);

  // Current affairs AI ki memory se purane ya galat ho sakte hain: Admin review tak unpublished.
  const checked = [];
  for (const batch of [cgBatch1, cgBatch2, inBatch1, inBatch2]) checked.push(...await crossCheck(batch));
  checked.push(...caBatch1.map(r => ({ ...r, is_published: false, is_verified: false })));
  const uniqueRows = [];
  for (const row of checked) {
    if (seenHashes.has(row.question_hash)) continue;
    seenHashes.add(row.question_hash);
    uniqueRows.push({ ...row, question_date: todayIst });
  }
  if (!uniqueRows.length) { console.error("No new questions generated."); process.exit(1); }

  for (let i = 0; i < uniqueRows.length; i += 25) {
    const chunk = uniqueRows.slice(i, i + 25);
    const saveRes = await fetch(`${SUPABASE_URL}/rest/v1/daily_gk_questions?on_conflict=question_hash`, {
      method: "POST",
      headers: { ...sbHeaders, Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(chunk)
    });
    if (!saveRes.ok) { console.error("Insert failed:", (await saveRes.text()).slice(0, 300)); process.exit(1); }
  }
  console.log(`Daily GK/CA run complete for ${todayIst}. Inserted: ${uniqueRows.length}`);
}

main();
