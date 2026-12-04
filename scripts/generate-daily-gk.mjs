import crypto from "node:crypto";

const rawSupabaseUrl = String(process.env.SUPABASE_URL || "").trim();
const SUPABASE_URL = rawSupabaseUrl.startsWith("http")
  ? rawSupabaseUrl
  : "https://banhhxxfsjfuqpdftaqx.supabase.co";
const SERVICE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "").trim();
const GEMINI_API_KEY = String(process.env.GEMINI_API_KEY || "").trim();
const PREFERRED_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const AUTO_PUBLISH_GK = process.env.AUTO_PUBLISH_GK !== "false";

if (!SUPABASE_URL || !SERVICE_KEY || !GEMINI_API_KEY || GEMINI_API_KEY.includes("secrets.")) {
  console.error("Missing or invalid SUPABASE_SERVICE_ROLE_KEY or GEMINI_API_KEY (check '$' in workflow file).");
  process.exit(1);
}

const headers = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  "Content-Type": "application/json",
  Prefer: "return=representation",
};

function getIstDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find((p) => p.type === "year").value}-${parts.find((p) => p.type === "month").value}-${parts.find((p) => p.type === "day").value}`;
}

// Text me se pehli poori JSON value (object/array) nikalta hai, strings ka dhyan rakhte hue.
function extractFirstJsonValue(txt) {
  const start = txt.search(/[\[{]/);
  if (start === -1) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < txt.length; i++) {
    const c = txt[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "[" || c === "{") depth++;
    else if (c === "]" || c === "}") {
      depth--;
      if (depth === 0) return txt.slice(start, i + 1);
    }
  }
  return txt.slice(start); // adhura (truncate) JSON
}

// Adhure array se sirf poore objects bachata hai
function salvageObjects(txt) {
  const out = [];
  let depth = 0, inStr = false, esc = false, objStart = -1;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (inStr) {
      if (esc) esc = false;
      else if (c === "\\") esc = true;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === "{") { if (depth === 1) objStart = i; depth++; }
    else if (c === "[") depth++;
    else if (c === "}" || c === "]") {
      depth--;
      if (c === "}" && depth === 1 && objStart !== -1) {
        try { out.push(JSON.parse(txt.slice(objStart, i + 1))); } catch {}
        objStart = -1;
      }
    }
  }
  return out;
}

function safeParseJson(rawText) {
  const txt = String(rawText || "").replace(/```(?:json)?/gi, "").trim();
  const chunk = extractFirstJsonValue(txt);
  if (!chunk) throw new Error("Gemini ne JSON nahi diya");
  const attempts = [
    chunk,
    chunk.replace(/,\s*([}\]])/g, "$1"),
    chunk.replace(/,\s*([}\]])/g, "$1").replace(/([{,]\s*)([a-zA-Z0-9_]+)\s*:/g, '$1"$2":'),
  ];
  for (const a of attempts) {
    try { return JSON.parse(a); } catch {}
  }
  if (chunk.trim().startsWith("[")) {
    const rescued = salvageObjects(chunk);
    if (rescued.length) return rescued;
  }
  throw new Error("JSON parse nahi ho paya");
}

// question_hash column NOT NULL hai: normalized Hindi sawal ka SHA-256
function makeQuestionHash(questionHi) {
  const norm = String(questionHi || "").toLowerCase().replace(/[^a-z0-9\u0900-\u097f]+/g, " ").trim();
  return crypto.createHash("sha256").update(norm).digest("hex");
}

let resolvedActiveModel = null;

async function resolveWorkingGeminiModel() {
  if (resolvedActiveModel) return resolvedActiveModel;

  const listRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(GEMINI_API_KEY)}`
  );
  if (!listRes.ok) {
    const errBody = await listRes.text();
    throw new Error(`Gemini API Key / ListModels failed (${listRes.status}): ${errBody}`);
  }

  const listData = await listRes.json();
  const validModels = (listData.models || [])
    .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
    .map((m) => String(m.name || "").replace(/^models\//, ""));

  console.log("Available Gemini models for your API key:", validModels.join(", "));

  const preferredOrder = [
    PREFERRED_MODEL,
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash",
    "gemini-3.0-flash",
    "gemini-2.5-flash-lite",
    "gemini-2.0-flash",
    "gemini-1.5-flash",
  ];

  for (const candidate of preferredOrder) {
    if (validModels.includes(candidate)) {
      resolvedActiveModel = candidate;
      break;
    }
  }

  if (!resolvedActiveModel) {
    resolvedActiveModel = validModels.find((m) => m.includes("flash")) || validModels[0];
  }

  if (!resolvedActiveModel) {
    throw new Error("No generateContent model available for this GEMINI_API_KEY.");
  }

  console.log(`✅ Selected active Gemini model: ${resolvedActiveModel}`);
  return resolvedActiveModel;
}

async function askGeminiJson(prompt) {
  const modelName = await resolveWorkingGeminiModel();
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.65,
          maxOutputTokens: 8192,
          responseMimeType: "application/json",
        },
      }),
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini HTTP ${res.status} on ${modelName}: ${errText}`);
  }

  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "[]";
  return safeParseJson(raw);
}

