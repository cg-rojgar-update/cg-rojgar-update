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
  Prefer: "return=representation",
};

const CURRICULUM_TOPICS = [
  { module_slug: "cgpsc-prelims-mains-guide", subject: "CGPSC Preparation", chapter_hi: "CGPSC परीक्षा रणनीति", chapter_en: "CGPSC Exam Strategy", topic_hi: "CGPSC प्रारंभिक एवं मुख्य परीक्षा पैटर्न और बुकलिस्ट", topic_en: "CGPSC Prelims & Mains Exam Pattern and Booklist" },
  { module_slug: "cg-vyapam-exam-hub", subject: "CG Vyapam", chapter_hi: "CG Vyapam चयन प्रक्रिया", chapter_en: "CG Vyapam Selection Process", topic_hi: "CG Vyapam पटवारी, हॉस्टल वार्डन व RI परीक्षा रणनीति", topic_en: "CG Vyapam Patwari, Hostel Warden & RI Exam Strategy" },
  { module_slug: "chhattisgarh-geography-33-districts", subject: "Chhattisgarh Geography", chapter_hi: "छत्तीसगढ़ का अपवाह तंत्र", chapter_en: "Drainage System of Chhattisgarh", topic_hi: "महानदी एवं शिवनाथ नदी अपवाह तंत्र व सहायक नदियाँ", topic_en: "Mahanadi and Shivnath River Drainage System & Tributaries" },
  { module_slug: "chhattisgarh-geography-33-districts", subject: "Chhattisgarh Geography", chapter_hi: "छत्तीसगढ़ के खनिज संसाधन", chapter_en: "Mineral Resources of Chhattisgarh", topic_hi: "छत्तीसगढ़ में कोयला, लौह अयस्क, बॉक्साइट और टिन भंडारण", topic_en: "Coal, Iron Ore, Bauxite and Tin Reserves in Chhattisgarh" },
  { module_slug: "chhattisgarh-history-freedom-struggle", subject: "Chhattisgarh History", chapter_hi: "छत्तीसगढ़ का प्राचीन इतिहास", chapter_en: "Ancient History of Chhattisgarh", topic_hi: "दक्षिण कोसल, शरभपुरीय, पांडुवंशी एवं कलचुरी राजवंश", topic_en: "Dakshin Kosala, Sharabhapuriya, Panduvanshi and Kalchuri Dynasties" },
  { module_slug: "chhattisgarh-history-freedom-struggle", subject: "Chhattisgarh History", chapter_hi: "छत्तीसगढ़ में स्वतंत्रता आंदोलन", chapter_en: "Freedom Movement in Chhattisgarh", topic_hi: "शहीद वीर नारायण सिंह, गुण्डाधुर और जंगल सत्याग्रह", topic_en: "Shaheed Veer Narayan Singh, Gundadhur and Jungle Satyagraha" },
  { module_slug: "cg-art-culture-festivals-tribes", subject: "CG Art & Tribes", chapter_hi: "छत्तीसगढ़ की प्रमुख जनजातियाँ", chapter_en: "Major Tribes of Chhattisgarh", topic_hi: "गोंड, बैगा, अबूझमाड़िया, पहाड़ी कोरवा एवं कमार जनजाति", topic_en: "Gond, Baiga, Abujhmadia, Pahadi Korwa and Kamar Tribes" },
  { module_slug: "cg-art-culture-festivals-tribes", subject: "CG Culture & Festivals", chapter_hi: "छत्तीसगढ़ी लोक नृत्य एवं पर्व", chapter_en: "Chhattisgarhi Folk Dances & Festivals", topic_hi: "पंडवानी, सुआ, राउत नाचा, पंथी नृत्य और हरेली-तीजा पर्व", topic_en: "Pandwani, Sua, Raut Nacha, Panthi Dance and Hareli-Teeja Festivals" },
  { module_slug: "cg-economy-budget-yojana", subject: "CG Economy & Schemes", chapter_hi: "छत्तीसगढ़ की प्रमुख योजनाएँ", chapter_en: "Major Welfare Schemes of Chhattisgarh", topic_hi: "छत्तीसगढ़ की कृषि, महिला सशक्तिकरण और ग्रामीण विकास योजनाएँ", topic_en: "Agriculture, Women Empowerment and Rural Development Schemes of CG" },
  { module_slug: "india-polity-constitution", subject: "Indian Polity", chapter_hi: "मौलिक अधिकार एवं नीति निदेशक तत्व", chapter_en: "Fundamental Rights & DPSP", topic_hi: "भारतीय संविधान के अनुच्छेद 12-51 और संवैधानिक उपचार", topic_en: "Articles 12-51 of Indian Constitution and Constitutional Remedies" },
  { module_slug: "indian-history-national-movement", subject: "Indian History", chapter_hi: "भारतीय राष्ट्रीय आंदोलन", chapter_en: "Indian National Movement", topic_hi: "1857 की क्रांति, असहयोग, सविनय अवज्ञा और भारत छोड़ो आंदोलन", topic_en: "Revolt of 1857, Non-Cooperation, Civil Disobedience and Quit India" },
  { module_slug: "indian-world-geography-environment", subject: "Geography & Environment", chapter_hi: "भारत के राष्ट्रीय उद्यान एवं जैव विविधता", chapter_en: "National Parks & Biodiversity of India", topic_hi: "भारत एवं छत्तीसगढ़ के टाइगर रिजर्व, राष्ट्रीय उद्यान और रामसर स्थल", topic_en: "Tiger Reserves, National Parks and Ramsar Sites of India & CG" },
  { module_slug: "general-science-physics-chemistry-bio", subject: "General Science", chapter_hi: "मानव शरीर एवं पोषण", chapter_en: "Human Body & Nutrition", topic_hi: "विटामिन, खनिज, पाचन तंत्र एवं प्रमुख संक्रामक रोग", topic_en: "Vitamins, Minerals, Digestive System and Major Communicable Diseases" },
  { module_slug: "quantitative-aptitude-maths", subject: "Quantitative Aptitude", chapter_hi: "प्रतिशत एवं लाभ-हानि", chapter_en: "Percentage & Profit-Loss", topic_hi: "प्रतिशत, लाभ-हानि, बट्टा और साधारण-चक्रवृद्धि ब्याज के सूत्र व ट्रिक्स", topic_en: "Formulas & Tricks for Percentage, Profit-Loss, Discount and Interest" },
  { module_slug: "reasoning-logical-analytical", subject: "Logical Reasoning", chapter_hi: "कोडिंग-डिकोडिंग एवं श्रृंखला", chapter_en: "Coding-Decoding & Series", topic_hi: "अक्षर व संख्या श्रृंखला, रक्त संबंध और दिशा परीक्षण", topic_en: "Letter & Number Series, Blood Relations and Direction Sense Test" },
  { module_slug: "general-hindi-vyakaran-sahitya", subject: "General Hindi", chapter_hi: "संधि, समास एवं शब्द शुद्धि", chapter_en: "Sandhi, Samas & Word Correction", topic_hi: "स्वर-व्यंजन-विसर्ग संधि, समास के भेद और महत्वपूर्ण मुहावरे", topic_en: "Types of Sandhi, Samas and Important Hindi Idioms" },
  { module_slug: "general-english-grammar-comprehension", subject: "General English", chapter_hi: "Tenses, Voice & Narration", chapter_en: "Tenses, Voice & Narration", topic_hi: "Active-Passive Voice, Direct-Indirect Speech & Prepositions Rules", topic_en: "Rules of Active-Passive Voice, Direct-Indirect Speech & Prepositions" },
  { module_slug: "computer-awareness-ict", subject: "Computer Knowledge", chapter_hi: "कंप्यूटर आर्किटेक्चर एवं इंटरनेट", chapter_en: "Computer Architecture & Internet", topic_hi: "इनपुट-आउटपुट डिवाइस, मेमोरी, ऑपरेटिंग सिस्टम और साइबर सुरक्षा", topic_en: "Input-Output Devices, Memory Hierarchy, OS and Cyber Security" },
  { module_slug: "banking-economy-financial-awareness", subject: "Banking & Economy", chapter_hi: "भारतीय बैंकिंग प्रणाली एवं RBI", chapter_en: "Indian Banking System & RBI", topic_hi: "भारतीय रिज़र्व बैंक के कार्य, मौद्रिक नीति (Repo/Reverse Repo) और UPI", topic_en: "Functions of RBI, Monetary Policy Tools and Digital Banking" }
];

