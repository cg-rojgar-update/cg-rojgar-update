const SUPABASE_URL = process.env.SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const MAX_ARTICLES_PER_RUN = Number(process.env.MAX_ARTICLES_PER_RUN || 5);

if (!SUPABASE_URL || !SERVICE_KEY || !GEMINI_API_KEY) {
  console.error("Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, or GEMINI_API_KEY.");
  process.exit(1);
}

const auth = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  "Content-Type": "application/json",
};

// Post ke prakar ke anusaar alag-alag focus aur structure
const POST_TYPE_CONFIG = {
  job: {
    label: "सरकारी / संविदा / केंद्रीय भर्ती (Recruitment)",
    instructions: `यह एक नई भर्ती (Job Vacancy) की पोस्ट है। लेख में इन बिंदुओं को विस्तार से कवर करें:
1. भर्ती का परिचय और उम्मीदवारों के लिए अवसर का महत्व।
2. विभाग, पद का नाम, रिक्तियां और कार्यक्षेत्र की सामान्य जानकारी।
3. शैक्षणिक योग्यता, आयु सीमा और वेतनमान से जुड़ी जरूरी बातें।
4. चयन प्रक्रिया (लिखित परीक्षा, कौशल परीक्षा, साक्षात्कार या मेरिट) की समझ।
5. ऑनलाइन/ऑफलाइन आवेदन करने से पहले की तैयारी और आवश्यक दस्तावेजों की सूची।
6. फॉर्म भरते समय होने वाली आम गलतियां और उनसे बचने के उपाय।
7. परीक्षा/चयन की तैयारी के लिए व्यावहारिक सुझाव।`,
  },
  result: {
    label: "परीक्षा परिणाम / मेरिट सूची (Exam Result)",
    instructions: `यह एक परीक्षा परिणाम (Result / Merit List) की पोस्ट है। इसमें 'आवेदन कैसे करें' बिल्कुल न लिखें। इन बिंदुओं को विस्तार से लिखें:
1. परिणाम जारी होने की खबर और अभ्यर्थियों के लिए इसका महत्व।
2. आधिकारिक वेबसाइट से रिजल्ट या मेरिट लिस्ट पीडीएफ डाउनलोड करने के आसान स्टेप्स।
3. रिजल्ट पीडीएफ में अपना रोल नंबर, नाम, श्रेणी (Category) और कट-ऑफ अंक कैसे जांचें।
4. जिनका चयन हुआ है उनके लिए अगला चरण: दस्तावेज सत्यापन (Document Verification) और जरूरी प्रमाण पत्रों की तैयारी।
5. जिनका चयन इस सूची में नहीं हो पाया, उनके लिए आगे की रणनीति और सकारात्मक मार्गदर्शन।`,
  },
  admit_card: {
    label: "प्रवेश पत्र / हॉल टिकट (Admit Card)",
    instructions: `यह एक एडमिट कार्ड (Admit Card / Hall Ticket) की पोस्ट है। इसमें 'आवेदन कैसे करें' बिल्कुल न लिखें। इन बिंदुओं को विस्तार से लिखें:
1. परीक्षा की तिथि नजदीक आने और प्रवेश पत्र जारी होने की महत्वपूर्ण सूचना।
2. आधिकारिक पोर्टल से रजिस्ट्रेशन नंबर और जन्मतिथि के जरिए एडमिट कार्ड डाउनलोड करने की स्टेप-बाय-स्टेप विधि।
3. एडमिट कार्ड डाउनलोड करने के बाद उसमें नाम, फोटो, हस्ताक्षर, परीक्षा केंद्र का पता और रिपोर्टिंग टाइम जांचने के निर्देश।
4. यदि एडमिट कार्ड में कोई त्रुटि हो तो परीक्षा बोर्ड से संपर्क करने के सामान्य नियम।
5. परीक्षा केंद्र पर ले जाने वाले अनिवार्य दस्तावेज (मूल पहचान पत्र, फोटो आदि) और परीक्षा हॉल के नियम।`,
  },
  answer_key: {
    label: "मॉडल उत्तर कुंजी / दावा-आपत्ति (Answer Key)",
    instructions: `यह एक उत्तर कुंजी (Model Answer Key) की पोस्ट है। इन बिंदुओं को विस्तार से लिखें:
1. उत्तर कुंजी जारी होने का महत्व और संभावित अंक गणना (Score Calculation) की प्रक्रिया।
2. आधिकारिक वेबसाइट से प्रश्न पत्र सेट (Set A, B, C, D) के अनुसार उत्तर कुंजी डाउनलोड करने का तरीका।
3. सही और गलत उत्तरों के आधार पर अपने संभावित प्राप्तांक निकालने की विधि।
4. यदि किसी प्रश्न के उत्तर पर संदेह हो, तो प्रमाणित पुस्तकों के संदर्भ के साथ दावा-आपत्ति (Objection) दर्ज करने की प्रक्रिया।
5. अंतिम उत्तर कुंजी और परिणाम आने तक आगे की तैयारी के सुझाव।`,
  },
  syllabus: {
    label: "परीक्षा पाठ्यक्रम एवं पैटर्न (Syllabus & Exam Pattern)",
    instructions: `यह एक परीक्षा पाठ्यक्रम (Syllabus) की पोस्ट है। इन बिंदुओं को विस्तार से लिखें:
1. किसी भी प्रतियोगी परीक्षा को पास करने में सिलेबस की भूमिका।
2. परीक्षा पैटर्न, प्रश्नों की प्रकृति और समय प्रबंधन की समझ।
3. प्रमुख विषयों (जैसे छत्तीसगढ़ सामान्य ज्ञान, भारत का सामान्य ज्ञान, गणित, रीजनिंग, हिंदी/अंग्रेजी) को पढ़ने की रणनीति।
4. पिछले वर्षों के प्रश्न पत्रों (PYQ) और मॉक टेस्ट का महत्व।
5. रिवीजन और शॉर्ट नोट्स बनाने के प्रभावी तरीके।`,
  },
  exam: {
    label: "परीक्षा तिथि एवं समय सारणी (Exam Date / Schedule)",
    instructions: `यह एक परीक्षा तिथि (Exam Date / Time Table) की पोस्ट है। इन बिंदुओं को विस्तार से लिखें:
1. परीक्षा कार्यक्रम घोषित होने की सूचना और अंतिम दिनों की तैयारी का महत्व।
2. परीक्षा की शिफ्ट, समय और केंद्र से जुड़ी सामान्य सावधानियां।
3. अंतिम सप्ताह में रिवीजन कैसे करें और नए टॉपिक्स से क्यों बचें।
4. परीक्षा के दिन तनाव मुक्त रहने और समय प्रबंधन के उपयोगी टिप्स।`,
  },
};

