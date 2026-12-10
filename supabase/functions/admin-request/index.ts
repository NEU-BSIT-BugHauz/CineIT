import { createClient } from "npm:@supabase/supabase-js@2";
import { classifyEmailError } from "./email-error.mjs";

const REVIEWER = "elias.asne@neu.edu.ph";
const REVIEW_URL = "https://neu-bsit-bughauz.github.io/CineIT/admin/requests.html";
const cors = {
  "Access-Control-Allow-Origin": "https://neu-bsit-bughauz.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function reply(data: object, status = 200) {
  return new Response(JSON.stringify(data), {status, headers: {...cors, "Content-Type":"application/json"}});
}
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, {headers:cors});
  if (req.method !== "POST") return reply({error:"Method not allowed"},405);
  const token = req.headers.get("Authorization")?.match(/^Bearer (.+)$/i)?.[1];
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const db = createClient(url, serviceKey, {auth:{persistSession:false,autoRefreshToken:false}});
    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply({error:"Invalid request"},400);
    let application;
    if (body.action === "register") {
      // Only new accounts can apply; never promote an existing customer.
      if (token) {
        const {data:{user}} = await db.auth.getUser(token);
        if (user) return reply({error:"Sign out before registering a separate admin account."},403);
      }
      const name = typeof body.full_name === "string" ? body.full_name.trim() : "";
      const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
      const password = typeof body.password === "string" ? body.password : "";
      if (name.length < 2 || name.length > 100 || email.length > 254 ||
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          password.length < 12 || password.length > 128)
        return reply({error:"Enter a valid name, email and a password of 12–128 characters."},400);
      // Admin creation returns no session. The database trigger inserts the request
      // and bans the account atomically before this call returns.
      const {data,error} = await db.auth.admin.createUser({
        email,password,email_confirm:true,user_metadata:{full_name:name},
        app_metadata:{cineit_admin_application:true}
      });
      if (error || !data?.user) return reply({error:"Could not register. Use a new email address or contact the reviewer."},400);
      const {data:created,error:requestError} = await db.from("admin_requests").select("*").eq("user_id",data.user.id).maybeSingle();
      if (requestError || !created) return reply({error:"Registration could not be confirmed; contact the reviewer."},500);
      application = created;
    } else if (Object.hasOwn(body,"request_id")) {
      if (!token) return reply({error:"Sign in first"},401);
      const {data:{user},error:authError} = await db.auth.getUser(token);
      if (authError || !user?.email_confirmed_at) return reply({error:"Verified account required"},401);
      if (typeof body.request_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.request_id)) return reply({error:"Invalid request ID"},400);
      const viewer = createClient(url,Deno.env.get("SUPABASE_ANON_KEY")!,{
        auth:{persistSession:false,autoRefreshToken:false},
        global:{headers:{Authorization:`Bearer ${token}`}}
      });
      const {data:reviewer,error:reviewerError} = await viewer.rpc("is_admin_reviewer");
      if(reviewerError || reviewer !== true) return reply({error:"Reviewer access required"},403);
      const {data,error} = await db.from("admin_requests").select("*").eq("id",body.request_id).maybeSingle();
      if(error || !data) return reply({error:"Application not found"},404);
      application = data;
    } else {
      return reply({error:"Existing customer accounts cannot request admin access. Use the separate admin registration page."},403);
    }
    if (application.status !== "pending" || application.notification_status === "sent")
      return reply({status:application.status,notification:application.notification_status});
    const serviceId = Deno.env.get("EMAILJS_SERVICE_ID");
    const templateId = Deno.env.get("EMAILJS_ADMIN_TEMPLATE_ID");
    const publicKey = Deno.env.get("EMAILJS_PUBLIC_KEY");
    const privateKey = Deno.env.get("EMAILJS_PRIVATE_KEY");
    if (!serviceId || !templateId || !publicKey || !privateKey)
      return reply({status:"pending",notification:"unconfigured"});
    // Claim a notification attempt atomically. Retry after two minutes, up to three attempts.
    const stale = new Date(Date.now()-120000).toISOString();
    const attempt = application.notification_attempts + 1;
    if (attempt > 3) return reply({status:"pending",notification:"failed"});
    const {data:claimed,error:claimError} = await db.from("admin_requests")
      .update({notification_status:"sending",notification_attempts:attempt,notification_attempted_at:new Date().toISOString()})
      .eq("id",application.id).eq("status","pending")
      .eq("notification_attempts",application.notification_attempts)
      .or(`notification_status.eq.pending,and(notification_status.in.(failed,sending),notification_attempted_at.lt.${stale})`)
      .select("id,email").maybeSingle();
    if (claimError || !claimed) return reply({status:"pending",notification:"waiting"});
    let delivered = false;
    try {
      const response = await fetch("https://api.emailjs.com/api/v1.0/email/send",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({service_id:serviceId,template_id:templateId,user_id:publicKey,accessToken:privateKey,
          template_params:{to_email:REVIEWER,applicant_email:claimed.email,request_id:claimed.id,review_url:REVIEW_URL}}),
        signal:AbortSignal.timeout(15000)
      });
      delivered = response.ok;
      if (delivered) console.info("admin-request: EmailJS accepted notification", {status:response.status});
      else {
        // Never log the raw provider response, recipient, payload, credentials, or tokens.
        const detail = (await response.text()).slice(0,1024).toLowerCase();
        const category = classifyEmailError(response.status,detail);
        console.warn("admin-request: EmailJS rejected notification", {status:response.status,category});
      }
    } catch { console.warn("admin-request: EmailJS network or timeout failure"); }
    const {error:saveError} = await db.from("admin_requests")
      .update({notification_status:delivered?"sent":"failed"})
      .eq("id",claimed.id).eq("notification_attempts",attempt).eq("notification_status","sending");
    return reply({status:"pending",notification:saveError?"waiting":delivered?"sent":"failed"});
  } catch { return reply({error:"Request service unavailable. Try again later."},500); }
});