function makeTopicHash(subject, topicEn) {
  const norm = `${String(subject).toLowerCase().trim()}::${String(topicEn).toLowerCase().replace(/\s+/g, " ").trim()}`;
  return crypto.createHash("sha256").update(norm).digest("hex");
}

function makeSlug(titleEn) {
  return (
    String(titleEn || "ai-study-note")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) +
    "-" +
    Date.now().toString(36)
  );
}

function buildReadableTextFrom12Parts(parts, lang = "hi") {
  if (!parts || typeof parts !== "object") return "";
  const labels = lang === "en"
    ? [
        ["1. Introduction", parts.introduction],
        ["2. Learning Objectives", parts.learning_objectives],
        ["3. Detailed Explanation", parts.detailed_explanation],
        ["4. Key Definitions", parts.key_definitions],
        ["5. Examples", parts.examples],
        ["6. Important Facts & Figures", parts.facts_and_figures],
        ["7. Important Exam Questions", parts.exam_questions],
        ["8. MCQs with Answers", parts.mcqs_with_answers],
        ["9. Detailed Answer Explanations", parts.mcq_explanations],
        ["10. Quick Revision Notes", parts.revision_notes],
        ["11. Key Glossary / Terminology", parts.glossary],
        ["12. Practice Questions", parts.practice_questions],
      ]
    : [
        ["1. विषय का परिचय", parts.introduction],
        ["2. Learning Objectives (सीखने के उद्देश्य)", parts.learning_objectives],
        ["3. विस्तृत व्याख्या", parts.detailed_explanation],
        ["4. महत्वपूर्ण परिभाषाएँ", parts.key_definitions],
        ["5. उदाहरण", parts.examples],
        ["6. जरूरी तथ्य और आँकड़े", parts.facts_and_figures],
        ["7. परीक्षा में पूछे जाने वाले महत्वपूर्ण प्रश्न", parts.exam_questions],
        ["8. MCQ और उनके विस्तृत उत्तर", parts.mcqs_with_answers],
        ["9. प्रत्येक उत्तर का Explanation", parts.mcq_explanations],
        ["10. Revision Notes (त्वरित पुनरावृत्ति)", parts.revision_notes],
        ["11. महत्वपूर्ण शब्दावली", parts.glossary],
        ["12. अभ्यास प्रश्न", parts.practice_questions],
      ];

  return labels
    .filter(([, val]) => val && String(val).trim())
    .map(([heading, val]) => `${heading}\n${Array.isArray(val) ? val.join("\n") : String(val).trim()}`)
    .join("\n\n");
}