// Har post mein alag-alag writing format taaki user bore na ho
const WRITING_FORMATS = [
  {
    name: "रोचक कहानी व संवाद शैली (Storytelling & Friendly Mentor Style)",
    guide: "लेख की शुरुआत किसी अभ्यर्थी के सपने या रोज़मर्रा के अनुभव से जोड़ते हुए आत्मीय और प्रेरक लहजे में करें। छोटे-छोटे पैराग्राफ और आकर्षक उप-शीर्षक (Subheadings) रखें।",
  },
  {
    name: "सवाल-जवाब शैली (Detailed Q&A / FAQ Format)",
    guide: "पूरे लेख को ऐसे लिखें जैसे छात्र सवाल पूछ रहे हैं (जैसे: 'यह अपडेट किसके लिए खास है?', 'आगे की प्रक्रिया क्या होगी?', 'किन बातों का ध्यान रखना सबसे ज़रूरी है?') और आप विस्तार से सरल जवाब दे रहे हैं।",
  },
  {
    name: "चरणबद्ध मार्गदर्शिका (Step-by-Step Action Guide)",
    guide: "लेख को 'चरण 1, चरण 2, चरण 3...' के रूप में व्यवस्थित करें ताकि पाठक को हर काम एक स्पष्ट रोडमैप की तरह समझ आए।",
  },
  {
    name: "चेकलिस्ट और बुलेट पॉइंट शैली (Smart Checklist & Bullet Format)",
    guide: "मुख्य बिंदुओं को स्पष्ट बुलेट पॉइंट्स (•) और चेकलिस्ट के रूप में सजाएं ताकि मोबाइल पर पढ़ने वाले छात्रों को हर जानकारी तुरंत और साफ दिखे।",
  },
  {
    name: "समाचार बुलेटिन व विश्लेषण शैली (News Bulletin & Analytical Style)",
    guide: "पहले मुख्य खबर का सार दें, फिर उसके हर पहलू का गहराई से विश्लेषण करें और अंत में अभ्यर्थियों के लिए विशेष सलाह दें।",
  },
  {
    name: "क्या करें और क्या न करें शैली (Do's & Don'ts Guide)",
    guide: "जानकारी देने के साथ-साथ इस बात पर खास जोर दें कि उम्मीदवारों को कौन-से कदम ज़रूर उठाने चाहिए और किन गलतियों से बचना चाहिए।",
  },
  {
    name: "करियर कोच गाइड शैली (Career Coach & Strategy Format)",
    guide: "एक अनुभवी परीक्षा मार्गदर्शक की तरह लिखें जो न केवल सूचना देता है बल्कि तैयारी, आत्मविश्वास और स्मार्ट वर्क की रणनीति भी समझाता है।",
  },
];

