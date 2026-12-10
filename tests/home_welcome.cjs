const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const js = fs.readFileSync(path.join(__dirname,"../index.js"),"utf8");

async function setup({profile,metadata,profileError=false,delay=false,allowed=true}={}) {
  const elements = Object.fromEntries(["signed-out-panel","signed-in-panel","welcome-user","account-title","account-description","home-auth-message","adminDashboardLink"].map(id=>[id,{hidden:false,style:{},textContent:""}]));
  let authChange, resolveProfile, scheduled=[], signedOut=false;
  const session = {user:{id:"example-id",email:"sample@example.test",user_metadata:metadata||{}}};
  const db = {auth:{getSession:async()=>({data:{session}}),onAuthStateChange(fn){authChange=fn;},signOut:async()=>{signedOut=true;authChange("SIGNED_OUT",null);return {error:null};}},
    rpc:async()=>({data:allowed,error:null}),
    from(table){return {select(){return this;},eq(){return this;},maybeSingle(){
      if(table==="profiles"){
        if(delay) return new Promise(resolve=>{resolveProfile=resolve;});
        return Promise.resolve({data:profile,error:profileError?new Error("Unavailable"):null});
      }
      return Promise.resolve({data:{user_id:session.user.id}});
    }}}
  };
  vm.runInNewContext(js,{window:{cineitSupabase:db},document:{getElementById:id=>elements[id]||null,querySelectorAll:()=>[],documentElement:{setAttribute(){}}},localStorage:{getItem:()=>null},setTimeout:fn=>scheduled.push(fn)});
  await Promise.resolve();
  await Promise.all(scheduled.splice(0).map(fn=>fn()));
  const work=scheduled.splice(0).map(fn=>fn());
  return {elements,authChange,work,resolveProfile,signedOut};
}

test("profile full name replaces email and editable metadata",async()=>{
  const {elements:e,work}=await setup({profile:{full_name:" Elias Asne "},metadata:{full_name:"Old name"}});
  await Promise.all(work);
  assert.equal(e["welcome-user"].textContent,"Welcome, Elias Asne!");
  assert.equal(e.adminDashboardLink.hidden,false);
});
test("missing profile uses name metadata or generic greeting, never email",async()=>{
  for(const options of [{profile:{full_name:" "},metadata:{full_name:"Marc Lopez"}},{profileError:true}]){
    const {elements:e,work}=await setup(options);
    await Promise.all(work);
    assert.equal(e["welcome-user"].textContent, options.metadata?"Welcome, Marc Lopez!":"Welcome, CineIT member!");
  }
});
test("a stale profile response cannot restore a signed-out greeting",async()=>{
  const {elements:e,authChange,work,resolveProfile}=await setup({delay:true});
  authChange("SIGNED_OUT",null);
  resolveProfile({data:{full_name:"Elias Asne"}});
  await Promise.all(work);
  assert.equal(e["welcome-user"].textContent,"");
  assert.equal(e.adminDashboardLink.hidden,true);
});


test("pending admin session is signed out without showing the dashboard",async()=>{
  const {elements:e,work,signedOut}=await setup({allowed:false});
  await Promise.all(work);
  assert.equal(signedOut,true);
  assert.equal(e["signed-in-panel"].hidden,true);
  assert.equal(e.adminDashboardLink.hidden,true);
  assert.match(e["home-auth-message"].textContent,/blocked until approval/);
});
