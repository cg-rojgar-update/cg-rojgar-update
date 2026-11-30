const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;

async function runQuizGenerator() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    console.log("Missing Supabase env vars, skipping.");
    return;
  }
  if (!GEMINI_API_KEY) {
    console.log("GEMINI_API_KEY not set in GitHub Secrets. Add GEMINI_API_KEY to generate new AI MCQs daily.");
    return;
  }

  const prompt = `Generate 8 multiple-choice exam questions in Hindi for Chhattisgarh government exam aspirants (CGPSC, CG Vyapam, Hostel Warden, Police).
Cover subjects: "CG GK", "CG Yojana & Culture", "General Hindi", "Computer & GK".
Return ONLY a valid JSON array of objects with keys:
- subject (string: one of "CG GK", "CG Yojana & Culture", "General Hindi", "Computer & GK")
- q (string: question in Hindi)
- options (array of 4 distinct strings in Hindi)
- ans (integer 0 to 3, index of correct option)
- exp (string: clear 1-2 line explanation in Hindi)
Ensure factual accuracy and avoid vague questions.`;

  const aiRes = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { responseMimeType: "application/json", temperature: 0.3 }
      })
    }
  );

  if (!aiRes.ok) {
    console.error("Gemini API error:", await aiRes.text());
    return;
  }

  const aiJson = await aiRes.json();
  const rawText = aiJson?.candidates?.[0]?.content?.parts?.[0]?.text || "[]";

  let generated = [];
  try {
    generated = JSON.parse(rawText);
  } catch (e) {
    console.error("Failed to parse JSON:", e.message);
    return;
  }

  if (!Array.isArray(generated) || !generated.length) return;

  // Fetch existing auto-bank row from jobs table (slug = 'quiz-auto-bank')
  const getRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?slug=eq.quiz-auto-bank&select=id,details`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` }
  });
  if (!getRes.ok) {
    throw new Error(`Could not read quiz bank (${getRes.status}): ${await getRes.text()}`);
  }
  const rows = await getRes.json();

  let existingBank = [];
  if (rows[0]?.details) {
    try {
      existingBank = typeof rows[0].details === "string" ? JSON.parse(rows[0].details) : rows[0].details;
    } catch (error) {
      throw new Error("Existing quiz bank JSON is invalid; refusing to overwrite it.");
    }
    if (!Array.isArray(existingBank)) {
      throw new Error("Existing quiz bank is not an array; refusing to overwrite it.");
    }
  }

  const seenQ = new Set(existingBank.map(x => String(x.q || "").trim().toLowerCase()));
  let added = 0;

  for (const item of generated) {
    const qStr = String(item?.q || "").trim();
    const opts = Array.isArray(item?.options) ? item.options.map(o => String(o).trim()).filter(Boolean) : [];
    const ansIdx = Number(item?.ans);
    const subjectAllowed = ["CG GK", "CG Yojana & Culture", "General Hindi", "Computer & GK"];
    if (!qStr || opts.length !== 4 || new Set(opts).size !== 4 ||
        !Number.isInteger(ansIdx) || ansIdx < 0 || ansIdx > 3) continue;
    const key = qStr.toLowerCase();
    if (seenQ.has(key)) continue;
    seenQ.add(key);
    existingBank.push({
      subject: subjectAllowed.includes(item.subject) ? item.subject : "CG GK",
      q: qStr,
      options: opts,
      ans: ansIdx,
      exp: String(item.exp || "सही विकल्प नोट करें।").trim()
    });
    added++;
  }

  if (!added) {
    console.log("No new unique questions added today.");
    return;
  }

  // Keep latest 500 questions so payload stays fast
  if (existingBank.length > 500) {
    existingBank = existingBank.slice(existingBank.length - 500);
  }

  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit"
  }).format(new Date());
  const record = {
    title: "QUIZ_AUTO_BANK",
    slug: "quiz-auto-bank",
    board: "cg_govt",
    district: "All Chhattisgarh",
    department: "Quiz System",
    posts: String(existingBank.length),
    qualification: "All",
    salary: "N/A",
    age_limit: "N/A",
    last_date: "2099-12-31",
    summary: "Auto-generated MCQ Question Bank",
    details: JSON.stringify(existingBank),
    official_url: "https://psc.cg.gov.in/",
    source_name: "System",
    status: "published",
    published_at: new Date().toISOString(),
    application_start: today
  };

  if (rows[0]?.id) {
    const updateRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(rows[0].id)}`, {
      method: "PATCH",
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ details: record.details, posts: record.posts, updated_at: new Date().toISOString() })
    });
    if (!updateRes.ok) throw new Error(`Quiz bank update failed (${updateRes.status}): ${await updateRes.text()}`);
  } else {
    const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/jobs`, {
      method: "POST",
      headers: {
        apikey: SERVICE_KEY,
        Authorization: `Bearer ${SERVICE_KEY}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify([record])
    });
    if (!insertRes.ok) throw new Error(`Quiz bank insert failed (${insertRes.status}): ${await insertRes.text()}`);
  }

  console.log(`Added ${added} new MCQ questions. Total bank size: ${existingBank.length}`);
}

runQuizGenerator();