function detectPostType(job) {
  const pt = String(job.post_type || "").toLowerCase();
  if (pt && pt !== "job" && POST_TYPE_CONFIG[pt]) return pt;
  const text = `${job.title || ""} ${job.summary || ""}`.toLowerCase();
  if (/answer\s*key|model\s*answer|उत्तर\s*कुंजी|दावा\s*आपत्ति/.test(text)) return "answer_key";
  if (/admit\s*card|hall\s*ticket|call\s*letter|प्रवेश\s*पत्र/.test(text)) return "admit_card";
  if (/result|merit\s*list|selection\s*list|score\s*card|परिणाम|चयन\s*सूची|रिज़ल्ट|रिजल्ट/.test(text)) return "result";
  if (/syllabus|exam\s*pattern|पाठ्यक्रम|सिलेबस/.test(text)) return "syllabus";
  if (/exam\s*(date|schedule|time)|time\s*table|परीक्षा\s*(तिथि|कार्यक्रम)/.test(text)) return "exam";
  return "job";
}

function buildFactSheet(job) {
  const map = {
    "शीर्षक": job.title,
    "विभाग / संस्था": job.department,
    "जिला / क्षेत्र": job.district,
    "पदों की संख्या": job.posts,
    "शैक्षणिक योग्यता": job.qualification,
    "वेतनमान": job.salary,
    "आयु सीमा": job.age_limit,
    "आवेदन प्रारंभ तिथि": job.application_start,
    "अंतिम तिथि": job.last_date,
    "परीक्षा तिथि": job.exam_date,
    "आवेदन शुल्क": job.application_fee,
    "चयन प्रक्रिया": job.selection_process,
    "आवश्यक दस्तावेज": job.required_documents,
    "स्रोत": job.source_name,
    "संक्षिप्त विवरण": job.summary,
  };

  return Object.entries(map)
    .map(([k, v]) => [k, String(v ?? "").trim()])
    .filter(([, v]) => v && !/^(not verified|not available|n\/a|null|undefined|नोटिफिकेशन देखें|नियमानुसार)$/i.test(v))
    .map(([k, v]) => `- ${k}: ${v}`)
    .join("\n");
}

const countWords = (text) => String(text || "").trim().split(/\s+/).filter(Boolean).length;

