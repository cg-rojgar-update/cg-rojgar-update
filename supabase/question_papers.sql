-- Supabase SQL Editor me ek baar chalayein (previous year question papers ke liye table)

create table if not exists public.question_papers (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  exam_name      text,                       -- jaise "CGPSC State Service Prelims"
  organization   text,                       -- CGPSC / CG Vyapam / SSC / UPSC ...
  level          text not null default 'other' check (level in ('cg','central','other')),
  exam_year      int,
  paper_type     text not null default 'question_paper'
                 check (paper_type in ('question_paper','answer_key','model_paper')),
  pdf_url        text not null unique,
  source_page_url text,
  status         text not null default 'published',
  created_at     timestamptz not null default now()
);

create index if not exists question_papers_level_idx on public.question_papers (level, exam_year desc);
create index if not exists question_papers_created_idx on public.question_papers (created_at desc);

alter table public.question_papers enable row level security;

-- Website (anon key) sirf published papers padh sakti hai. Likhna sirf service-role key (GitHub Action) se hota hai.
drop policy if exists "public read published papers" on public.question_papers;
create policy "public read published papers"
  on public.question_papers for select
  to anon, authenticated
  using (status = 'published');
