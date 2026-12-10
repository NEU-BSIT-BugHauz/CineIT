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
let generation = 0, reviewerAuthorized = false, reviewLoad = 0;
let activeView = "dashboard";
const designatedReviewer = "elias.asne@neu.edu.ph";
const loginPrompt = "Sign in with an approved CineIT administrator account.";
function resetWorkspace() {
  generation++;
  reviewerAuthorized = false;
  window.cineitAdminRecords.hide();
  show("workspace", false);
  show("review-navigation", false);
  show("reviewer", false);
  $("requests").replaceChildren();
  $("admin-user").textContent = "";
  $("review-refresh").disabled = false;
  $("review-status").textContent = "";
  $("review-page").textContent = "";
  show("portal-notice", false);
  show("gate");
}
function wantsApprovals() {
  return new URLSearchParams(location.search).get("view") === "approvals";
}
function selectView(view, updateUrl = true) {
  activeView = view === "approvals" && reviewerAuthorized ? "approvals" : "dashboard";
  const approvals = activeView === "approvals";
  show("dashboard-panel", !approvals);
  show("reviewer", approvals);
  for (const [id, active] of [["tab-dashboard", !approvals], ["tab-approvals", approvals]]) {
    $(id).classList.toggle("active", active);
    $(id).setAttribute("aria-pressed", String(active));
  }
  if (updateUrl) {
    const url = new URL(location.href);
    if (approvals) url.searchParams.set("view", "approvals");
    else url.searchParams.delete("view");
    history.replaceState(null, "", url);
  }
  if (approvals) loadReviews();
}
$("tab-dashboard").onclick = () => selectView("dashboard");
$("tab-approvals").onclick = () => { if (reviewerAuthorized) selectView("approvals"); };

const pageSize = 20;
function authTab(register) {
  show("admin-login", !register); show("admin-register", register);
  $("login-tab").setAttribute("aria-pressed", String(!register));
  $("register-tab").setAttribute("aria-pressed", String(register));
}
$("login-tab").onclick = () => authTab(false);
$("register-tab").onclick = () => authTab(true);
function signedOut(text) {
  resetWorkspace();
  show("admin-auth"); show("portal-signout", false);
  message(text); authTab(false);
}
async function signOut() {
  resetWorkspace();
  show("admin-auth", false);
  message("Signing out…");
  const {error} = await db.auth.signOut({scope:"local"});
  if (error) { message("Unable to sign out. Please try again."); show("portal-signout"); return; }
  signedOut(loginPrompt);
}
$("portal-signout").onclick = signOut;
$("logout").onclick = signOut;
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
  if (!reviewerAuthorized || activeView !== "approvals") return;
  const epoch = generation, load = ++reviewLoad;
  const current = () => reviewerAuthorized && generation === epoch && load === reviewLoad;
  $("review-refresh").disabled = true;
  $("review-status").textContent = "Loading…";
  try {
    const {data,error,count} = await db.from("admin_requests")
      .select("id,email,status,created_at,notification_status",{count:"exact"})
      .order("created_at",{ascending:false}).order("id").range(page*pageSize,(page+1)*pageSize-1);
    if (!current()) return;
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
          if (!current()) return;
          if (!confirm(`${button.textContent} admin access for ${record.email}? Confirm the applicant’s identity independently before approving.`)) return;
          if (!current()) return;
          action.querySelectorAll("button").forEach(b => b.disabled = true);
          const {error} = await db.rpc("review_admin_request",{request_id:record.id,decision});
          if (!current()) return;
          if(error) { $("review-status").textContent = error.message; action.querySelectorAll("button").forEach(b=>b.disabled=false); }
          else await loadReviews();
        };
        action.append(button);
      }
      if(record.status === "pending" && record.notification_status !== "sent") {
        const retry = document.createElement("button");
        retry.type="button";retry.className="theme-toggle";retry.textContent="Retry email";
        retry.onclick=async()=>{
          if (!current()) return;
          action.querySelectorAll("button").forEach(b=>b.disabled=true);
          try {
            const {data,error}=await db.functions.invoke("admin-request",{body:{request_id:record.id}});
            if (!current()) return;
            if(error) throw error;
            await loadReviews();
            if (!reviewerAuthorized || generation !== epoch) return;
            $("review-status").textContent=data.notification==="sent"?"EmailJS accepted the notification. Check your inbox.":
              data.notification==="waiting"?"Retry is limited to once every two minutes.":
              data.notification==="unconfigured"?"Email service is not configured.":"Email delivery failed or retry limit reached. Review the request here.";
          } catch { if (!current()) return; $("review-status").textContent="Could not retry notification.";action.querySelectorAll("button").forEach(b=>b.disabled=false); }
        };
        action.append(retry);
      }
      body.append(row);
    }
    $("review-status").textContent = count ? `${count} applications` : "No applications yet.";
    $("review-page").textContent = `Page ${page+1}`;
    $("review-prev").disabled = page===0; $("review-next").disabled = (page+1)*pageSize>=count;
  } catch { if (current()) $("review-status").textContent = "Unable to load requests."; }
  finally { if (current()) $("review-refresh").disabled = false; }
}
$("review-refresh").onclick = () => loadReviews();
$("review-prev").onclick = () => { if(page>0) {page--; loadReviews();} };
$("review-next").onclick = () => {page++; loadReviews();};
async function init() {
  resetWorkspace();
  const check = generation;
  show("admin-auth", false); show("portal-signout", false);
  message("Checking your account…");
  try {
    if (!db) throw new Error("Authentication unavailable");
    const {data,error} = await db.auth.getUser();
    if (generation !== check) return;
    if (error || !data?.user) { signedOut(loginPrompt); return; }
    const user = data.user;
    const {data:allowed,error:accessError} = await db.rpc("account_access_allowed");
    if (generation !== check) return;
    if (accessError) throw accessError;
    if (allowed !== true) {
      await db.auth.signOut({scope:"local"});
      signedOut("This account cannot sign in until admin approval. If approved, sign in again.");
      return;
    }
    const {data:member,error:memberError} = await db.from("admin_members").select("user_id").eq("user_id",user.id).maybeSingle();
    if (generation !== check) return;
    if (memberError) throw memberError;
    if (!member) {
      show("portal-signout");
      message("Customer accounts cannot access the admin portal. Sign out to use a separate administrator account.");
      return;
    }
    const {data:reviewer,error:reviewerError} = await db.rpc("is_admin_reviewer");
    if (generation !== check) return;
    reviewerAuthorized = !reviewerError && reviewer === true && user.email?.toLowerCase() === designatedReviewer;
    show("review-navigation", reviewerAuthorized);
    $("admin-user").textContent = "Signed in as " + user.email;
    if (wantsApprovals() && !reviewerAuthorized) {
      $("portal-notice").textContent = "Admin applications are restricted to the designated reviewer. Sign out to switch accounts.";
      show("portal-notice");
    }
    show("gate", false); show("workspace");
    page = 0;
    selectView(wantsApprovals() ? "approvals" : "dashboard", false);
    await window.cineitAdminRecords.show();
  } catch {
    if (generation !== check) return;
    resetWorkspace();
    show("portal-signout", true);
    message("Unable to check access. Please reload or sign out and try again.");
  }
}
$("refresh").onclick = init;
if (db) db.auth.onAuthStateChange(event => {
  if (event === "SIGNED_OUT") signedOut(loginPrompt);
});
init();
