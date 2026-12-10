(() => {
"use strict";
const client = window.cineitSupabase;
const $ = id => document.getElementById(id);
const PAGE_SIZE = 25;
let tab = "bookings", page = 0, generation = 0, authorized = false;
let search = "", field = "movie_title";
const settings = {
  bookings: { table: "demo_bookings", fields: "id,created_at,movie_title,cinema,format,screening_date,showtime,seats,payment_method,total_amount,account_type,profiles(full_name,email)", options: [["movie_title","Movie"],["cinema","Cinema"],["payment_method","Payment method"],["account_type","Account type"]], headers: ["Reference","Movie / cinema","Screening","Seats","Account type","Account","Demo total","Payment method","Created"] },
  customers: { table: "profiles", fields: "id,full_name,email,created_at", options: [["full_name","Name"],["email","Email"]], headers: ["Name","Email","Joined"] }
};
const money = new Intl.NumberFormat("en-PH", { style: "currency", currency: "PHP" });
const timestamp = new Intl.DateTimeFormat("en-PH", { dateStyle:"medium", timeStyle:"short", timeZone:"Asia/Manila" });
function dateLabel(value) { return value ? timestamp.format(new Date(value)) : "—"; }
function hide() {
  authorized = false;
  generation++;
  $("record-body").replaceChildren();
  $("record-head").replaceChildren();
  ["accounts","bookings","today"].forEach(id => $(id).textContent = "—");
  $("record-status").textContent = "";
  $("page-label").textContent = "";
}
function manilaStart() {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone:"Asia/Manila",year:"numeric",month:"2-digit",day:"2-digit" }).formatToParts(new Date());
  const get = t => parts.find(p => p.type === t).value;
  return get("year") + "-" + get("month") + "-" + get("day") + "T00:00:00+08:00";
}
async function loadCounts() {
  const token = generation;
  const keys = ["accounts","bookings","today"];
  keys.forEach(k => $(k).textContent = "—");
  const results = await Promise.all([
    client.from("profiles").select("id",{count:"exact",head:true}),
    client.from("demo_bookings").select("id",{count:"exact",head:true}),
    client.from("demo_bookings").select("id",{count:"exact",head:true}).gte("created_at",manilaStart())
  ]);
  if (!authorized || generation !== token) return;
  results.forEach((r,i) => $(keys[i]).textContent = r.error ? "Unavailable" : (r.count ?? 0).toLocaleString());
}
function cell(row, value) {
  const td = document.createElement("td");
  td.textContent = value == null ? "—" : String(value);
  row.append(td);
}
function resetFields() {
  $("search-field").replaceChildren(...settings[tab].options.map(([value,label]) => new Option(label,value)));
  $("search").value = ""; search = ""; field = settings[tab].options[0][0]; page = 0;
  $("tab-bookings").classList.toggle("active",tab === "bookings");
  $("tab-customers").classList.toggle("active",tab === "customers");
  $("tab-bookings").setAttribute("aria-pressed",String(tab === "bookings"));
  $("tab-customers").setAttribute("aria-pressed",String(tab === "customers"));
}
let request = 0;
async function loadRows() {
  if (!authorized) return;
  const token = ++request, sessionToken = generation, config = settings[tab];
  const isBooking = tab === "bookings";
  $("prev").disabled = $("next").disabled = true;
  $("page-label").textContent = "";
  $("record-body").replaceChildren();
  const tr = document.createElement("tr");
  config.headers.forEach(label => { const th = document.createElement("th"); th.scope = "col"; th.textContent = label; tr.append(th); });
  $("record-head").replaceChildren(tr);
  $("record-status").textContent = "Loading records…";
  let query = client.from(config.table).select(config.fields,{count:"exact"});
  if (search) query = query.ilike(field, "%" + search.replace(/[\\%_]/g, c => "\\"+c) + "%");
  const result = await query.order("created_at",{ascending:false}).order("id",{ascending:false}).range(page*PAGE_SIZE,(page+1)*PAGE_SIZE-1);
  if (!authorized || token !== request || sessionToken !== generation) return;
  if (result.error) { $("record-status").textContent = "Could not load records. Refresh to try again."; return; }
  const rows = result.data || [], count = result.count || 0;
  for (const record of rows) {
    const row = document.createElement("tr");
    if (isBooking) {
      const profile = record.profiles;
      ["CINE-"+record.id.toUpperCase(), record.movie_title+" / "+record.cinema+" / "+record.format, record.screening_date+" • "+record.showtime, record.seats.join(", "), record.account_type, record.account_type === "Guest" ? "Guest" : profile ? profile.full_name+" ("+profile.email+")" : "Account unavailable",money.format(record.total_amount),record.payment_method+" (demo)",dateLabel(record.created_at)].forEach(v => cell(row,v));
    } else [record.full_name,record.email,dateLabel(record.created_at)].forEach(v => cell(row,v));
    $("record-body").append(row);
  }
  $("record-status").textContent = count ? count.toLocaleString()+" matching records" : "No matching records.";
  $("page-label").textContent = count ? (page*PAGE_SIZE+1)+"–"+(page*PAGE_SIZE+rows.length)+" of "+count : "0 records";
  $("prev").disabled = page === 0;
  $("next").disabled = (page+1)*PAGE_SIZE >= count;
}
async function show() {
  hide();
  authorized = true;
  resetFields();
  await Promise.all([loadCounts(),loadRows()]);
}
async function refresh() {
  if (!authorized) return;
  await Promise.all([loadCounts(),loadRows()]);
}
function selectTab(next) { tab = next; resetFields(); loadRows(); }
$("tab-bookings").addEventListener("click",()=>selectTab("bookings"));
$("tab-customers").addEventListener("click",()=>selectTab("customers"));
$("search-form").addEventListener("submit",e=>{e.preventDefault(); search=$("search").value.trim();field=$("search-field").value;page=0;loadRows();});
$("clear").addEventListener("click",()=>{resetFields();loadRows();});
$("prev").addEventListener("click",()=>{if(page>0){page--;loadRows();}});
$("next").addEventListener("click",()=>{page++;loadRows();});
window.cineitAdminRecords = { show, hide, refresh };
resetFields();
})();
