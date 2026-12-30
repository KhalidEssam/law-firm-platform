// Direct-origin checks bypass the gateway inside the disposable container.
export function checkAccounts(dc, env) {
  const register = env.FEATURE_ACCOUNT_REGISTRATION === 'true';
  const active = env.FEATURE_ACCOUNT_LOGIN === 'true';
  dc(
    'exec',
    '-T',
    'sessions',
    'node',
    '-e',
    `
 const assert=require('node:assert/strict');
 (async()=>{
 for(const [method,path,status] of [
 ['GET','/sessions/current',${active ? 401 : 404}],['GET','/customer/profile',${active ? 401 : 404}],
 ['GET','/sessions/current/tickets',404],['GET','/customer/tickets',404],['GET','/customer/documents',404],
 ['POST','/sessions/start',${register ? 401 : 404}],['GET','/customer/profile?x=1',404],['PATCH','/customer/profile',404],
 ['POST','/onboarding/register',${register ? 401 : 404}],['GET','/users/me',404],['GET','/memberships/tiers',404],['GET','/metrics',404]
 ]){
 const r=await fetch('http://127.0.0.1:3000'+path,{method,headers:{'Content-Type':'application/json','X-Feature-Payments':'true'},body:method==='POST'?JSON.stringify({enroll:true}):undefined});
 assert.equal(r.status,status,path+' '+r.status);
 }
 })().catch(error=>{console.error(error.message);process.exit(1)});
 `,
  );
  console.log('Direct Nest account restrictions passed');
  console.log(
    dc(
      'run',
      '--no-deps',
      '--rm',
      'probe',
      'node',
      '/app/probe.mjs',
      'accounts',
    ).trim(),
  );
}