async function logAutomationRun(status, createdCount, skippedCount, errMsg = null) {
  await fetch(`${SUPABASE_URL}/rest/v1/scanner_logs`, {
    method: "POST",
    headers: sbHeaders,
    body: JSON.stringify([{
      run_source: "ai_study_notes_automation",
      ran_at: new Date().toISOString(),
      status,
      sources_checked: CURRICULUM_TOPICS.length,
      new_pending_count: createdCount,
      updated_jobs_count: 0,
      duplicates_skipped: skippedCount,
      error_message: errMsg ? String(errMsg).slice(0, 1500) : null,
    }]),
  }).catch(() => {});
}

async function generate12PartNoteWithGemini(topicObj) {
  const prompt = `You are a senior CGPSC & CG Vyapam educator. Create comprehensive, exam-grade bilingual study notes (in BOTH Hindi and English) for:
Subject: ${topicObj.subject}
Chapter (Hindi): ${topicObj.chapter_hi} | Chapter (English): ${topicObj.chapter_en}
Topic (Hindi): ${topicObj.topic_hi} | Topic (English): ${topicObj.topic_en}

CRITICAL RULES:
- Do NOT fabricate dates, statistics, or laws. Use verified, accurate facts only.
- Make the notes thorough, clear, well-structured, and ready for serious exam preparation.
- Return ONLY valid JSON with two top-level keys: "hi" and "en".
- Both "hi" and "en" MUST contain all 12 exact keys:
  1. "introduction" (string)
  2. "learning_objectives" (string with bullet points)
  3. "detailed_explanation" (comprehensive multi-paragraph string)
  4. "key_definitions" (string with clear definitions)
  5. "examples" (string with concrete examples)
  6. "facts_and_figures" (string with verified exam facts/data)
  7. "exam_questions" (string with 5 important descriptive/one-liner exam questions & answers)
  8. "mcqs_with_answers" (string with 5 exam-grade MCQs and correct answers)
  9. "mcq_explanations" (string explaining each of the 5 MCQ answers)
  10. "revision_notes" (string with concise bullet-point revision summary)
  11. "glossary" (string with important terms and meanings)
  12. "practice_questions" (string with 5 practice questions for self-test)`;

  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json" },
      }),
    }
  );

  if (!res.ok) {
    const errTxt = await res.text();
    throw new Error(`Gemini API HTTP ${res.status}: ${errTxt.slice(0, 250)}`);
  }

  const json = await res.json();
  const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  const parsed = JSON.parse(raw);
  if (!parsed?.hi?.introduction || !parsed?.en?.introduction) {
    throw new Error("Incomplete 12-part structure returned by Gemini");
  }
  return parsed;
}

async function proposeNewTopic(existing, seenHashes, seenTitles) {
  const base = CURRICULUM_TOPICS[Math.floor(Math.random() * CURRICULUM_TOPICS.length)];
  const done = existing.map(m => m.title_en).filter(Boolean).slice(-200);
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contents: [{ parts: [{ text: `Suggest ONE new exam study topic for subject "${base.subject}" (CGPSC / CG Vyapam) not covered by these titles: ${JSON.stringify(done)}. Return ONLY JSON with string keys chapter_hi, chapter_en, topic_hi, topic_en.` }] }], generationConfig: { responseMimeType: "application/json" } })
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const t = JSON.parse((await res.json()).candidates[0].content.parts[0].text);
  if (!t.chapter_hi || !t.chapter_en || !t.topic_hi || !t.topic_en) throw new Error("Incomplete topic");
  const topic_hash = makeTopicHash(base.subject, t.topic_en);
  if (seenHashes.has(topic_hash) || seenTitles.has(String(t.topic_en).toLowerCase().trim())) throw new Error("Duplicate topic");
  return { ...base, ...t, topic_hash };
}

