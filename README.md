# CG Rojgar Update — Corrected Project Package

यह पैकेज मौजूदा GitHub Pages वेबसाइट के लिए सुधारित फाइलें रखता है। इसे repository की root में upload/replace करें।

## Folder structure

- `index.html` — वेबसाइट, Supabase public client, Admin UI और public job pages
- `scripts/fetch-jobs.mjs` — RSS आधारित Job Scanner
- `scripts/generate-quiz.mjs` — Daily MCQ generator
- `.github/workflows/auto-fetch.yml` — हर 6 घंटे में Job Scanner
- `.github/workflows/auto-quiz.yml` — रोजाना Quiz Generator
- `robots.txt`, `sitemap.xml` — crawler files

## GitHub Secrets

Repository → Settings → Secrets and variables → Actions में ये secrets होने चाहिए:

1. `SUPABASE_URL` — Supabase Project URL
2. `SUPABASE_SERVICE_ROLE_KEY` — केवल GitHub Actions secret में रखें; इसे कभी `index.html`, README या public repository में न डालें
3. `GEMINI_API_KEY` — केवल Quiz Generator के लिए

वेबसाइट के `index.html` में केवल Supabase publishable key है। Publishable key public client में इस्तेमाल की जा सकती है; database सुरक्षा RLS policies से होनी चाहिए।

## महत्वपूर्ण सुरक्षा / डेटा व्यवहार

- Scanner नई मिली jobs को `pending_review` status के साथ insert करता है। Admin approval के बिना वे public नहीं होंगी।
- Scanner पहले से मौजूद jobs को PATCH/UPDATE नहीं करता और expiry के कारण jobs delete नहीं करता।
- Scanner अब RSS `pubDate` जैसे RFC date formats भी पढ़ सकता है। यदि वास्तविक अंतिम तिथि feed में उपलब्ध नहीं है, तो `last_date` को `null` रखता है; कोई मनगढ़ंत आवेदन अंतिम तिथि नहीं बनाता।
- Admin में expired jobs को delete करने वाला action सुरक्षित सूचना action में बदला गया है।
- Archive से Restore करने पर job `pending_review` में लौटती है, अपने-आप प्रकाशित नहीं होती।
- Quiz Generator मौजूदा quiz-bank JSON गलत/अमान्य होने पर उसे overwrite नहीं करेगा।

## Database compatibility — deployment से पहले जाँचें

इस पैकेज में कोई SQL migration execute नहीं होती। मौजूदा database audit में `source_scan_runs` table दिखी थी; इसलिए scanner और Admin panel उसी table को इस्तेमाल करने के लिए सेट हैं। Scanner logging के लिए यह table कम-से-कम इन fields को स्वीकार करे: `status`, `total_found`, `total_inserted`, `details`, `error_message` (या इनके अनुरूप schema)। यदि वास्तविक columns अलग हैं, तो logging warning दे सकती है; scanner का job-fetch/insert अलग से चलता है।

**महत्वपूर्ण:** आपके वास्तविक Supabase schema की पूरी column list इस upload में शामिल नहीं थी। इसलिए कोई table, column, RLS policy या database data बदलने वाली SQL इस ZIP में नहीं जोड़ी गई है। Deploy करने से पहले Supabase में `jobs.status` constraint में `pending_review` allowed होना सुनिश्चित करें। यह user के audit में बताए गए default status के अनुरूप है।

## Deploy करने का तरीका

1. पहले GitHub repository का ZIP/backup डाउनलोड करें।
2. इस ZIP को extract करें।
3. Extracted package की files/folders repository root में upload करें; `.github/workflows/` और `scripts/` folder structure वैसा ही रखें।
4. GitHub Actions में दोनों workflows manually चलाएँ।
5. पहले `Auto Fetch CG & Central Govt Jobs` run के logs देखें। नई jobs `pending_review` में आनी चाहिए।
6. Website खोलकर Admin login करें और pending jobs को जाँचने के बाद ही Approve & Publish करें।

## परीक्षण

- Inline JavaScript और दोनों Node scripts पर syntax check चलाया गया।
- इस package में वास्तविक Supabase credentials के साथ live database write/read test नहीं किया गया है। GitHub Actions run के बाद ही live integration की पुष्टि होगी।
