const {test} = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const source = fs.readFileSync(path.join(__dirname,"../admin/requests.js"),"utf8");

async function setup({existingUser=null,member=false,banned=false}={}) {
  const html = fs.readFileSync(path.join(__dirname,"../admin/index.html"),"utf8");
  const ids = Array.from(html.matchAll(/ id="([^"]+)"/g), match => match[1]);
  const submitButton={disabled:false};
  const elements=Object.fromEntries(ids.map(id=>[id,{hidden:true,value:"",textContent:"",replaceChildren(){},classList:{toggle(){}},setAttribute(){},querySelector(){return submitButton;},reset(){}}]));
  const calls={sharedSessions:0,isolatedSignouts:0,register:0,isolatedSignins:0};
  let currentUser=existingUser;
  const query=()=>({select(){return this;},eq(){return this;},maybeSingle:async()=>({data:member?{user_id:"u"}:null,error:null})});
  const db = {
    auth:{onAuthStateChange(){},getUser:async()=>({data:{user:currentUser}}),setSession:async()=>{calls.sharedSessions++;currentUser={id:"u",email:"admin@example.test"};return {error:null};},signOut:async()=>({error:null})},
    rpc:async name=>({data:name==="account_access_allowed",error:null}),
    from:query,
    functions:{invoke:async(name,{body})=>{assert.equal(name,"admin-request");assert.equal(body.action,"register");calls.register++;return {data:{status:"pending",notification:"sent"}};}}
  };
  const isolated={auth:{signInWithPassword:async()=>{calls.isolatedSignins++;return banned?{error:{code:"user_banned"}}:{data:{user:{id:"u"},session:{access_token:"access",refresh_token:"refresh"}},error:null};},signOut:async()=>{calls.isolatedSignouts++;return {};}},
    from:query,rpc:async()=>({data:true,error:null})};
  vm.runInNewContext(source,{URLSearchParams,location:{search:""},window:{cineitAdminRecords:{show(){},hide(){}},cineitSupabase:db,cineitCreateIsolatedAuth:()=>isolated},document:{getElementById:id=>elements[id],documentElement:{dataset:{}}},localStorage:{getItem:()=>null}});
  await new Promise(resolve=>setImmediate(resolve));
  return {elements,calls,submit:id=>elements[id].onsubmit({preventDefault(){},currentTarget:elements[id]})};
}

test("customer homepage has no request admin link",()=>{
  const home=fs.readFileSync(path.join(__dirname,"../index.html"),"utf8");
  assert.doesNotMatch(home,/admin\/requests\.html|Request \/ Review Admin Access/);
});

test("existing customer cannot use the admin registration form",async()=>{
  const {elements:e}=await setup({existingUser:{id:"u",email:"customer@example.test"}});
  assert.equal(e["admin-auth"].hidden,true);
  assert.equal(e.workspace.hidden,true);
  assert.match(e.message.textContent,/Customer accounts cannot access/);
});

test("admin registration submits without installing a sign-in session",async()=>{
  const {elements:e,calls,submit}=await setup();
  await submit("admin-register");
  assert.equal(calls.register,1);
  assert.equal(calls.sharedSessions,0);
  assert.equal(calls.isolatedSignins,0);
  assert.match(e.message.textContent,/cannot sign in until/);
});

test("customer credentials at the admin login never enter shared session",async()=>{
  const {elements:e,calls,submit}=await setup();
  await submit("admin-login");
  assert.equal(calls.sharedSessions,0);
  assert.equal(calls.isolatedSignouts,1);
  assert.match(e.message.textContent,/Only approved admin/);
});

test("pending admin credentials are blocked before session installation",async()=>{
  const {elements:e,calls,submit}=await setup({banned:true});
  await submit("admin-login");
  assert.equal(calls.sharedSessions,0);
  assert.match(e.message.textContent,/blocked until/);
});

test("approved admin can sign in and reach dashboard",async()=>{
  const {elements:e,calls,submit}=await setup({member:true});
  await submit("admin-login");
  assert.equal(calls.sharedSessions,1);
  assert.equal(e.workspace.hidden,false);
  assert.equal(calls.isolatedSignouts,0);
});
