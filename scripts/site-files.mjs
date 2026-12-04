// Shared by the publisher and localhost preview so private files stay private.
const roots=new Set(['about','archive','assets','bracket-maker','creations','data','games','images','league','match-history','media','riftguessr','secret','under-the-rift','image-to-minecraft-converter','zoe']);
const files=new Set(['index.html','style.css','yep.png','cname','favicon.ico','robots.txt','sitemap.xml','readme.txt','about.html','archive.html','bracket_maker.html','creations.html','games.html','league.html','match-history.html','secret.html']);
const privateNames=new Set(['local-tools','node_modules','scripts','tests','test-output','__pycache__','_site','credentials.json','secrets.json','id_rsa','id_ed25519']);

export function isPublicSitePath(path,{directory=false}={}) {
  if(path===''&&directory)return true;
  if(!path||path.startsWith('/')||/[\\\0]/.test(path))return false;
  const parts=path.toLowerCase().split('/');
  if(parts.some(part=>!part||part.startsWith('.')||/[ :.]$/.test(part)||part.includes(':')||privateNames.has(part)||/\.(?:env|log|bundle|tmp|refresh-tmp|pem|key|p12|pfx|jks|keystore|bak|backup|swp|pyc)$/.test(part)||/\.local\./.test(part)||/\.test\.(?:js|mjs)$/.test(part)))return false;
  if(parts.length===1)return directory?roots.has(parts[0]):files.has(parts[0]);
  if(!roots.has(parts[0]))return false;
  if(parts[0]==='data'){
    if(parts[1]!=='league')return false;
    if(/^data\/league\/(?:accounts\/[^/]+\/)?(?:matches(?:\/|$)|(?:state|pending)\.json$)/.test(parts.join('/')))return false;
  }
  if(['under-the-rift','image-to-minecraft-converter'].includes(parts[0])){
    if(!['dist','docs'].includes(parts[1])&&!(parts.length===2&&/\.(?:md|txt)$/.test(parts[1])))return false;
  }
  return true;
}
