// Shared journal API. Each operation requires a valid trip owner or invitation token.
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "apikey, authorization, content-type, x-trip-id, x-trip-token, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const bucket = "travel-memories";
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const respond = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
class Failure extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}
async function limitedBody(req: Request, limit: number): Promise<Uint8Array> {
  if (Number(req.headers.get("content-length") || 0) > limit) throw new Failure(413, "檔案太大");
  const reader = req.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  let length = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > limit) { await reader.cancel(); throw new Failure(413, "檔案太大"); }
    chunks.push(part.value);
  }
  const result = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.length; }
  return result;
}
function metadata(input: Record<string, unknown>) {
  const kind = input.kind;
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const author = typeof input.author === "string" ? input.author.trim() : "";
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (!["place","food","reflection"].includes(String(kind)) || !title || title.length > 120 ||
      !author || author.length > 40 || note.length > 4000 || (kind === "reflection" && !note))
    throw new Failure(400, "請確認類別、標題、暱稱與心得內容");
  return { kind, title, author, note };
}
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return respond({ error: "僅支援 POST" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL");
    const secret = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !secret) throw new Failure(503, "服務尚未就緒");
    const trip = req.headers.get("x-trip-id") || "";
    const token = req.headers.get("x-trip-token") || "";
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(trip) || token.length < 64 || token.length > 256)
      throw new Failure(401, "旅程權限無效");
    const headers = { apikey: secret, Authorization: "Bearer " + secret, "Content-Type": "application/json" };
    const api = (path: string, init: RequestInit = {}) => fetch(url + path, {
      ...init, headers: { ...headers, ...(init.headers || {}) }
    });
    const post = (path: string, body: unknown) => api(path, { method: "POST", body: JSON.stringify(body) });
    const auth = await api("/rest/v1/travel_trips?select=owner_token,invite_token&id=eq." + encodeURIComponent(trip));
    if (!auth.ok) throw new Failure(503, "無法驗證旅程權限");
    const trips = await auth.json();
    const equal = (a: string, b: string) => {
      if (a.length !== b.length) return false;
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
      return diff === 0;
    };
    const record = trips[0];
    const isOwner = !!record && equal(record.owner_token, token);
    if (!record || (!isOwner && !equal(record.invite_token, token)))
      throw new Failure(401, "旅程權限無效");
    const filter = "trip_id=eq." + encodeURIComponent(trip);
    const table = "/rest/v1/travel_memories";
    const columns = "id,kind,title,author,note,image_paths,created_at,updated_at";
    const readRows = async (suffix: string) => {
      const r = await api(table + "?" + suffix);
      if (!r.ok) throw new Failure(503, "無法讀取旅程紀錄");
      return await r.json();
    };
    const removeFiles = async (paths: string[]) => {
      for (let i = 0; i < paths.length; i += 100) {
        const r = await api("/storage/v1/object/" + bucket, {
          method: "DELETE", body: JSON.stringify({ prefixes: paths.slice(i,i+100) })
        });
        if (!r.ok) return false;
      }
      return true;
    };
    const contentType = req.headers.get("content-type") || "";
    const multipart = contentType.toLowerCase().startsWith("multipart/form-data");
    const bytes = await limitedBody(req, multipart ? 11000000 : 40000);
    let input: Record<string, unknown>, files: File[] = [];
    try {
      if (multipart) {
        const form = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
        input = JSON.parse(String(form.get("meta") || "{}"));
        files = form.getAll("images").filter((f): f is File => f instanceof File);
      } else input = JSON.parse(new TextDecoder().decode(bytes));
      if (!input || typeof input !== "object" || Array.isArray(input)) throw Error();
    } catch { throw new Failure(400, "資料格式錯誤"); }
    const action = input.action;
    if (action === "list") {
      const entries = await readRows("select=" + columns + "&" + filter + "&order=created_at.desc&limit=200");
      const r = await api("/rest/v1/travel_memory_comments?select=id,memory_id,author,body,created_at&" +
        filter + "&order=created_at.asc&limit=1000");
      if (!r.ok) throw new Failure(503, "無法讀取留言");
      return respond({ entries, comments: await r.json() });
    }
    if (action === "sign") {
      const paths = input.paths;
      if (!Array.isArray(paths) || paths.length > 100 || !paths.every(p =>
        typeof p === "string" && p.startsWith(trip + "/") &&
        /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.jpg$/i.test(p.slice(trip.length + 1)) &&
        uuid.test(p.split("/")[1]) && uuid.test(p.split("/")[2].slice(0,-4))))
        throw new Failure(400, "照片路徑錯誤");
      if (!paths.length) return respond({ urls: {} });
      const r = await post("/storage/v1/object/sign/" + bucket, { paths, expiresIn: 3600 });
      if (!r.ok) throw new Failure(503, "無法取得照片");
      const signed = await r.json();
      const urls: Record<string,string> = {};
      for (const item of signed) {
        if (!item.path || !item.signedURL) continue;
        const path = String(item.signedURL);
        urls[item.path] = path.startsWith("/storage/v1/") ? url + path : url + "/storage/v1" + path;
      }
      return respond({ urls });
    }
    if (action === "create") {
      const meta = metadata(input);
      if (files.length > 5) throw new Failure(400, "每則紀錄最多五張照片");
      const existing = await readRows("select=id&" + filter + "&limit=200");
      if (existing.length >= 200) throw new Failure(400, "這趟旅程的紀錄已達 200 則");
      const id = crypto.randomUUID();
      const paths: string[] = [];
      try {
        for (const file of files) {
          if (file.size < 4 || file.size > 2097152 || file.type !== "image/jpeg")
            throw new Failure(400, "照片格式或大小不符");
          const data = new Uint8Array(await file.arrayBuffer());
          if (data[0] !== 255 || data[1] !== 216 || data[2] !== 255 ||
              data[data.length-2] !== 255 || data[data.length-1] !== 217)
            throw new Failure(400, "照片格式錯誤");
          const path = trip + "/" + id + "/" + crypto.randomUUID() + ".jpg";
          const uploaded = await api("/storage/v1/object/" + bucket + "/" + path, {
            method: "POST", headers: { "Content-Type": "image/jpeg" }, body: data
          });
          if (!uploaded.ok) throw new Failure(503, "照片上傳失敗");
          paths.push(path);
        }
        const saved = await api(table, {
          method: "POST", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ id, trip_id: trip, ...meta, image_paths: paths })
        });
        if (!saved.ok) throw new Failure(503, "紀錄儲存失敗");
        return respond({ entry: (await saved.json())[0] });
      } catch (e) {
        if (paths.length) await removeFiles(paths).catch(() => false);
        throw e;
      }
    }
    if (action === "comment" || action === "delete_comment") {
      const id = String(input.id || "");
      if (!uuid.test(id)) throw new Failure(400, "紀錄編號錯誤");
      const comments = "/rest/v1/travel_memory_comments";
      if (action === "comment") {
        const author = typeof input.author === "string" ? input.author.trim() : "";
        const body = typeof input.body === "string" ? input.body.trim() : "";
        if (!author || author.length > 40 || !body || body.length > 1000)
          throw new Failure(400, "請填寫暱稱與留言");
        const count = await api(comments + "?select=id&" + filter + "&limit=1000");
        if (!count.ok) throw new Failure(503, "無法讀取留言");
        if ((await count.json()).length >= 1000) throw new Failure(400, "留言已達上限");
        const r = await api(comments, { method:"POST", headers:{Prefer:"return=representation"},
          body:JSON.stringify({trip_id:trip,memory_id:id,author,body}) });
        if (!r.ok) throw new Failure(400, "留言儲存失敗，請確認紀錄仍存在");
        return respond({ comment:(await r.json())[0] });
      }
      const r = await api(comments + "?" + filter + "&id=eq." + id, {
        method:"DELETE", headers:{Prefer:"return=representation"}
      });
      if (!r.ok || !(await r.json()).length) throw new Failure(404, "找不到留言");
      return respond({ok:true});
    }
    if (action === "delete_photo") {
      const id = String(input.id || "");
      const path = typeof input.path === "string" ? input.path : "";
      if (!uuid.test(id) || !path.startsWith(trip + "/" + id + "/") ||
          !path.endsWith(".jpg") || !uuid.test(path.slice((trip + "/" + id + "/").length, -4)))
        throw new Failure(400, "照片編號錯誤");
      const where = filter + "&id=eq." + id;
      for (let attempt = 0; attempt < 4; attempt++) {
        const rows = await readRows("select=" + columns + "&" + where);
        if (!rows.length || !rows[0].image_paths.includes(path))
          throw new Failure(404, "照片已刪除或找不到");
        const paths: string[] = rows[0].image_paths;
        // Compare the complete array so simultaneous photo removals cannot overwrite one another.
        const match = encodeURIComponent("{" + paths.join(",") + "}");
        const r = await api(table + "?" + where + "&image_paths=eq." + match, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ image_paths: paths.filter(p => p !== path), updated_at: new Date().toISOString() })
        });
        if (!r.ok) throw new Failure(503, "刪除照片失敗");
        const changed = await r.json();
        if (!changed.length) continue;
        const cleaned = await removeFiles([path]).catch(() => false);
        return respond({ entry: changed[0], cleanup: cleaned });
      }
      throw new Failure(409, "照片剛被其他旅伴修改，請重新整理後再試");
    }
    if (action === "update" || action === "delete") {
      const id = String(input.id || "");
      if (!uuid.test(id)) throw new Failure(400, "紀錄編號錯誤");
      const where = filter + "&id=eq." + id;
      if (action === "update") {
        const meta = metadata(input);
        const r = await api(table + "?" + where, {
          method: "PATCH", headers: { Prefer: "return=representation" },
          body: JSON.stringify({ ...meta, updated_at: new Date().toISOString() })
        });
        if (!r.ok) throw new Failure(503, "更新失敗");
        const rows = await r.json();
        if (!rows.length) throw new Failure(404, "找不到紀錄");
        return respond({ entry: rows[0] });
      }
      const r = await api(table + "?" + where, { method: "DELETE", headers: { Prefer: "return=representation" } });
      if (!r.ok) throw new Failure(503, "刪除失敗");
      const rows = await r.json();
      if (!rows.length) throw new Failure(404, "找不到紀錄");
      const cleaned = await removeFiles(rows[0].image_paths || []);
      return respond({ ok: true, cleanup: cleaned });
    }
    if (action === "delete_trip") {
      if (!isOwner) throw new Failure(403, "只有建立者可以刪除旅程");
      const rows = await readRows("select=image_paths&" + filter + "&limit=200");
      const r = await api("/rest/v1/travel_trips?id=eq." + encodeURIComponent(trip), {
        method: "DELETE", headers: { Prefer: "return=representation" }
      });
      if (!r.ok || !(await r.json()).length) throw new Failure(503, "刪除旅程失敗");
      const cleaned = await removeFiles(rows.flatMap((x: {image_paths: string[]}) => x.image_paths || []));
      return respond({ ok: true, cleanup: cleaned });
    }
    throw new Failure(400, "未知操作");
  } catch (e) {
    if (e instanceof Failure) return respond({ error: e.message }, e.status);
    console.error("Travel journal request failed", e instanceof Error ? e.message : "unknown");
    return respond({ error: "服務暫時無法使用，請稍後重試" }, 500);
  }
});

