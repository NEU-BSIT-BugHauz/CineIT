// Build messages exclusively from verified Supabase hook data.
const SITE = "https://neu-bsit-bughauz.github.io/CineIT/";
const descriptions = {
  signup: ["Confirm your CineIT account", "Confirm your email address to finish creating your CineIT account."],
  invite: ["You're invited to CineIT", "Accept your invitation to CineIT."],
  magiclink: ["Sign in to CineIT", "Use this one-time link to sign in."],
  email: ["Sign in to CineIT", "Use this one-time link to sign in."],
  recovery: ["Reset your CineIT password", "Use this one-time link to recover your account."],
  email_change: ["Confirm your CineIT email change", "Confirm your requested email address change."],
  reauthentication: ["CineIT security code", "Enter this code only in CineIT to verify your identity."],
};
const notifications = {
  password_changed_notification: "Your password was changed.",
  email_changed_notification: "Your email address was changed.",
  phone_changed_notification: "Your phone number was changed.",
  identity_linked_notification: "A sign-in identity was connected to your account.",
  identity_unlinked_notification: "A sign-in identity was removed from your account.",
  mfa_factor_enrolled_notification: "A verification factor was added to your account.",
  mfa_factor_unenrolled_notification: "A verification factor was removed from your account.",
};
function safeRedirect(value) {
  try {
    const url = new URL(value);
    const site = new URL(SITE);
    if (url.origin === site.origin && url.pathname.startsWith(site.pathname)
      && !url.username && !url.password) return url.href;
  } catch { /* Use production fallback. */ }
  return SITE + "index.html";
}
function address(value) {
  if (typeof value !== "string" || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value)) throw new Error("Invalid email recipient");
  return value;
}
export function buildMessages(payload, projectUrl) {
  const user = payload?.user, data = payload?.email_data;
  if (!user || !data) throw new Error("Invalid hook payload");
  const type = data.email_action_type;
  if (Object.hasOwn(notifications, type)) {
    return [{to_email:address(user.email),subject:"CineIT account security notice",message:notifications[type],action_url:"",code:""}];
  }
  if (!Object.hasOwn(descriptions,type)) throw new Error("Unsupported email action");
  const [subject,message] = descriptions[type];
  const redirect = safeRedirect(data.redirect_to);
  const link = (email,hash) => {
    if (typeof hash !== "string" || !hash || hash.length > 512) throw new Error("Missing verification token");
    const url = new URL("/auth/v1/verify",projectUrl);
    url.searchParams.set("token",hash);
    url.searchParams.set("type",type);
    url.searchParams.set("redirect_to",redirect);
    return {to_email:address(email),subject,message,action_url:url.href,code:""};
  };
  if(type==="reauthentication") {
    if(typeof data.token!=="string" || !/^\d{6,10}$/.test(data.token)) throw new Error("Invalid verification code");
    return [{to_email:address(user.email),subject,message,action_url:"",code:data.token}];
  }
  if(type==="email_change") {
    const next = address(user.new_email);
    if(data.token_hash_new && data.token_hash) {
      return [link(user.email,data.token_hash_new),link(next,data.token_hash)];
    }
    return [link(next,data.token_hash)];
  }
  return [link(user.email,data.token_hash)];
}
