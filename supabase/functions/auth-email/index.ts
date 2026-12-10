import { Webhook } from "https://esm.sh/standardwebhooks@1.0.0";
import { buildMessages } from "./messages.mjs";

const json = (value: object, status = 200) => new Response(JSON.stringify(value),
  { status, headers: {"Content-Type":"application/json","Cache-Control":"no-store"} });
const failure = (status: number, message: string) => json({error:{http_code:status,message}},status);

Deno.serve(async (req) => {
  if (req.method !== "POST") return failure(405,"Method not allowed");
  const secret = Deno.env.get("SEND_EMAIL_HOOK_SECRET");
  if (!secret) return failure(503,"Authentication email not configured");
  // Only Supabase Auth's signed webhook may trigger delivery. Never log the payload,
  // verification URLs, tokens, or credentials.
  let payload: unknown;
  try {
    const raw = await req.text();
    if (raw.length > 128000) return failure(413,"Request too large");
    payload = new Webhook(secret.replace(/^v1,whsec_/,"")).verify(raw,Object.fromEntries(req.headers));
  } catch { return failure(401,"Invalid webhook signature"); }
  const serviceId = Deno.env.get("EMAILJS_SERVICE_ID");
  const templateId = Deno.env.get("EMAILJS_AUTH_TEMPLATE_ID");
  const publicKey = Deno.env.get("EMAILJS_PUBLIC_KEY");
  const privateKey = Deno.env.get("EMAILJS_PRIVATE_KEY");
  const projectUrl = Deno.env.get("SUPABASE_URL");
  if (!serviceId || !templateId || !publicKey || !privateKey || !projectUrl) {
    return failure(503,"Authentication email not configured");
  }
  try {
    const messages = buildMessages(payload,projectUrl);
    for (let i=0;i<messages.length;i++) {
      // EmailJS accepts at most one request per second. Email changes may send twice.
      if(i) await new Promise(resolve=>setTimeout(resolve,1050));
      const result = await fetch("https://api.emailjs.com/api/v1.0/email/send",{
        method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({service_id:serviceId,template_id:templateId,user_id:publicKey,
          accessToken:privateKey,template_params:messages[i]}),
        signal:AbortSignal.timeout(1800)
      });
      if(!result.ok) return failure(502,"Unable to deliver authentication email. Please retry later.");
    }
    return json({});
  } catch { return failure(502,"Unable to deliver authentication email. Please retry later."); }
});
