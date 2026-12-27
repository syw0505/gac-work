// 초대 링크로 계정 만들기(join), 관리자가 비밀번호 새로 만들어 주기(reset)
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });
const head = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info", "Content-Type": "application/json" };
const out = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: head });
const no = (error: string, status = 400) => out({ error }, status);
const hash = async (s: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join("");

async function join(b: Record<string, unknown>) {
  const code = String(b.code ?? ""), login = String(b.login ?? "").trim().toLowerCase(), password = String(b.password ?? ""), name = String(b.name ?? "").trim();
  if (!/^[0-9a-f]{64}$/.test(code)) return no("초대 링크가 올바르지 않습니다.");
  if (!/^[a-z0-9_]{4,20}$/.test(login)) return no("아이디는 영문 소문자, 숫자, 밑줄로 4~20자입니다.");
  if (password.length < 8 || password.length > 72) return no("비밀번호는 8자 이상이어야 합니다.");
  if (!name || name.length > 30) return no("이름을 적어 주세요.");
  const { data: taken } = await db.from("members").select("id").eq("login", login).maybeSingle();
  if (taken) return no("이미 있는 아이디입니다.");
  // 같은 링크를 동시에 두 번 써도 한 번만 통과한다
  const { data: inv, error } = await db.from("invites").update({ used_at: new Date().toISOString() })
    .eq("code_hash", await hash(code)).is("used_at", null).gt("expires_at", new Date().toISOString()).select().maybeSingle();
  if (error) { console.error(error); return no("잠시 뒤 다시 해 주세요.", 500); }
  if (!inv) return no("이미 썼거나 기간이 지난 초대 링크입니다. 관리자에게 새 링크를 받아 주세요.");
  const release = () => db.from("invites").update({ used_at: null }).eq("id", inv.id);
  const { data: u, error: e1 } = await db.auth.admin.createUser({ email: `${login}@gac.invalid`, password, email_confirm: true });
  if (e1 || !u.user) { console.error(e1); await release(); return no(e1?.code === "email_exists" ? "이미 있는 아이디입니다." : e1?.code === "weak_password" ? "더 어려운 비밀번호를 써 주세요." : "계정을 만들지 못했습니다. 다시 해 주세요."); }
  const { error: e2 } = await db.from("members").insert({ id: u.user.id, login, name, position: inv.position, admin: inv.admin });
  if (e2) { console.error(e2); await db.auth.admin.deleteUser(u.user.id); await release(); return no("계정을 만들지 못했습니다. 다시 해 주세요.", 500); }
  await db.from("invites").update({ used_by: u.user.id }).eq("id", inv.id);
  return out({ ok: true });
}

async function reset(req: Request, b: Record<string, unknown>) {
  const { data: me } = await db.auth.getUser((req.headers.get("authorization") ?? "").replace(/^Bearer /i, ""));
  if (!me?.user) return no("로그인이 필요합니다.", 401);
  const { data: m } = await db.from("members").select("admin, active").eq("id", me.user.id).maybeSingle();
  if (!m?.admin || !m.active) return no("관리자만 할 수 있습니다.", 403);
  const who = String(b.who ?? "");
  const { data: t } = await db.from("members").select("id").eq("id", who).eq("active", true).maybeSingle();
  if (!t) return no("없는 계정입니다.");
  const abc = "abcdefghjkmnpqrstuvwxyz23456789", password = [...crypto.getRandomValues(new Uint8Array(12))].map((x) => abc[x % abc.length]).join("");
  const { error } = await db.auth.admin.updateUserById(who, { password });
  if (error) { console.error(error); return no("비밀번호를 바꾸지 못했습니다.", 500); }
  const { error: e2 } = await db.rpc("member_reset", { who });
  if (e2) console.error(e2);
  return out({ password });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: head });
  if (req.method !== "POST") return no("잘못된 요청입니다.", 405);
  try {
    const b = await req.json();
    return b.action === "join" ? await join(b) : b.action === "reset" ? await reset(req, b) : no("잘못된 요청입니다.");
  } catch (e) { console.error(e); return no("잠시 뒤 다시 해 주세요.", 500); }
});
