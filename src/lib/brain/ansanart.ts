// ============================================================
// 안산문화재단(ansanart.com) "공고사항" 게시판 수집
// 게시판 HTML 목록에서 제목·작성일·링크를 읽음 (본문은 이미지인 경우가 많아 마감일은 알 수 없음)
// ============================================================

import { calculateMatchScore, isStageParticipation, PARTICIPATION_CATEGORY, type MatchProfile, type NoticeRow } from "./notices";

// 2026-12 홈페이지 개편으로 주소 변경 (구 /lay1/bbs/S1T84C86/A/15 는 "페이지를 찾을 수 없습니다")
const BASE = "https://www.ansanart.com/web/contents/ansanart0502.do";

// 공모·모집 자체가 아닌 사후 공지(결과 발표 등)와 소액 행정 공고는 제외 (문화재단 게시판 공통)
export const SKIP = /결과|선정|발표|합격|당선|취소|연기|변경|정정|안내문|채용|직원|견적|수의계약|평가위원|서포터즈|자원활동|모니터링단|심의 대상|본선 진출/;

export function ansanArtCategory(title: string): string {
  if (/대관/.test(title)) return "공간 대관";
  if (isStageParticipation(title)) return PARTICIPATION_CATEGORY;
  if (/입찰|용역/.test(title)) return "행사 용역 입찰";
  return "문화예술 공모";
}

/** 공고사항 목록 HTML → { seq, title, date } */
export function parseAnsanArtList(html: string): { seq: string; title: string; date: string }[] {
  const rows: { seq: string; title: string; date: string }[] = [];
  for (const li of html.split('<div class="num_cell">').slice(1)) {
    const seq = li.match(/fn_goView\('(\d+)'/)?.[1];
    const a = li.match(/class="app_title">([\s\S]*?)<\/a>/)?.[1];
    const date = li.match(/<span>(\d{4}-\d{2}-\d{2})<\/span>/)?.[1];
    if (!seq || !a || !date) continue;
    const title = a
      .replace(/<[^>]+>/g, "")
      .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\s+/g, " ")
      .trim();
    if (title) rows.push({ seq, title, date });
  }
  return rows;
}

export function ansanArtToRow(r: { seq: string; title: string; date: string }, profile: MatchProfile = {}): NoticeRow | null {
  if (SKIP.test(r.title)) return null;
  const category = ansanArtCategory(r.title);
  const base = { title: r.title, region: "안산", category, org: "안산문화재단", description: null };
  return {
    source: "ansanart",
    external_id: r.seq,
    ...base,
    apply_start: r.date, // 게시일 (접수 시작일이 아님)
    deadline: null, // 목록에 마감일이 없음 → 원문 확인 필요
    amount: null,
    target: null,
    url: `${BASE}?schM=view&id=${r.seq}`,
    match_score: calculateMatchScore(base, true, profile),
    biz_age: null,
    eligible: true,
  };
}

/** 최근 maxAgeDays 일 안에 올라온 공고만 */
export async function fetchAnsanArt(profile: MatchProfile = {}, maxAgeDays = 60): Promise<NoticeRow[]> {
  const res = await fetch(`${BASE}?schM=list&page=1&viewCount=30`, {
    cache: "no-store",
    headers: { "User-Agent": "Mozilla/5.0 (imBrain notice collector)" },
  });
  const html = await res.text();
  if (!res.ok || !html.includes("fn_goView(")) {
    throw new Error(`안산문화재단 응답 오류 (HTTP ${res.status})`);
  }
  const cutoff = new Date(Date.now() - maxAgeDays * 86400000).toISOString().slice(0, 10);
  return parseAnsanArtList(html)
    .filter((r) => r.date >= cutoff)
    .map((r) => ansanArtToRow(r, profile))
    .filter((r): r is NoticeRow => r !== null);
}
