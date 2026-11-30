-- 매물장부 - 토지 · 면적 구분 (2026-11-30 파트너)
--
-- 지목 · 용도지역 칸이 없었고, 면적은 전용 · 계약(공급) 두 칸뿐이었다.
-- 토지를 올려도 토지면적을 적을 곳이 없었고, 아파트의 대지면적(대지권)도 적을 수 없었다.
--
-- 화면 · 서버(api/feed.js)는 이 칸이 없으면 빼고 저장한다(적은 값이 있으면 '일부 저장 안 됨'이라고 알린다).
-- 토지(htype = '토지')의 노출 기준은 이 칸이 있을 때만 토지 기준(토지면적 · 지목 · 용도지역)으로 바뀐다.
--
-- ⚠ 번호는 실제 마이그레이션 폴더의 다음 번호로 맞춰 적용한다.

alter table public.bk_listing
  add column if not exists land_cat   text,            -- 지목 (대 · 전 · 답 · 임야 …)
  add column if not exists zoning     text,            -- 용도지역 (제2종일반주거지역 …)
  add column if not exists land_area  numeric(12,2),   -- 토지면적 ㎡ (토지 · 건물이 앉은 땅 전체)
  add column if not exists site_area  numeric(12,2),   -- 대지면적 ㎡ (공동주택은 대지권 면적)
  add column if not exists gross_area numeric(12,2);   -- 연면적 ㎡

notify pgrst, 'reload schema';
