import {test} from "node:test";import assert from "node:assert/strict";import {classifyEmailError} from "../supabase/functions/admin-request/email-error.mjs";
test("known provider errors classify without echoing provider details",()=>{
 assert.equal(classifyEmailError(403,"API calls are disabled for non-browser applications"),"api_access");
 assert.equal(classifyEmailError(400,"The private key is invalid"),"credential");
 assert.equal(classifyEmailError(400,"The template ID is invalid"),"template");
 assert.equal(classifyEmailError(429,"too many requests"),"rate_limit");
 assert.equal(classifyEmailError(500,"arbitrary sensitive response"),"provider_error");
});