import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {renderPrivateCaptainRouting as render} from '../render-private-captain-routing.mjs';

const current=JSON.parse(readFileSync(new URL('../../apps/hub/vercel.json',import.meta.url),'utf8'));
test('private route is prepared separately and changes only the production Captain API target',()=>{
  const input=structuredClone(current);
  const output=render(input);
  assert.deepEqual(input,current);
  assert.deepEqual(output,{...current,rewrites:[{...current.rewrites[0],
    destination:'/api/production-gateway?__mishwar_route=:path*'},...current.rewrites.slice(1)]});
  assert.equal(output.git.deploymentEnabled['review/private-release-candidate'],false);
  assert.equal(output.rewrites[2].destination,'/api/backend-unavailable');
  for (const path of ['/api/auth/session','/api/driver','/api/captain-upload-intent','/api/map-config']){
    const route=path.slice('/api/'.length);
    const rendered=new URL(output.rewrites[0].destination.replace(':path*',route),'https://mishwar-captain.vercel.app');
    assert.equal(rendered.origin,'https://mishwar-captain.vercel.app');
    assert.equal(rendered.pathname,'/api/production-gateway');
    assert.equal(rendered.searchParams.get('__mishwar_route'),route);
  }
});
test('fails closed on changed precedence, broadened hosts or missing fallback',()=>{
  for (const alter of [
    r=>r.unshift(r[0]),
    r=>r[0].has[0].value='.*',
    r=>r.splice(2,1),
    r=>r[0].destination='/api/other',
  ]){
    const modified=structuredClone(current);
    alter(modified.rewrites);
    assert.throws(()=>render(modified),/Captain routing changed/);
  }
});
