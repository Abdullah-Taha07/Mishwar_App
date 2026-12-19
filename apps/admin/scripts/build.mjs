import {readFileSync,writeFileSync,mkdirSync,readdirSync,rmSync} from 'node:fs';
import {extname,join,resolve} from 'node:path';
import {createHash} from 'node:crypto';

const root=resolve(import.meta.dirname,'..'),output=join(root,'dist');
const types={'.apk':'application/vnd.android.package-archive','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json; charset=utf-8','.txt':'text/plain; charset=utf-8','.woff':'font/woff','.woff2':'font/woff2','.ttf':'font/ttf'};
// Match the other application builds: private source files remain in the
// checkout and never enter either hosting target's published asset set.
const privateName=name=>name.startsWith('.')||/(?:^|[._-])(?:backups?|bak|old|orig|save|before|env|secrets?|credentials?)(?:[._-]|$)|~(?:\.|$)/i.test(name)||/^node_modules$/i.test(name);
function files(directory,prefix=''){
 const found=[];
 for(const item of readdirSync(join(root,directory,prefix),{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
  if(privateName(item.name))continue;
  const relative=prefix+item.name;
  if(item.isDirectory())found.push(...files(directory,relative+'/'));
  else if(item.isFile()&&types[extname(item.name).toLowerCase()])found.push(relative);
 }
 return found;
}
const restrictedTrial=process.env.MISHWAR_STAGING==='1'||process.env.MISHWAR_PRIVATE_PILOT==='1';
// The closed web trial does not distribute any checked-in Android packages.
// Retain the existing production packaging until a signed release is approved.
const publicFiles=files('public').filter(file=>file!=='version.json'&&
 (!restrictedTrial||(!file.startsWith('downloads/')&&extname(file).toLowerCase()!=='.apk'))),assets={};
const fingerprint=createHash('sha256');
function include(name){
 const data=readFileSync(join(root,name));
 const bytes=/\.(?:html|css|js|mjs|json|txt|svg|webmanifest)$/i.test(name)
  ?Buffer.from(data.toString('utf8').replaceAll('\r\n','\n')):data;
 fingerprint.update(JSON.stringify([name,bytes.length])+'\n').update(bytes);
}
for(const directory of ['api','worker'])for(const file of files(directory))include(directory+'/'+file);
for(const file of publicFiles)include('public/'+file);
for(const file of ['scripts/build.mjs','vercel.json','../vercel-hub-policy.mjs'])include(file);
const version='v-'+fingerprint.digest('hex').slice(0,12);
// Only generated output beneath this application can be removed.
if(resolve(output,'..')!==root)throw Error('Build output must stay inside the app');
rmSync(output,{recursive:true,force:true});
for(const directory of ['public','server','.openai'])mkdirSync(join(output,directory),{recursive:true});
for(const file of publicFiles){
 const bytes=readFileSync(join(root,'public',file)),destination=join(output,'public',file);
 mkdirSync(resolve(destination,'..'),{recursive:true});writeFileSync(destination,bytes);
 assets['/'+file]={type:types[extname(file).toLowerCase()],data:bytes.toString('base64')};
}
const versionBytes=Buffer.from(JSON.stringify({version}));
writeFileSync(join(output,'public/version.json'),versionBytes);
assets['/version.json']={type:types['.json'],data:versionBytes.toString('base64')};
writeFileSync(join(output,'server/index.js'),'const ASSETS='+JSON.stringify(assets)+';\n'+readFileSync(join(root,'worker/index.js'),'utf8'));
writeFileSync(join(output,'.openai/hosting.json'),readFileSync(join(root,'.openai/hosting.json')));
console.log('Built administration Worker and filtered Vercel static output ('+version+')');