async function generateLongHindiArticle(job, postType, formatObj) {
  const typeCfg = POST_TYPE_CONFIG[postType] || POST_TYPE_CONFIG.job;
  const facts = buildFactSheet(job);
  let retryNote = "";

  for (let attempt = 1; attempt <= 3; attempt++) {
    const prompt = `आप 'CG Rojgar Update' पोर्टल के वरिष्ठ शिक्षा एवं रोजगार संपादक हैं।
नीचे दी गई आधिकारिक सूचना के आधार पर वेबसाइट के पाठकों के लिए सरल, रोचक और पढ़ने में आनंददायक शुद्ध हिंदी में **700 से 800 शब्दों** का विस्तृत लेख (Article) लिखें।

पोस्ट की श्रेणी: ${typeCfg.label}
विशेष निर्देश:
${typeCfg.instructions}

इस पोस्ट का लेखन फॉर्मेट: ${formatObj.name}
फॉर्मेट निर्देश: ${formatObj.guide}

सख्त नियम (इनका पालन अनिवार्य है):
1. शब्द सीमा: लेख **700 से 820 शब्दों** के बीच होना चाहिए ताकि पाठक वेबसाइट पर रुककर पूरी जानकारी ध्यान से पढ़ सकें।
2. तथ्य की शुद्धता: केवल नीचे दिए गए तथ्यों का उपयोग करें। अपनी तरफ से कोई भी फर्जी तारीख, पद संख्या, शुल्क या उम्र न जोड़ें। जो जानकारी उपलब्ध नहीं है, उसके लिए लिखें कि "आधिकारिक नोटिफिकेशन पीडीएफ में इसकी पुष्टि अवश्य करें"।
3. भाषा शैली: सरल, सम्मानजनक और उत्साहवर्धक हिंदी का प्रयोग करें। लंबे उबाऊ पैराग्राफ की जगह छोटे पैराग्राफ, स्पष्ट हेडिंग्स (बिना # या ** के, सामान्य टेक्स्ट या इमोजी के साथ) और बुलेट पॉइंट्स का उपयोग करें।
4. कोई बाहरी लिंक या HTML टैग न लिखें। सीधे लेख शुरू करें।
${retryNote}

उपलब्ध आधिकारिक तथ्य:
${facts}`;

    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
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
            maxOutputTokens: 2048,
          },
        }),
      }
    );

    if (!response.ok) {
      throw new Error(`Gemini API HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }

    const data = await response.json();
    const rawText =
      data?.candidates?.[0]?.content?.parts?.map((p) => p.text || "").join("") || "";
    const cleaned = rawText
      .replace(/\*\*/g, "")
      .replace(/^#+\s*/gm, "")
      .trim();

    const words = countWords(cleaned);
    console.log(`Attempt ${attempt} for "${job.title.slice(0, 40)}...": ${words} words`);

    if (words >= 650 && words <= 900) {
      return cleaned;
    }

    retryNote = `\nपिछला प्रयास ${words} शब्दों का था, जो छोटा/बड़ा है। कृपया इस बार ठीक 720 से 780 शब्दों के बीच विस्तार से लिखें।`;
  }

  return null;
}

async function run() {
  console.log("Fetching published jobs that need 700-800 word detailed articles...");
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/jobs?select=*&status=eq.published&order=created_at.desc&limit=30`,
    { headers: auth }
  );

  if (!res.ok) {
    throw new Error(`Supabase fetch failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  }

  const skipSlugs = ["site-master-config", "config-channel-links", "quiz-auto-bank"];
  const allJobs = await res.json();

  // Jin jobs mein abhi tak [AI_ARTICLE] nahi bana hai aur details chhoti hain, unhe chunein
  const pendingArticles = allJobs
    .filter((j) => {
      if (!j || skipSlugs.includes(j.slug)) return false;
      const details = String(j.details || "");
      if (details.includes("[AI_ARTICLE]")) return false;
      return countWords(details) < 500;
    })
    .slice(0, MAX_ARTICLES_PER_RUN);

  console.log(`Found ${pendingArticles.length} posts to enrich with 700-800 word articles.`);

  let updated = 0;
  let failed = 0;
  const startOffset = Math.floor(Math.random() * WRITING_FORMATS.length);

  for (const [idx, job] of pendingArticles.entries()) {
    try {
      const postType = detectPostType(job);
      const formatObj = WRITING_FORMATS[(startOffset + idx) % WRITING_FORMATS.length];

      console.log(`Generating [${postType}] article using format: "${formatObj.name}"...`);
      const article = await generateLongHindiArticle(job, postType, formatObj);

      if (!article) {
        console.warn(`Skipped "${job.title}": could not reach target word count.`);
        failed++;
        continue;
      }

      // Agar pehle se [TG_SENT] laga hai toh use surakshit rakhein
      const hadTgSent = String(job.details || "").includes("[TG_SENT]");
      const finalDetails = `[AI_ARTICLE]\n${article}${hadTgSent ? "\n[TG_SENT]" : ""}`;

      // Summary ko bhi thoda behtar (2-3 line) bana dein
      const shortSummary =
        article
          .split(/\n+/)
          .find((line) => line.trim().length > 60)
          ?.slice(0, 220) || job.summary;

      const patchRes = await fetch(
        `${SUPABASE_URL}/rest/v1/jobs?id=eq.${encodeURIComponent(job.id)}`,
        {
          method: "PATCH",
          headers: auth,
          body: JSON.stringify({
            details: finalDetails,
            summary: shortSummary,
            post_type: postType,
            writing_style: formatObj.name,
            is_ai_generated: true,
          }),
        }
      );

      if (!patchRes.ok) {
        throw new Error(`Supabase PATCH failed: ${(await patchRes.text()).slice(0, 200)}`);
      }

      updated++;
      console.log(`✅ Updated (${countWords(article)} words): ${job.title}`);
    } catch (err) {
      failed++;
      console.error(`❌ Error on "${job.title}":`, err.message);
    }
  }

  console.log(`Article generation complete. Updated=${updated}, Failed=${failed}`);
  if (failed > 0 && updated === 0) process.exitCode = 1;
}

run().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
