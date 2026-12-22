import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import * as auth from '../src/lib/github-auth.mjs';
import * as legacy from '../src/lib/invite.mjs';
import { storageKey } from '../src/scripts/storage-key.mjs';
const config=auth.authConfiguration({SIDEWORK_ORIGIN:'https://sidework.example',GITHUB_CLIENT_ID:'test',GITHUB_CLIENT_SECRET:'test',SIDEWORK_SESSION_SECRET:'x'.repeat(64),GCP_PROJECT_ID:'test-project',GCP_PROJECT_NUMBER:'123',GCP_SERVICE_ACCOUNT_EMAIL:'test@test-project.iam.gserviceaccount.com',GCP_WORKLOAD_IDENTITY_POOL_ID:'test-pool',GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID:'test-provider'});
const oldConfig=legacy.configuration({SIDEWORK_SESSION_SECRET:config.secret,SIDEWORK_INVITE_HASHES:legacy.hashCode('test')});
function load(file, exported, dependencies) {
  const code=stripTypeScriptTypes(readFileSync(new URL(file,import.meta.url),'utf8')).replace(/^import .*;$/gm,'').replace(new RegExp(`export const ${exported}\\s*=`),'return');
  return new Function(...Object.keys(dependencies),code)(...Object.values(dependencies));
}
function context(path, values={}) {
  const written=new Map(), url=new URL(path,config.origin);
  return {url,request:new Request(url),locals:{},cookies:{get:name=>values[name] ? {value:values[name]} : undefined,set:(name,value,options)=>written.set(name,{value,options}),delete:name=>written.set(name,null)},written,redirect:(location,status)=>new Response(null,{status,headers:{Location:location}})};
}
test('waiting accounts cannot enter private routes even with a legacy cookie; account deletion and DB failure fail closed',async()=>{
  const values={[auth.ACCOUNT_COOKIE]:auth.createAccountSession('123',config),[legacy.COOKIE_NAME]:legacy.createSession(oldConfig.hashes[0],oldConfig)};
  let record={github_id:'123',status:'waiting'};
  let fail=false;
  const middleware=load('../src/middleware.ts','onRequest',{defineMiddleware:fn=>fn,...legacy,...auth,configuration:()=>oldConfig,authConfiguration:()=>config,accountStore:()=>({find:async()=>{if(fail)throw Error('offline');return record;}})});
  const run=async(path,cookies=values)=>middleware(context(path,cookies),async()=>new Response('page'));
  for(const path of ['/','/friends/','/settings/','/contributions/drafts/','/api/agent-token']) {
    const response=await run(path);assert.equal(response.status,303,path);assert.equal(response.headers.get('location'),'/waiting/');
  }
  for(const path of ['/waiting/','/mager/','/projects/cantalo/','/contributions/uber-direct-sdk/','/@builder/','/api/account/updates']) assert.equal((await run(path)).status,200,path);
  const waitingDrafts=await run('/api/account/drafts');assert.equal(waitingDrafts.status,403);assert.match(waitingDrafts.headers.get('content-type'),/application\/json/);assert.equal(waitingDrafts.headers.has('location'),false);
  const anonymousDrafts=await run('/api/account/drafts',{});assert.equal(anonymousDrafts.status,401);assert.match((await anonymousDrafts.json()).error,/Sign in/);
  const legacyDrafts=await run('/api/account/drafts',{[legacy.COOKIE_NAME]:values[legacy.COOKIE_NAME]});assert.equal(legacyDrafts.status,401);
  record={...record,status:'approved'};assert.equal((await run('/friends/')).status,200);
  assert.equal((await run('/api/account/drafts')).status,200);
  record=null;assert.equal((await run('/friends/')).headers.get('location'),'/signup/');
  fail=true;assert.equal((await run('/friends/')).status,503);assert.equal((await run('/api/signout')).status,200);
  const unavailableDrafts=await run('/api/account/drafts');assert.equal(unavailableDrafts.status,503);assert.match(unavailableDrafts.headers.get('content-type'),/application\/json/);
  assert.equal((await run('/mager/')).status,200);
  assert.equal((await run('/api/mcp',{})).status,200); // MCP has separate bearer authorization.
  assert.equal((await run('/friends/',{})).headers.get('location'),'/signup/');
});
test('only exact showcase GET and HEAD URLs are public, and public pages ignore account cookies', async () => {
  const middleware = load('../src/middleware.ts', 'onRequest', {
    defineMiddleware: fn => fn, ...legacy, ...auth, configuration: () => oldConfig, authConfiguration: () => config,
    accountStore: () => { throw new Error('Public showcase should not look up visitor credentials.'); },
  });
  const slug = 'a'.repeat(32);
  for (const method of ['GET', 'HEAD']) {
    const ctx = context(`/showcase/${slug}/`, { [auth.ACCOUNT_COOKIE]: auth.createAccountSession('123', config) });
    ctx.request = new Request(ctx.url, { method });
    const response = await middleware(ctx, async () => new Response('public'));
    assert.equal(response.status, 200);
    assert.equal(ctx.locals.account, null);
    assert.equal(ctx.locals.hasAccess, false);
  }
  for (const [path, method] of [['/showcase/', 'GET'], ['/showcase/save/', 'POST'], [`/showcase/${slug}/`, 'POST'], [`/showcase/${slug}/draft`, 'GET']]) {
    const ctx = context(path);
    ctx.request = new Request(ctx.url, { method });
    assert.equal((await middleware(ctx, async () => new Response('protected'))).headers.get('location'), '/signup/');
  }
  assert.equal((await middleware(context('/api/account/favorites'), async () => new Response('protected'))).status, 401);
});
test('OAuth callback saves a waiting account before issuing its separate HTTP-only cookie',async()=>{
  const start=auth.beginGithubLogin(config,true), state=new URL(start.url).searchParams.get('state');
  let saves=0;
  const callback=load('../src/pages/auth/github/callback.ts','GET',{...auth,authConfiguration:()=>config,githubIdentity:async()=>({githubId:'123',login:'test-user',email:'test@example.com'}),accountStore:()=>({save:async(identity,updates)=>{saves++;assert.equal(updates,true);return {github_id:identity.githubId,status:'waiting'};}})});
  const ctx=context(`/auth/github/callback/?code=test&state=${state}`,{[auth.OAUTH_COOKIE]:start.cookie});
  assert.equal((await callback(ctx)).headers.get('location'),'/waiting/');
  assert.equal(saves,1);assert.equal(ctx.written.get(auth.OAUTH_COOKIE),null);
  const session=ctx.written.get(auth.ACCOUNT_COOKIE);
  assert.equal(auth.readAccountSession(session.value,config).sub,'123');
  assert.equal(session.options.httpOnly,true);assert.equal(session.options.secure,true);
  assert.equal(ctx.written.has(legacy.COOKIE_NAME),false);
  const bad=context('/auth/github/callback/?code=test&state=wrong',{[auth.OAUTH_COOKIE]:start.cookie});
  assert.equal((await callback(bad)).headers.get('location'),'/signup/?error=expired');assert.equal(saves,1);
});
test('OAuth callback never issues a session when account storage fails',async()=>{
  const start=auth.beginGithubLogin(config),state=new URL(start.url).searchParams.get('state');
  const callback=load('../src/pages/auth/github/callback.ts','GET',{...auth,authConfiguration:()=>config,githubIdentity:async()=>({githubId:'123'}),accountStore:()=>({save:async()=>{throw Error('offline');}})});
  const ctx=context(`/auth/github/callback/?code=test&state=${state}`,{[auth.OAUTH_COOKIE]:start.cookie});
  assert.equal((await callback(ctx)).headers.get('location'),'/signup/?error=retry');
  assert.equal(ctx.written.has(auth.ACCOUNT_COOKIE),false);
});
test('OAuth start rejects cross-origin posts and does not run without service configuration',async()=>{
  const start=load('../src/pages/auth/github/index.ts','POST',{...auth,authConfiguration:()=>config});
  const ctx=context('/auth/github/');ctx.request=new Request(ctx.url,{method:'POST',headers:{origin:'https://other.example','content-type':'application/x-www-form-urlencoded'},body:'updates=on'});
  assert.equal((await start(ctx)).status,403);assert.equal(ctx.written.size,0);
  const unavailable=load('../src/pages/auth/github/index.ts','POST',{...auth,authConfiguration:()=>({...config,ready:false})});
  ctx.request=new Request(ctx.url,{method:'POST',headers:{origin:config.origin,'content-type':'application/x-www-form-urlencoded'},body:''});
  assert.equal((await unavailable(ctx)).headers.get('location'),'/signup/?error=unavailable');
});
test('GitHub accounts use separate browser workspace keys without overwriting the old workspace',()=>{
  const base='sidework-workbench-v1';
  assert.equal(storageKey(base,''),base);
  assert.equal(storageKey(base,'123'),`${base}:github:123`);
  assert.notEqual(storageKey(base,'123'),storageKey(base,'456'));
  assert.equal(storageKey(base,'@name'),base);
});

