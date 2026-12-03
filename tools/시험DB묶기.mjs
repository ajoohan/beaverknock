/* 시험용 DB 묶음 만들기 (2026-12-03) - beaverknock-app/supabase/migrations 의 번호 붙은 파일(0001~)을 차례로 이어
   beaverknock-app/supabase/시험DB_한번에.sql 로 쓴다. 새 마이그레이션을 더하면 이것을 다시 돌린다:
       node tools/시험DB묶기.mjs
   운영 DB 에는 넣지 않는다(운영은 번호마다 따로 넣어 왔다). 지역 자료(bk_demand_서울 · 전체)는 넣지 않는다. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const 여기 = path.dirname(fileURLToPath(import.meta.url));
const 폴더 = path.resolve(여기, '..', '..', 'beaverknock-app', 'supabase', 'migrations');
const 출력 = path.resolve(폴더, '..', '시험DB_한번에.sql');

export function 묶기(파일들) {
  const 이름 = 파일들.filter(f => /^\d{4}_.*\.sql$/.test(f)).sort();
  const 끝 = 이름.length ? 이름[이름.length - 1].slice(0, 4) : '';
  const 머리 = `-- 시험용 DB 에 한 번에 넣는 묶음 (tools/시험DB묶기.mjs 가 만듦) - migrations 폴더의 번호 붙은 파일(0001~${끝})을 순서대로 이어 붙인 것. 운영 DB 에는 넣지 않는다.\n`;
  return { 이름, 글: 머리 + 이름.map(f => `\n-- ===== ${f} =====\n` + fs.readFileSync(path.join(폴더, f), 'utf8').replace(/\r\n/g, '\n').trimEnd() + '\n').join('') };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { 이름, 글 } = 묶기(fs.readdirSync(폴더));
  fs.writeFileSync(출력, 글);
  console.log(`시험DB_한번에.sql - ${이름.length}개 (${이름[0]} ~ ${이름[이름.length - 1]}) · ${(Buffer.byteLength(글) / 1024).toFixed(0)}KB`);
}