async function main() {
  if (!GEMINI_API_KEY) {
    console.log("GEMINI_API_KEY not configured in GitHub Secrets. Skipping AI Notes generation safely.");
    await logAutomationRun("skipped", 0, 0, "GEMINI_API_KEY secret missing");
    return;
  }

  const [matRes, modRes] = await Promise.all([
    fetch(`${SUPABASE_URL}/rest/v1/study_materials?select=id,slug,title_en,title_hi,topic_hash`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    }),
    fetch(`${SUPABASE_URL}/rest/v1/education_modules?select=id,slug`, {
      headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
    }),
  ]);

  const existingMats = matRes.ok ? await matRes.json() : [];
  const modules = modRes.ok ? await modRes.json() : [];
  const moduleMap = new Map(modules.map((m) => [m.slug, m.id]));

  const seenHashes = new Set();
  const seenTitles = new Set();
  for (const m of existingMats) {
    if (m.topic_hash) seenHashes.add(m.topic_hash);
    if (m.title_en) seenTitles.add(String(m.title_en).toLowerCase().trim());
  }

  let skipped = 0;
  let candidateTopic = null;

  for (const item of CURRICULUM_TOPICS) {
    const hash = makeTopicHash(item.subject, item.topic_en);
    if (seenHashes.has(hash) || seenTitles.has(item.topic_en.toLowerCase().trim())) {
      skipped++;
      continue;
    }
    candidateTopic = { ...item, topic_hash: hash };
    break;
  }

  if (!candidateTopic) {
    try { candidateTopic = await proposeNewTopic(existingMats, seenHashes, seenTitles); }
    catch (e) { console.error("New topic failed:", e.message); }
  }

  if (!candidateTopic) {
    console.log("No new topic generated.");
    await logAutomationRun("failed", 0, skipped, "No new topic");
    process.exitCode = 1;
    return;
  }

  try {
    console.log(`Generating 12-part bilingual AI notes for: ${candidateTopic.topic_en}`);
    const noteData = await generate12PartNoteWithGemini(candidateTopic);
    const contentHi = buildReadableTextFrom12Parts(noteData.hi, "hi");
    const contentEn = buildReadableTextFrom12Parts(noteData.en, "en");

    const record = {
      module_id: moduleMap.get(candidateTopic.module_slug) || null,
      slug: makeSlug(candidateTopic.topic_en),
      title_hi: candidateTopic.topic_hi,
      title_en: candidateTopic.topic_en,
      subject: candidateTopic.subject,
      material_type: "notes",
      chapter_name_hi: candidateTopic.chapter_hi,
      chapter_name_en: candidateTopic.chapter_en,
      topic_name_hi: candidateTopic.topic_hi,
      topic_name_en: candidateTopic.topic_en,
      content_hi: contentHi,
      content_en: contentEn,
      structured_notes_hi: noteData.hi,
      structured_notes_en: noteData.en,
      topic_hash: candidateTopic.topic_hash,
      is_ai_generated: true,
      review_status: "pending",
      is_published: false,
    };

    let insRes = await fetch(`${SUPABASE_URL}/rest/v1/study_materials`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify([record]),
    });

    if (!insRes.ok) {
      const fallbackRecord = {
        module_id: record.module_id,
        slug: record.slug,
        title_hi: `[PENDING AI] ${record.title_hi}`,
        title_en: `[PENDING AI] ${record.title_en}`,
        subject: record.subject,
        material_type: "notes",
        content_hi: record.content_hi,
        content_en: record.content_en,
        is_published: false,
      };
      insRes = await fetch(`${SUPABASE_URL}/rest/v1/study_materials`, {
        method: "POST",
        headers: sbHeaders,
        body: JSON.stringify([fallbackRecord]),
      });
    }

    if (!insRes.ok) {
      const errBody = await insRes.text();
      throw new Error(`Supabase insert failed: ${errBody}`);
    }

    console.log(`Saved pending AI study note for Admin Approval: ${candidateTopic.topic_en}`);
    await logAutomationRun("success", 1, skipped, null);
  } catch (err) {
    console.error("AI Notes Automation failed (existing notes remain safe):", err.message);
    await logAutomationRun("failed", 0, skipped, err.message);
    process.exit(1);
  }
}

main();
      