test('return visits renew valid account sessions only after a current account check',async()=>{
 const day=86400000;
 const token=auth.createAccountSession('123',config,Date.now()-16*day);
 let record={github_id:'123',status:'waiting'},fail=false;
 const middleware=load('../src/middleware.ts','onRequest',{defineMiddleware:fn=>fn,...legacy,...auth,configuration:()=>oldConfig,authConfiguration:()=>config,accountStore:()=>({find:async()=>{if(fail)throw Error('offline');return record;}})});
 const run=async(value=token)=>{const ctx=context('/waiting/',{[auth.ACCOUNT_COOKIE]:value});await middleware(ctx,async()=>new Response('page'));return ctx;};
 let ctx=await run();let renewed=ctx.written.get(auth.ACCOUNT_COOKIE);assert.ok(renewed);assert.equal(renewed.options.maxAge,30*86400);assert.equal(renewed.options.httpOnly,true);assert.equal(renewed.options.sameSite,'lax');assert.equal(auth.readAccountSession(renewed.value,config).sub,'123');
 assert.equal((await run(auth.createAccountSession('123',config))).written.size,0);
 record=null;assert.equal((await run()).written.size,0);
 fail=true;assert.equal((await run()).written.size,0);
 assert.equal((await run(auth.createAccountSession('123',config,Date.now()-31*day))).written.size,0);
});

