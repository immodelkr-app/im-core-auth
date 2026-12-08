// ============================================================
// 안산 신규 공고 메일 알림 (Gmail SMTP, 앱 비밀번호)
// 쏠라피 문자는 고정 IP가 필요해 Vercel(매번 IP 바뀜)에서 쓸 수 없어 메일로 바꿈
// ============================================================

import nodemailer from "nodemailer";
import type { SupabaseClient } from "@supabase/supabase-js";
import { PARTICIPATION_CATEGORY } from "./notices";

/** 이 점수 이상인 안산 공고만 알림 */
export const ALERT_MIN_SCORE = 75;
const MAX_LISTED = 5;

export async function sendEmail(to: string[], text: string): Promise<void> {
  const { GMAIL_USER, GMAIL_APP_PASSWORD } = process.env;
  if (!GMAIL_USER || !GMAIL_APP_PASSWORD) {
    throw new Error("GMAIL_USER / GMAIL_APP_PASSWORD 환경 변수가 필요합니다.");
  }
  const transport = nodemailer.createTransport({
    service: "gmail",
    auth: { user: GMAIL_USER, pass: GMAIL_APP_PASSWORD.replace(/\s/g, "") },
  });
  try {
    await transport.sendMail({ from: `imBrain <${GMAIL_USER}>`, to, subject: text.split("\n")[0], text });
  } catch (e) {
    throw new Error(`메일 발송 실패: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 받는 메일 목록 (BRAIN_ALERT_EMAILS="a@x.com,b@y.com", 없으면 GMAIL_USER 본인) */
export function alertEmails(): string[] {
  return (process.env.BRAIN_ALERT_EMAILS || process.env.GMAIL_USER || "")
    .split(",")
    .map((e) => e.trim())
    .filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
}

type AlertNotice = { id: string; title: string; org: string | null; region: string | null; category: string | null; deadline: string | null; match_score: number; url: string | null };

/** 축제·공연 참가 공모를 먼저, 그다음 점수 순 */
export function sortForAlert(notices: AlertNotice[]): AlertNotice[] {
  const p = (n: AlertNotice) => (n.category === PARTICIPATION_CATEGORY ? 0 : 1);
  return [...notices].sort((a, b) => p(a) - p(b) || b.match_score - a.match_score);
}

export function buildAlertText(notices: AlertNotice[]): string {
  const stage = notices.filter((n) => n.category === PARTICIPATION_CATEGORY).length;
  const lines = [`[imBrain] 새 공고 ${notices.length}건${stage ? ` (축제·공연 참가 ${stage}건)` : ""}`, ""];
  sortForAlert(notices).slice(0, MAX_LISTED).forEach((n, i) => {
    const tag = n.category === PARTICIPATION_CATEGORY ? "🎭참가 " : "";
    lines.push(`${i + 1}. ${tag}${n.title}`);
    lines.push(`   ${n.region ?? ""} ${n.org ?? ""} · 매칭 ${n.match_score} · 마감 ${n.deadline ?? "원문 확인"}`);
    if (n.url) lines.push(`   ${n.url}`);
  });
  if (notices.length > MAX_LISTED) lines.push("", `외 ${notices.length - MAX_LISTED}건은 어드민에서 확인하세요.`);
  return lines.join("\n");
}

/**
 * 아직 알리지 않은 공고를 한 통의 메일로 보내고 notified_at 기록.
 * 대상: ① 안산 공고 중 매칭 ALERT_MIN_SCORE 이상  ② 지역 무관 축제·공연·패션쇼 참가 공모
 * 발송이 실패하면 기록하지 않으므로 다음 실행 때 다시 시도됨.
 */
export async function sendAnsanAlerts(supabase: SupabaseClient): Promise<{ sent: number; skipped?: string }> {
  const emails = alertEmails();
  if (emails.length === 0) return { sent: 0, skipped: "BRAIN_ALERT_EMAILS / GMAIL_USER 미설정" };

  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
  const { data, error } = await supabase
    .from("brain_notices")
    .select("id, title, org, region, category, deadline, match_score, url")
    .or(`and(region.eq.안산,match_score.gte.${ALERT_MIN_SCORE}),category.eq."${PARTICIPATION_CATEGORY}"`)
    .not("eligible", "is", false)
    .is("notified_at", null)
    .or(`deadline.is.null,deadline.gte.${today}`)
    .order("match_score", { ascending: false });
  if (error) throw new Error(`알림 대상 조회 실패: ${error.message}`);
  if (!data || data.length === 0) return { sent: 0 };

  await sendEmail(emails, buildAlertText(data));

  const { error: markError } = await supabase
    .from("brain_notices")
    .update({ notified_at: new Date().toISOString() })
    .in("id", data.map((n) => n.id));
  if (markError) throw new Error(`발송은 됐지만 기록 실패 (다음 실행 때 중복 발송될 수 있음): ${markError.message}`);

  return { sent: data.length };
}
