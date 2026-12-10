/* All access decisions are enforced by the server; the UI is only presentation. */
const db = window.cineitSupabase;
const $ = id => document.getElementById(id);
const message = text => { $("message").textContent = text; };
const show = (id, on = true) => { $(id).hidden = !on; };
let currentTheme = localStorage.getItem("cineit-theme") || "dark";
function applyTheme() {
  document.documentElement.dataset.theme = currentTheme;
  $("themeToggle").textContent = currentTheme === "dark" ? "☀️ Light Mode" : "🌙 Dark Mode";
}
applyTheme();
$("themeToggle").onclick = () => {
  currentTheme = currentTheme === "dark" ? "light" : "dark";
  localStorage.setItem("cineit-theme",currentTheme); applyTheme();
};
let user, page = 0;
const pageSize = 20;
function state(row) {
  $("apply").disabled = false;
  show("apply", !row || row.status === "pending" && row.notification_status !== "sent");
  $("apply").textContent = row ? "Retry verification email" : "Request admin access";
  $("request-state").textContent = !row ? "No application submitted." :
    row.status === "rejected" ? "Your application was rejected." :
    row.status === "approved" ? "Your application was approved. Open the admin dashboard." :
    row.notification_status === "sent" ? "Pending review. Verification email sent." :
    "Pending review. Email delivery is not confirmed; you may retry.";
  if (row?.status === "approved") show("dashboard");
}
async function finishApplication() {
  show("applicant", false);
  message("Your admin application is pending review. You have been signed out. You can sign in again only after approval by the designated reviewer. If email delivery failed, the reviewer can retry it.");
  show("signin");
  await db.auth.signOut({scope:"local"});
}
async function ownRequest() {
  const {data,error} = await db.from("admin_requests").select("status,notification_status").eq("user_id",user.id).maybeSingle();
  if (error) throw error;
  state(data);
  return data;
}
$("apply").onclick = async () => {
  $("apply").disabled = true;
  $("request-state").textContent = "Submitting request…";
  try {
    const {data,error} = await db.functions.invoke("admin-request",{body:{}});
    if (error) throw error;
    if (data?.status === "pending") { await finishApplication(); return; }
    await ownRequest();
    if (data.notification === "unconfigured") $("request-state").textContent = "Application saved. The verification email service is not configured yet.";
    if (data.notification === "waiting") $("request-state").textContent = "Application saved. Email delivery is pending; retry in two minutes.";
  } catch {
    try {
      const row = await ownRequest();
      if (row?.status === "pending") { await finishApplication(); return; }
    } catch { /* Status could not be fetched; the server still enforces the lock. */ }
    $("request-state").textContent = "Could not confirm submission. Refresh or retry.";
  }
  finally { $("apply").disabled = false; }
};
function cell(row,value) { const td = document.createElement("td"); td.textContent = value; row.append(td); return td; }
async function loadReviews() {
  $("refresh").disabled = true;
  $("review-status").textContent = "Loading…";
  try {
    const {data,error,count} = await db.from("admin_requests")
      .select("id,email,status,created_at,notification_status",{count:"exact"})
      .order("created_at",{ascending:false}).order("id").range(page*pageSize,(page+1)*pageSize-1);
    if(error) throw error;
    const body = $("requests"); body.replaceChildren();
    for(const record of data) {
      const row = document.createElement("tr");
      cell(row, record.email);
      cell(row, new Date(record.created_at).toLocaleString("en-PH",{timeZone:"Asia/Manila"}));
      cell(row, record.status); cell(row, record.notification_status);
      const action = cell(row,"");
      if(record.status === "pending") for (const decision of ["approved","rejected"]) {
        const button = document.createElement("button");
        button.type = "button"; button.className = "theme-toggle";
        button.textContent = decision === "approved" ? "Approve" : "Reject";
        button.onclick = async () => {
          if (!confirm(`${button.textContent} admin access for ${record.email}? Confirm the applicant’s identity independently before approving.`)) return;
          action.querySelectorAll("button").forEach(b => b.disabled = true);
          const {error} = await db.rpc("review_admin_request",{request_id:record.id,decision});
          if(error) { $("review-status").textContent = error.message; action.querySelectorAll("button").forEach(b=>b.disabled=false); }
          else await loadReviews();
        };
        action.append(button);
      }
      if(record.status === "pending" && record.notification_status !== "sent") {
        const retry = document.createElement("button");
        retry.type="button";retry.className="theme-toggle";retry.textContent="Retry email";
        retry.onclick=async()=>{
          action.querySelectorAll("button").forEach(b=>b.disabled=true);
          try {
            const {data,error}=await db.functions.invoke("admin-request",{body:{request_id:record.id}});
            if(error) throw error;
            await loadReviews();
            $("review-status").textContent=data.notification==="sent"?"EmailJS accepted the notification. Check your inbox.":
              data.notification==="waiting"?"Retry is limited to once every two minutes.":
              data.notification==="unconfigured"?"Email service is not configured.":"Email delivery failed or retry limit reached. Review the request here.";
          } catch { $("review-status").textContent="Could not retry notification.";action.querySelectorAll("button").forEach(b=>b.disabled=false); }
        };
        action.append(retry);
      }
      body.append(row);
    }
    $("review-status").textContent = count ? `${count} applications` : "No applications yet.";
    $("page").textContent = `Page ${page+1}`;
    $("prev").disabled = page===0; $("next").disabled = (page+1)*pageSize>=count;
  } catch { $("review-status").textContent = "Unable to load requests."; }
  finally { $("refresh").disabled = false; }
}
$("refresh").onclick = () => loadReviews();
$("prev").onclick = () => { if(page>0) {page--; loadReviews();} };
$("next").onclick = () => {page++; loadReviews();};
async function init() {
  try {
    const {data,error} = await db.auth.getUser();
    if (error || !data?.user) {message("Sign in with your CineIT account to continue."); show("signin"); return;}
    user = data.user;
    const {data:allowed,error:accessError} = await db.rpc("account_access_allowed");
    if (accessError) throw accessError;
    if (allowed !== true) {
      show("signin");
      message("This account cannot sign in until admin approval. If already approved, sign in again.");
      await db.auth.signOut({scope:"local"});
      return;
    }
    if (!user.email_confirmed_at) { message("Finish creating your account before applying."); return; }
    const {data:reviewer,error:reviewerError} = await db.rpc("is_admin_reviewer");
    if (reviewerError) throw reviewerError;
    if (reviewer) {
      message("Designated reviewer • " + user.email);
      show("dashboard"); show("reviewer"); await loadReviews(); return;
    }
    const {data:member,error:memberError} = await db.from("admin_members").select("user_id").eq("user_id",user.id).maybeSingle();
    if(memberError) throw memberError;
    if(member) {message("You already have admin access."); show("dashboard"); return;}
    message("Signed in as " + user.email); await ownRequest(); show("applicant");
  } catch { message("Unable to check access. Please reload and try again."); }
}
init();