test('the same account session follows approval, waiting, and approval again without OAuth',async()=>{
 const values={[auth.ACCOUNT_COOKIE]:auth.createAccountSession('123',config)};
 let record={github_id:'123',status:'waiting'};
 const middleware=load('../src/middleware.ts','onRequest',{defineMiddleware:fn=>fn,...legacy,...auth,configuration:()=>oldConfig,authConfiguration:()=>config,accountStore:()=>({find:async()=>record})});
 const run=path=>middleware(context(path,values),async()=>new Response('private content'));
 for(const status of ['approved','waiting','approved']) {
  record={...record,status};
  assert.equal((await run('/workbench/')).status,status==='approved'?200:303);
  assert.equal((await run('/api/account/drafts')).status,status==='approved'?200:403);
  assert.equal((await run('/waiting/')).status,200);
 }
});

test('signed-out visitors can follow profile links while account tools and writes stay private', async () => {
  const middleware = load('../src/middleware.ts', 'onRequest', {
    defineMiddleware: fn => fn, ...legacy, ...auth, configuration: () => oldConfig, authConfiguration: () => config,
    accountStore: () => ({ find: async () => { throw new Error('offline'); } }),
  });
  const run = async (path, method, cookies) => {
    const ctx = context(path, cookies);
    ctx.request = new Request(ctx.url, { method });
    return middleware(ctx, async () => new Response('page'));
  };
  for (const path of ['/mager/', '/@mager/', '/@An-Author/', '/projects/nextmove/', '/contributions/uber-direct-sdk/']) {
    for (const method of ['GET', 'HEAD']) {
      const response = await run(path, method);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
      assert.equal((await run(path, method, { [auth.ACCOUNT_COOKIE]: auth.createAccountSession('123', config) })).status, 200);
    }
    assert.equal((await run(path, 'POST')).status, 303, path);
  }
  for (const path of ['/', '/@bad--handle/', '/@foo/settings/', '/@foo//', '/mager/edit/', '/projects/unknown/', '/projects/nextmove/edit/', '/contributions/drafts/', '/settings/', '/workbench/', '/showcase/', '/showcase/save/', '/admin/']) {
    const response = await run(path, 'GET');
    assert.equal(response.headers.get('Location'), '/signup/', path);
  }
});

test('approved GitHub signups land directly in their private workbench', async () => {
  const start = auth.beginGithubLogin(config, false);
  const callback = load('../src/pages/auth/github/callback.ts', 'GET', {
    ...auth, authConfiguration: () => config, githubIdentity: async () => ({ githubId: '123' }),
    accountStore: () => ({ save: async () => ({ github_id: '123', status: 'approved' }) }),
  });
  const ctx = context('/auth/github/callback/?code=test&state=' + new URL(start.url).searchParams.get('state'), { [auth.OAUTH_COOKIE]: start.cookie });
  assert.equal((await callback(ctx)).headers.get('location'), '/workbench/');
});

test('an unsuccessful owner handoff cannot use a signup spot or issue a main session', async () => {
  const settings = { ...config, ownerId: '1' };
  const start = auth.beginGithubLogin(settings, false, Date.now(), { state: 'admin', challenge: 'challenge' });
  let saves = 0;
  const callback = load('../src/pages/auth/github/callback.ts', 'GET', {
    ...auth, authConfiguration: () => settings, githubIdentity: async () => ({ githubId: '123' }),
    adminConfiguration: () => settings, isAdminOwner: () => false,
    accountStore: () => ({ save: async () => { saves++; return { github_id: '123', status: 'approved' }; } }),
  });
  const ctx = context('/auth/github/callback/?code=test&state=' + new URL(start.url).searchParams.get('state'), { [auth.OAUTH_COOKIE]: start.cookie });
  assert.equal((await callback(ctx)).status, 403);
  assert.equal(saves, 0);
  assert.equal(ctx.written.has(auth.ACCOUNT_COOKIE), false);
});