async function getExistingQuestionsSet() {
  const set = new Set();
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/daily_gk_questions?select=question_hi,question_hash&order=created_at.desc&limit=3000`,
    { headers }
  );
  if (res.ok) {
    const rows = await res.json();
    for (const r of rows || []) {
      if (r.question_hi) set.add(String(r.question_hi).trim().toLowerCase());
      if (r.question_hash) set.add(String(r.question_hash));
    }
  }
  return set;
}

async function generateCategoryMcqs(category, label, count, existingSet, todayIst) {
  const prompt = `आप CGPSC और CG Vyapam परीक्षा विशेषज्ञ हैं।
"${label}" विषय पर ${count} परीक्षा-उपयोगी बहुविकल्पीय प्रश्न (MCQs) हिंदी और English दोनों में बनाएं।
केवल valid JSON Array लौटाएं (सभी keys और string values double quotes में हों):
[
  {
    "subject": "Topic Name",
    "question_hi": "हिंदी में प्रश्न",
    "question_en": "Question in English",
    "option_a_hi": "विकल्प A",
    "option_b_hi": "विकल्प B",
    "option_c_hi": "विकल्प C",
    "option_d_hi": "विकल्प D",
    "option_a_en": "Option A",
    "option_b_en": "Option B",
    "option_c_en": "Option C",
    "option_d_en": "Option D",
    "correct_option": 0,
    "explanation_hi": "व्याख्या हिंदी में",
    "explanation_en": "Explanation in English"
  }
]`;

  let items;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try { items = await askGeminiJson(prompt); break; }
    catch (err) { console.warn(`${category}: attempt ${attempt} failed: ${err.message}`); }
  }
  if (!Array.isArray(items)) return [];

  const validRows = [];
  for (const q of items) {
    const qHi = String(q.question_hi || "").trim();
    const qEn = String(q.question_en || qHi).trim();
    const ans = Number(q.correct_option);
    if (!qHi || ![0, 1, 2, 3].includes(ans)) continue;
    if (!q.option_a_hi || !q.option_b_hi || !q.option_c_hi || !q.option_d_hi) continue;
    const question_hash = makeQuestionHash(qHi);
    if (existingSet.has(qHi.toLowerCase()) || existingSet.has(question_hash)) continue;

    existingSet.add(qHi.toLowerCase());
    existingSet.add(question_hash);
    validRows.push({
      category,
      subject: String(q.subject || label).slice(0, 80),
      question_hi: qHi,
      question_en: qEn,
      question_hash,
      option_a_hi: String(q.option_a_hi).trim(),
      option_b_hi: String(q.option_b_hi).trim(),
      option_c_hi: String(q.option_c_hi).trim(),
      option_d_hi: String(q.option_d_hi).trim(),
      option_a_en: String(q.option_a_en || q.option_a_hi).trim(),
      option_b_en: String(q.option_b_en || q.option_b_hi).trim(),
      option_c_en: String(q.option_c_en || q.option_c_hi).trim(),
      option_d_en: String(q.option_d_en || q.option_d_hi).trim(),
      correct_option: ans,
      explanation_hi: String(q.explanation_hi || "").trim(),
      explanation_en: String(q.explanation_en || q.explanation_hi || "").trim(),
      question_date: todayIst,
      is_published: AUTO_PUBLISH_GK,
    });
  }
  return validRows;
}

async function generateDailyStudyNote(todayIst) {
  const topics = [
    "छत्तीसगढ़ की प्रमुख नदियाँ एवं अपवाह तंत्र (Rivers of Chhattisgarh)",
    "छत्तीसगढ़ के प्रमुख राष्ट्रीय उद्यान एवं अभयारण्य (National Parks & Sanctuaries of CG)",
    "भारतीय संविधान की प्रमुख अनुसूचियाँ एवं भाग (Schedules & Parts of Indian Constitution)",
    "छत्तीसगढ़ की जनजातियाँ एवं लोक संस्कृति (Tribes & Folk Culture of CG)",
    "कंप्यूटर शॉर्टकट कीज़ एवं मेमोरी इकाइयाँ (Computer Fundamentals for Vyapam)",
  ];
  const topic = topics[new Date().getDate() % topics.length];

  const prompt = `CGPSC और CG Vyapam के छात्रों के लिए "${topic}" विषय पर परीक्षा-उपयोगी स्टडी नोट्स हिंदी और English दोनों में लिखें।
केवल valid JSON ऑब्जेक्ट लौटाएं:
{
  "subject": "विषय का नाम",
  "title_hi": "हिंदी शीर्षक",
  "title_en": "English Title",
  "content_hi": "हिंदी में 250 शब्दों के मुख्य बिंदु",
  "content_en": "English summary points (200 words)"
}`;

  try {
    const note = await askGeminiJson(prompt);
    if (!note?.title_hi || !note?.content_hi) return null;

    let moduleId = null;
    const modRes = await fetch(
      `${SUPABASE_URL}/rest/v1/education_modules?select=id&is_active=eq.true&limit=1`,
      { headers }
    );
    if (modRes.ok) {
      const mods = await modRes.json();
      moduleId = mods?.[0]?.id || null;
    }

    return {
      module_id: moduleId,
      slug: `daily-note-${todayIst}-${Date.now().toString(36)}`,
      title_hi: String(note.title_hi).trim(),
      title_en: String(note.title_en || note.title_hi).trim(),
      subject: String(note.subject || "CGPSC / Vyapam").trim(),
      material_type: "notes",
      exam_tag: "CGPSC / Vyapam",
      content_hi: String(note.content_hi).trim(),
      content_en: String(note.content_en || note.content_hi).trim(),
      is_published: AUTO_PUBLISH_GK,
    };
  } catch (err) {
    console.warn("Study note generation skipped:", err.message);
    return null;
  }
}

async function run() {
  const todayIst = getIstDate();
  console.log(`Starting Daily AI GK & Quiz Generator for IST Date: ${todayIst}...`);
  const existingSet = await getExistingQuestionsSet();

  const cgQuestions = await generateCategoryMcqs(
    "cg_gk",
    "Chhattisgarh General Knowledge (छत्तीसगढ़ सामान्य ज्ञान)",
    15,
    existingSet,
    todayIst
  );
  console.log(`Generated CG GK questions: ${cgQuestions.length}`);

  const indiaQuestions = await generateCategoryMcqs(
    "india_gk",
    "India General Knowledge (भारतीय संविधान, इतिहास, भूगोल, विज्ञान, कंप्यूटर)",
    15,
    existingSet,
    todayIst
  );
  console.log(`Generated India GK questions: ${indiaQuestions.length}`);

  const caQuestions = await generateCategoryMcqs(
    "current_affairs",
    "Chhattisgarh & National Current Affairs 2026",
    15,
    existingSet,
    todayIst
  );
  console.log(`Generated Current Affairs questions: ${caQuestions.length}`);

  const allRows = [...cgQuestions, ...indiaQuestions, ...caQuestions];
  if (allRows.length > 0) {
    const post = (rows) => fetch(`${SUPABASE_URL}/rest/v1/daily_gk_questions`, {
      method: "POST",
      headers,
      body: JSON.stringify(rows),
    });
    const explain = async (res) => {
      const body = await res.text();
      try { const j = JSON.parse(body); return `${j.code || ""} ${j.message || ""} | hint: ${j.hint || "-"}`; }
      catch { return body.slice(0, 400); }
    };

    const insertRes = await post(allRows);
    if (insertRes.ok) {
      console.log(`✅ Successfully inserted ${allRows.length} bilingual GK questions!`);
    } else {
      console.warn(`Batch insert failed (HTTP ${insertRes.status}): ${await explain(insertRes)} — ek-ek karke try kar raha hoon.`);
      let ok = 0, lastErr = "";
      for (const row of allRows) {
        const r = await post([row]);
        if (r.ok) ok++;
        else lastErr = await explain(r);
      }
      console.log(`Row-by-row insert: ${ok}/${allRows.length} saved.`);
      if (ok === 0) throw new Error(`Failed to insert GK questions: ${lastErr}`);
    }
  }

  const studyNote = await generateDailyStudyNote(todayIst);
  if (studyNote) {
    const noteRes = await fetch(`${SUPABASE_URL}/rest/v1/study_materials`, {
      method: "POST",
      headers,
      body: JSON.stringify([studyNote]),
    });
    if (noteRes.ok) {
      console.log(`✅ Successfully inserted Study Note: ${studyNote.title_hi}`);
    } else {
      console.warn(`Study note insert failed (HTTP ${noteRes.status}): ${(await noteRes.text()).slice(0, 300)}`);
    }
  }
}

run().catch((err) => {
  console.error("Fatal GK Generator error:", err.message || err);
  process.exit(1);
});
