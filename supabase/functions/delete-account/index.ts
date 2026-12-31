import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const jwt = authHeader.replace(/^Bearer\s+/i, "");
    if (!jwt) return json({ error: "Missing token" }, 401);

    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });

    // Identify the caller strictly from their own JWT.
    const { data: userData, error: userErr } = await admin.auth.getUser(jwt);
    if (userErr || !userData?.user) return json({ error: "Invalid token" }, 401);
    const userId = userData.user.id;

    // Their recipe pictures. Storage does not cascade from auth.users, so they go first: if this
    // fails the account is still there and the person can try again, rather than leaving pictures
    // behind that nobody can reach.
    const bucket = admin.storage.from("recipe-images");
    for (let i = 0; i < 100; i++) {
      const { data: files, error: listErr } = await bucket.list(userId, { limit: 100 });
      if (listErr) return json({ error: listErr.message }, 500);
      if (!files?.length) break;
      const { error: rmErr } = await bucket.remove(files.map((f) => `${userId}/${f.name}`));
      if (rmErr) return json({ error: rmErr.message }, 500);
    }

    // Remove their app data first, then their auth account. Service role bypasses RLS,
    // but we only ever act on the id extracted from the caller's own verified token.
    await admin.from("user_state").delete().eq("user_id", userId);
    const { error: delErr } = await admin.auth.admin.deleteUser(userId);
    if (delErr) return json({ error: delErr.message }, 500);

    return json({ ok: true });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
