import {test} from "node:test";
import assert from "node:assert/strict";
import {buildMessages} from "../supabase/functions/auth-email/messages.mjs";
const project="https://example.supabase.co";
const payload=(type,extra={})=>({user:{email:"customer@example.test",new_email:"new@example.test"},email_data:{email_action_type:type,token_hash:"signup-hash",redirect_to:"https://neu-bsit-bughauz.github.io/CineIT/index.html",...extra}});
test("signup sends to actual customer and encodes genuine verification link",()=>{
 const [m]=buildMessages(payload("signup"),project);
 assert.equal(m.to_email,"customer@example.test");
 const url=new URL(m.action_url);
 assert.equal(url.origin,project);assert.equal(url.pathname,"/auth/v1/verify");
 assert.equal(url.searchParams.get("token"),"signup-hash");assert.equal(url.searchParams.get("type"),"signup");
 assert.equal(url.searchParams.get("redirect_to"),"https://neu-bsit-bughauz.github.io/CineIT/index.html");
});
test("redirects outside project are rejected to safe fallback",()=>{
 const [m]=buildMessages(payload("recovery",{redirect_to:"https://malicious.example/" }),project);
 assert.equal(new URL(m.action_url).searchParams.get("redirect_to"),"https://neu-bsit-bughauz.github.io/CineIT/index.html");
});
test("secure change maps both recipients to correct hashes",()=>{
 const messages=buildMessages(payload("email_change",{token_hash:"new-address-hash",token_hash_new:"current-address-hash"}),project);
 assert.equal(messages[0].to_email,"customer@example.test");assert.equal(new URL(messages[0].action_url).searchParams.get("token"),"current-address-hash");
 assert.equal(messages[1].to_email,"new@example.test");assert.equal(new URL(messages[1].action_url).searchParams.get("token"),"new-address-hash");
});
test("reauth uses only code and security notification uses neither token nor link",()=>{
 let [m]=buildMessages(payload("reauthentication",{token:"123456"}),project);
 assert.equal(m.code,"123456");assert.equal(m.action_url,"");
 [m]=buildMessages(payload("password_changed_notification"),project);
 assert.equal(m.code,"");assert.equal(m.action_url,"");
});
test("invalid recipients/action/token fail closed",()=>{
 assert.throws(()=>buildMessages(payload("unknown"),project));
 assert.throws(()=>buildMessages(payload("signup",{token_hash:""}),project));
 const invalid=payload("signup");invalid.user.email="user@example.test,other@example.test";
 assert.throws(()=>buildMessages(invalid,project));
});
