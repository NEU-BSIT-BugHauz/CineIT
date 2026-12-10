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
let page = 0;
const pageSize = 20;
function authTab(register) {
  show("admin-login", !register); show("admin-register", register);
  $("login-tab").setAttribute("aria-pressed", String(!register));
  $("register-tab").setAttribute("aria-pressed", String(register));
}
$("login-tab").onclick = () => authTab(false);
$("register-tab").onclick = () => authTab(true);
function signedOut(text) {
  show("admin-auth"); show("portal-signout", false);
  show("reviewer", false); show("dashboard", false);
  message(text); authTab(false);
}
$("portal-signout").onclick = async () => {
  const {error} = await db.auth.signOut({scope:"local"});
  if (error) { message("Unable to sign out. Please try again."); return; }
  signedOut("Sign in with an approved CineIT administrator account.");
};
$("admin-login").onsubmit = async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('button[type="submit"]');
  button.disabled = true; message("Checking admin credentials…");
  let isolated, transferred = false;
  try {
    isolated = window.cineitCreateIsolatedAuth();
    const {data,error} = await isolated.auth.signInWithPassword({
      email:$("admin-email").value.trim(),password:$("admin-password").value
    });
    if (error) throw error;
    const {data:allowed,error:gateError} = await isolated.rpc("account_access_allowed");
    const {data:member,error:memberError} = await isolated.from("admin_members").select("user_id").eq("user_id",data.user.id).maybeSingle();
    if (gateError || memberError || allowed !== true || !member) {
      message("Access denied. Only approved admin accounts may sign in here.");
      return;
    }
    const {error:sessionError} = await db.auth.setSession({
      access_token:data.session.access_token,refresh_token:data.session.refresh_token
    });
    if (sessionError) throw sessionError;
    transferred = true;
    await init();
  } catch (error) {
    message(error.code === "user_banned" || /user is banned/i.test(error.message || "")
      ? "Your admin account is blocked until the designated reviewer approves it."
      : "Admin sign-in failed. Check your credentials and approval status.");
  } finally {
    if (isolated && !transferred) try { await isolated.auth.signOut({scope:"local"}); } catch {}
    $("admin-password").value = ""; button.disabled = false;
  }
};
$("admin-register").onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  button.disabled = true; message("Submitting admin application…");
  try {
    const {data,error} = await db.functions.invoke("admin-request",{body:{
      action:"register",full_name:$("register-name").value.trim(),
      email:$("register-email").value.trim(),password:$("register-password").value
    }});
    if (error || data?.status !== "pending") throw new Error("Registration not confirmed");
    form.reset();
    signedOut("Admin application submitted. You cannot sign in until the designated reviewer approves it." +
      (data.notification === "sent" ? " The verification email was accepted for delivery." : " The reviewer can retry the verification email if needed."));
  } catch {
    message("Unable to confirm registration. Use a new email address or contact the designated reviewer.");
  } finally { $("register-password").value = ""; button.disabled = false; }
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
    if (error || !data?.user) {
      signedOut("Sign in with an approved CineIT administrator account.");
      return;
    }
    const user = data.user;
    const {data:allowed,error:accessError} = await db.rpc("account_access_allowed");
    if (accessError) throw accessError;
    if (allowed !== true) {
      await db.auth.signOut({scope:"local"});
      signedOut("This account cannot sign in until admin approval. If approved, sign in again.");
      return;
    }
    const {data:member,error:memberError} = await db.from("admin_members").select("user_id").eq("user_id",user.id).maybeSingle();
    if (memberError) throw memberError;
    show("admin-auth", false); show("portal-signout");
    if (!member) {
      show("reviewer",false); show("dashboard",false);
      message("Customer accounts cannot access the admin portal. Sign out to use a separate administrator account.");
      return;
    }
    const {data:reviewer,error:reviewerError} = await db.rpc("is_admin_reviewer");
    if (reviewerError) throw reviewerError;
    show("dashboard");
    $("portal-signout").textContent = "Sign out";
    if (reviewer) {
      message("Designated reviewer • " + user.email);
      show("reviewer"); await loadReviews();
    } else {
      message("Signed in with your approved admin account.");
      show("reviewer",false);
    }
  } catch { message("Unable to check access. Please reload and try again."); }
}
init();
