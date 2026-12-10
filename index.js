// CineIT homepage: theme, carousel, and Supabase session display.
const themeToggle = document.getElementById("themeToggle");
let currentTheme = localStorage.getItem("cineit-theme") || "dark";
function applyTheme() {
  document.documentElement.setAttribute("data-theme", currentTheme);
  if (themeToggle) themeToggle.textContent = currentTheme === "dark" ? "☀️ Light Mode" : "🌙 Dark Mode";
}
applyTheme();
themeToggle?.addEventListener("click", () => {
  currentTheme = currentTheme === "dark" ? "light" : "dark";
  localStorage.setItem("cineit-theme", currentTheme);
  applyTheme();
});

// Carousel
const track = document.getElementById("track");
const slides = document.querySelectorAll(".carousel-slide");
const prevBtn = document.getElementById("prevBtn");
const nextBtn = document.getElementById("nextBtn");
const dots = document.querySelectorAll(".dot");
const carousel = document.getElementById("carousel");
let currentIndex = 0;
let autoPlayInterval;
function updateCarousel() {
  if (!track || !slides.length) return;
  track.style.transform = `translateX(-${currentIndex * 100}%)`;
  dots.forEach((dot, index) => dot.classList.toggle("active", index === currentIndex));
}
function nextSlide() { currentIndex = (currentIndex + 1) % slides.length; updateCarousel(); }
function prevSlide() { currentIndex = (currentIndex - 1 + slides.length) % slides.length; updateCarousel(); }
nextBtn?.addEventListener("click", nextSlide);
prevBtn?.addEventListener("click", prevSlide);
dots.forEach(dot => dot.addEventListener("click", () => {
  currentIndex = Number(dot.dataset.index) || 0;
  updateCarousel();
}));
function startAutoPlay() {
  if (autoPlayInterval || slides.length < 2) return;
  autoPlayInterval = setInterval(nextSlide, 4000);
}
function stopAutoPlay() { clearInterval(autoPlayInterval); autoPlayInterval = null; }
carousel?.addEventListener("mouseenter", stopAutoPlay);
carousel?.addEventListener("mouseleave", startAutoPlay);
startAutoPlay();

// Supabase authentication state
const supabaseClient = window.cineitSupabase;
const signedOutPanel = document.getElementById("signed-out-panel");
const signedInPanel = document.getElementById("signed-in-panel");
const welcomeUser = document.getElementById("welcome-user");
const accountTitle = document.getElementById("account-title");
const accountDescription = document.getElementById("account-description");
const homeAuthMessage = document.getElementById("home-auth-message");
let accountRevision = 0;
let accessRevision = 0;
function updateAccountUI(session) {
  const revision = ++accountRevision;
  for (const id of ["loginNavLink", "loginNavSeparator"]) {
    const element = document.getElementById(id);
    if (element) element.style.display = session?.user ? "none" : "";
  }
  const adminLink = document.getElementById("adminDashboardLink");
  if (adminLink) { adminLink.hidden = true; adminLink.style.display = "none"; }
  if (!signedOutPanel || !signedInPanel) return;
  const user = session?.user;
  signedOutPanel.hidden = Boolean(user);
  signedInPanel.hidden = !user;
  if (user) {
    // The stored profile is authoritative for display; admin membership is checked separately.
    const metadataName = typeof user.user_metadata?.full_name === "string"
      ? user.user_metadata.full_name.trim() : "";
    if (welcomeUser) welcomeUser.textContent = `Welcome, ${metadataName || "CineIT member"}!`;
    // Defer database requests outside Supabase's auth-state callback.
    if (welcomeUser && supabaseClient) setTimeout(async () => {
      if (revision !== accountRevision) return;
      try {
        const { data, error } = await supabaseClient.from("profiles")
          .select("full_name").eq("id", user.id).maybeSingle();
        const profileName = typeof data?.full_name === "string" ? data.full_name.trim() : "";
        if (revision === accountRevision && !error && profileName) {
          welcomeUser.textContent = `Welcome, ${profileName}!`;
        }
      } catch (_) { /* Retain the name or generic greeting if the profile lookup fails. */ }
    }, 0);
    if (adminLink && supabaseClient) setTimeout(async () => {
      try {
        const { data, error } = await supabaseClient.from("admin_members")
          .select("user_id").eq("user_id", user.id).maybeSingle();
        if (revision === accountRevision && !error && data) {
          adminLink.hidden = false;
          adminLink.style.display = "block";
        }
      } catch (_) { /* A failed access check must not reveal the link. */ }
    }, 0);
    if (accountTitle) accountTitle.textContent = "You're signed in";
    if (accountDescription) accountDescription.textContent = "Your CineIT account is ready.";
  } else {
    if (welcomeUser) welcomeUser.textContent = "";
    if (accountTitle) accountTitle.textContent = "Account Access";
    if (accountDescription) accountDescription.textContent = "Sign in or create an account to manage your CineIT experience.";
  }
}
function checkAccountUI(session) {
  const revision = ++accessRevision;
  if (!session?.user) { updateAccountUI(null); return; }
  // Never display a signed-in state before the server verifies the session.
  updateAccountUI(null);
  setTimeout(async () => {
    try {
      const {data,error} = await supabaseClient.rpc("account_access_allowed");
      if (revision !== accessRevision) return;
      if (error) throw error;
      if (data !== true) {
        if (homeAuthMessage) homeAuthMessage.textContent = "Admin account access is blocked until approval. If approved, please sign in again.";
        await supabaseClient.auth.signOut({scope:"local"});
        return;
      }
      updateAccountUI(session);
    } catch {
      if (revision === accessRevision && homeAuthMessage) homeAuthMessage.textContent = "Unable to verify account access. Please sign in again.";
    }
  },0);
}
if (supabaseClient) {
  supabaseClient.auth.getSession().then(({ data, error }) => {
    if (error && homeAuthMessage) homeAuthMessage.textContent = error.message;
    checkAccountUI(data?.session);
  });
  supabaseClient.auth.onAuthStateChange((_event, session) => checkAccountUI(session));
  document.getElementById("logoutButton")?.addEventListener("click", async () => {
    if (homeAuthMessage) homeAuthMessage.textContent = "Signing out...";
    const { error } = await supabaseClient.auth.signOut();
    if (homeAuthMessage) homeAuthMessage.textContent = error ? error.message : "You have signed out.";
  });
} else if (homeAuthMessage) {
  homeAuthMessage.textContent = "Authentication configuration could not be loaded.";
}
