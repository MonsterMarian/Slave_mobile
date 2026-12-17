/**
 * Supabase Edge Function: přijímá automatický HTTPS POST upload nahrávek z Odorik.cz
 * (`call_records_upload`) a ukládá je do Supabase Storage bucketu `hovory/<userId>/odorik/`.
 *
 * Nasazení:
 *   supabase functions deploy odorik-webhook --no-verify-jwt
 *   supabase secrets set ODORIK_WEBHOOK_SECRET=<tajne-heslo> ODORIK_USER_ID=<auth.users.id>
 *
 * V Odorik.cz → Nastavení linky → Nahrávání hovorů → URL:
 *   https://<projekt>.supabase.co/functions/v1/odorik-webhook?token=<tajne-heslo>!tvuj@email.cz!mp3
 */
// @ts-nocheck
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const url = new URL(req.url);
  const expectedSecret = Deno.env.get("ODORIK_WEBHOOK_SECRET") ?? "";
  const token = url.searchParams.get("token") ?? "";
  if (expectedSecret && token !== expectedSecret) {
    return new Response("Unauthorized", { status: 401 });
  }

  const userId = Deno.env.get("ODORIK_USER_ID") ?? "";
  const sbUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const sbServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  if (!userId || !sbUrl || !sbServiceKey) {
    return new Response("Missing server configuration", { status: 500 });
  }

  const form = await req.formData();
  const file = form.get("record");
  if (!(file instanceof File)) {
    return new Response("Missing record file", { status: 400 });
  }

  const sb = createClient(sbUrl, sbServiceKey);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${userId}/odorik/${safeName}`;

  const { error } = await sb.storage.from("hovory").upload(path, bytes, {
    contentType: file.type || "audio/mpeg",
    upsert: true,
  });
  if (error) {
    return new Response(`Upload failed: ${error.message}`, { status: 500 });
  }

  return new Response("OK", { status: 200 });
});
