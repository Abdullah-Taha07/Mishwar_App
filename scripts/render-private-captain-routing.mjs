import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';

const api='/api/:path*';
const productionHost='^mishwar-captain\\.vercel\\.app$';
const stagingHost='^mishwar-captain-staging\\.vercel\\.app$';
const legacy='https://mishwar-api.abduuallah3.workers.dev/api/:path*';
const protectedGateway='/api/production-gateway?__mishwar_route=:path*';

function hostRule(rule,host){
  return rule?.source===api&&rule.has?.length===1&&rule.has[0].type==='host'&&rule.has[0].value===host&&!rule.missing;
}

export function renderPrivateCaptainRouting(current){
  const {rewrites}=current;
  if(!Array.isArray(rewrites)||!hostRule(rewrites[0],productionHost)||rewrites[0].destination!==legacy||
    !hostRule(rewrites[1],stagingHost)||rewrites[1].destination!=='/api/staging-gateway?__mishwar_route=:path*'||
    rewrites[2]?.source!==api||rewrites[2].destination!=='/api/backend-unavailable'||rewrites[2].has||rewrites[2].missing||
    rewrites.slice(3).some(rule=>!['/dashboard','/(.*)'].includes(rule.source))){
    throw new Error('Captain routing changed; review before preparing cutover');
  }
  return {...current,rewrites:[{...rewrites[0],destination:protectedGateway},...rewrites.slice(1)]};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  // Read only: this utility never changes a repo file, touches a dashboard, or publishes.
  // Output belongs in an isolated review file, not the active project configuration.
  const input=JSON.parse(await readFile(new URL('../apps/hub/vercel.json',import.meta.url),'utf8'));
  process.stdout.write(JSON.stringify(renderPrivateCaptainRouting(input),null,2)+'\n');
}
