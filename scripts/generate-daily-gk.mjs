const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

// Direct live karne ke liye "true" rakhein
const AUTO_PUBLISH_GK = process.env.AUTO_PUBLISH_GK !== "false";

if (!SUPABASE_URL || !SERVICE_KEY || !GEMINI_API_KEY) {
  console.error("Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or GEMINI_API_KEY.");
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

async function askGeminiJson(prompt) {
  const modelsToTry = [GEMINI_MODEL, "gemini-3.5-flash-lite", "gemini-3.8-flash"];
  let lastErr = "";

  for (const modelName of [...new Set(modelsToTry)]) {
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
            temperature: 0.75,
            maxOutputTokens: 4096,
            responseMimeType: "application/json",
          },
        }),
      }
    );

    if (!res.ok) {
      lastErr = `${modelName} HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`;
      console.warn(lastErr);
      continue;
    }

    const data = await res.json();
    const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "[]";
    const cleaned = raw.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
    return JSON.parse(cleaned);
  }

  throw new Error(`All Gemini models failed. Last error: ${lastErr}`);
}
  );

  if (!res.ok) {
    throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }

  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "[]";
  const cleaned = raw.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
    throw new Error(`All Gemini models failed. Last error: ${lastErr}`);
}

async function getExistingQuestionsSet() {
  const set = new Set();
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/daily_gk_questions?select=question_hi&order=created_at.desc&limit=1000`,
    { headers }
  );
  if (res.ok) {
    const rows = await res.json();
    for (const r of rows || []) {
      if (r.question_hi) set.add(String(r.question_hi).trim().toLowerCase());
    }
  }
  return set;
}

async function generateCategoryMcqs(category, label, count, existingSet, todayIst) {
  const prompt = `आप CGPSC और CG Vyapam परीक्षा विशेषज्ञ हैं।
"${label}" विषय पर ${count} उच्च-स्तरीय, प्रामाणिक और परीक्षा-उपयोगी बहुविकल्पीय प्रश्न (MCQs) हिंदी और English दोनों भाषाओं में बनाएं।

केवल एक JSON Array लौटाएं जिसमें प्रत्येक ऑब्जेक्ट का सटीक स्ट्रक्चर यह हो:
{
  "subject": "उप-विषय का नाम (जैसे CG Geography, Indian Polity, National CA)",
  "question_hi": "हिंदी में प्रश्न",
  "question_en": "Question in English",
  "option_a_hi": "विकल्प A हिंदी",
  "option_b_hi": "विकल्प B हिंदी",
  "option_c_hi": "विकल्प C हिंदी",
  "option_d_hi": "विकल्प D हिंदी",
  "option_a_en": "Option A English",
  "option_b_en": "Option B English",
  "option_c_en": "Option C English",
  "option_d_en": "Option D English",
  "correct_option": 0,
  "explanation_hi": "सही उत्तर की संक्षिप्त व्याख्या हिंदी में",
  "explanation_en": "Brief explanation in English"
}

नियम:
- correct_option केवल 0, 1, 2, या 3 (0=A, 1=B, 2=C, 3=D) होना चाहिए।
- सभी तथ्य 100% सही और सत्यापित होने चाहिए। कोई भी अधूरा या अस्पष्ट प्रश्न न बनाएं।`;

  const items = await askGeminiJson(prompt);
  if (!Array.isArray(items)) return [];

  const validRows = [];
  for (const q of items) {
    const qHi = String(q.question_hi || "").trim();
    const qEn = String(q.question_en || qHi).trim();
    const ans = Number(q.correct_option);
    if (!qHi || ![0, 1, 2, 3].includes(ans)) continue;
    if (!q.option_a_hi || !q.option_b_hi || !q.option_c_hi || !q.option_d_hi) continue;
    if (existingSet.has(qHi.toLowerCase())) continue;

    existingSet.add(qHi.toLowerCase());
    validRows.push({
      category,
      subject: String(q.subject || label).slice(0, 80),
      question_hi: qHi,
      question_en: qEn,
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

  const prompt = `CGPSC और CG Vyapam के छात्रों के लिए "${topic}" विषय पर संक्षिप्त, सटीक और परीक्षा-उपयोगी स्टडी नोट्स हिंदी और English दोनों में लिखें।
केवल JSON ऑब्जेक्ट लौटाएं:
{
  "subject": "विषय का नाम",
  "title_hi": "हिंदी शीर्षक",
  "title_en": "English Title",
  "content_hi": "हिंदी में 250-350 शब्दों के मुख्य बिंदु (बुलेट पॉइंट्स में)",
  "content_en": "English summary points (200-300 words)"
}`;

  try {
    const note = await askGeminiJson(prompt);
    if (!note?.title_hi || !note?.content_hi) return null;

    // Pehla active module ID lein taaki foreign key valid rahe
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
    "Chhattisgarh General Knowledge (छत्तीसगढ़ सामान्य ज्ञान - भूगोल, इतिहास, संस्कृति, जिले)",
    15,
    existingSet,
    todayIst
  );
  console.log(`Generated CG GK questions: ${cgQuestions.length}`);

  const indiaQuestions = await generateCategoryMcqs(
    "india_gk",
    "India General Knowledge (भारतीय संविधान, इतिहास, भूगोल, सामान्य विज्ञान, कंप्यूटर)",
    15,
    existingSet,
    todayIst
  );
  console.log(`Generated India GK questions: ${indiaQuestions.length}`);

  const caQuestions = await generateCategoryMcqs(
    "current_affairs",
    "Chhattisgarh & National Current Affairs 2026 (समसामयिकी, योजनाएं, पुरस्कार, नियुक्तियां)",
    15,
    existingSet,
    todayIst
  );
  console.log(`Generated Current Affairs questions: ${caQuestions.length}`);

  const allRows = [...cgQuestions, ...indiaQuestions, ...caQuestions];
  if (allRows.length > 0) {
    const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/daily_gk_questions`, {
      method: "POST",
      headers,
      body: JSON.stringify(allRows),
    });
    if (!insertRes.ok) {
      throw new Error(`Failed to insert GK questions: ${(await insertRes.text()).slice(0, 240)}`);
    }
    console.log(`✅ Successfully inserted ${allRows.length} bilingual GK questions!`);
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
    }
  }
}

run().catch((err) => {
  console.error("Fatal GK Generator error:", err);
  process.exit(1);
});
