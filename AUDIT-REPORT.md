# Code Review / Change Report

## Files reviewed
- index.html
- fetch-jobs.mjs
- generate-quiz.mjs
- auto-fetch.yml
- auto-quiz.yml
- README.md
- robots.txt
- sitemap.xml

## Applied changes
1. Moved GitHub Actions workflows to `.github/workflows/` and kept scripts under `scripts/`, matching the paths used by the workflows.
2. Updated new job and HR submission status values from `pending` to `pending_review`, matching the database default/status model shared in the project audit.
3. Changed scanner behavior so it does not PATCH existing job records and does not auto-expire or delete existing records.
4. Removed the made-up 20-day application deadline. Unknown application dates are stored as null rather than fabricated.
5. Added support for RSS RFC date formats and request timeouts.
6. Scanner log integration now targets `source_scan_runs`, the table name shown in the user's prior database audit.
7. Expired-job cleanup action no longer deletes records.
8. Restoring an archived job returns it to `pending_review`, not directly to `published`.
9. Added an offline-only periodic connection retry and an online-event refresh.
10. Fixed the duplicate/misplaced `</body>` and `</html>` closing tags.
11. Quiz generator now validates the existing question-bank JSON and checks Supabase write responses before reporting success.
12. Updated sitemap `lastmod`.

## Checks completed
- Node syntax checks passed for both Node scripts.
- Node syntax checks passed for all inline JavaScript blocks in `index.html`.
- HTML has one closing `body` and one closing `html` tag.
- No remaining `status: "pending"` assignments in the website code.

## Not verified / requires live project check
- No Supabase live read/write test was performed.
- Exact `source_scan_runs` column names were not included in the uploaded source files. The code writes `status`, `total_found`, `total_inserted`, `details`, and `error_message`; if the actual table schema differs, scanner history logging may warn until the column mapping is aligned.
- Confirm in Supabase that the `jobs.status` CHECK constraint allows `pending_review`.
- Confirm `jobs.last_date` and `jobs.application_start` allow NULL. The scanner now uses NULL when the source does not provide a genuine date; this avoids inventing deadlines but will fail insert if either column is NOT NULL.
- External RSS feed quality, Gemini API availability, GitHub Secrets, RLS, and actual GitHub Actions execution require deployment testing.

## Safety note
No SQL migration is included or executed. No service-role key is included in the public website files. Existing database rows are not modified by the scanner code in this package.
