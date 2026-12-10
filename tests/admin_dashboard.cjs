/* Run: node --test tests/admin_dashboard.cjs (no extra dependencies). */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const path = require("node:path");
const code = fs.readFileSync(path.join(__dirname,"../admin/admin.js"),"utf8");
const html = fs.readFileSync(path.join(__dirname,"../admin/index.html"),"utf8");
class Element {
  constructor(){this.children=[];this.hidden=false;this.value="";this.textContent="";this.disabled=false;this.handlers={};this.classList={toggle(){}};}
  addEventListener(event,fn){this.handlers[event]=fn;}
  append(el){this.children.push(el);}
  replaceChildren(...els){this.children=els;if(els[0]?.value)this.value=els[0].value;}
  setAttribute(){}
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function load(role){
  const elements=Object.fromEntries([...html.matchAll(/ id="([^"]+)"/g)].map(m=>[m[1],new Element()]));
  const document={getElementById:id=>elements[id],createElement:()=>new Element(),documentElement:{dataset:{}}};
  const user={id:"test",email:"sample@example.test"};
  const profile={id:"test",full_name:"Sample Customer",email:user.email,created_at:"2026-12-10T00:00:00Z"};
  const booking={id:"11111111-1111-4111-8111-111111111111",created_at:profile.created_at,movie_title:"Example Movie",cinema:"SM Mall of Asia",format:"2D Standard",screening_date:"2026-12-10",showtime:"2:15 PM",seats:["A1"],payment_method:"Cinema Counter",total_amount:345,profiles:profile};
  let authCallback, rowsRequested=0;
  const client={auth:{getUser:async()=>({data:{user:role==="guest"?null:user}}),onAuthStateChange(fn){authCallback=fn},signOut:async()=>({})},
    from(table){let head=false,filtered=false;const q={
      select(_f,o){head=!!o?.head;return q},eq(){return q},maybeSingle:async()=>({data:role==="admin"?{user_id:user.id}:null}),gte(){return q},
      ilike(){filtered=true;return q},order(){return q},range(){rowsRequested++;return q},
      then(resolve){const list=table==="profiles"?[profile]:[booking];resolve({data:head?null:filtered?[]:list,count:filtered?0:table==="profiles"?1:26});}
    };return q;}
  };
  client.rpc = async name => ({data: name === "account_access_allowed"});
  const context = vm.createContext({URLSearchParams,location:{search:""},window:{cineitSupabase:client},document,localStorage:{getItem:()=>null,setItem(){}},Option:class{constructor(label,value){this.textContent=label;this.value=value;}},Intl,Date});
  vm.runInContext(code,context);
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../admin/requests.js"),"utf8"),context);
  await tick();await tick();
  return {elements,document,authCallback,rowsRequested:()=>rowsRequested};
}
test("guest and customer cannot access dashboard data",async()=>{
 for(const role of ["guest","customer"]){
  const {elements:e,rowsRequested}=await load(role);
  assert.equal(e.workspace.hidden,true);
  assert.match(e.message.textContent,role==="guest"?/Sign in/:/Customer accounts cannot access/);
  assert.equal(rowsRequested(),0);
 }
});
test("admin sees counts, booking rows, pagination, customer search and shared theme",async()=>{
 const {elements:e,document,authCallback}=await load("admin");
 assert.equal(e.workspace.hidden,false);
 assert.equal(e.bookings.textContent,"26");
 assert.equal(e["record-body"].children[0].children[1].textContent,"Example Movie / SM Mall of Asia / 2D Standard");
 assert.equal(e.next.disabled,false);
 e.next.handlers.click();await tick();
 assert.match(e["page-label"].textContent,/26/);
 e["tab-customers"].handlers.click();await tick();
 assert.equal(e["record-body"].children[0].children[0].textContent,"Sample Customer");
 e.search.value="absent";e["search-form"].handlers.submit({preventDefault(){}});await tick();
 assert.equal(e["record-status"].textContent,"No matching records.");
 e.clear.handlers.click();await tick();
 assert.equal(e["record-body"].children.length,1);
 e.themeToggle.onclick();assert.equal(document.documentElement.dataset.theme,"light");
 authCallback("SIGNED_OUT");
 assert.equal(e.workspace.hidden,true);
 assert.equal(e["record-body"].children.length,0);
});
