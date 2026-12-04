import {readdir,mkdir,copyFile,readFile,writeFile,lstat} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {isPublicSitePath} from './site-files.mjs';
import {secureHTML} from './site-security.mjs';

export async function prepareSite(source=process.cwd(),destination=join(source,'_site')) {
  source=resolve(source);destination=resolve(destination);
  const relation=relative(destination,source);
  if(!relation||(!isAbsolute(relation)&&relation!=='..'&&!relation.startsWith('..'+sep)))throw new Error('The output directory must not contain the source checkout.');
  await mkdir(destination,{recursive:true});
  if((await lstat(destination)).isSymbolicLink()||(await readdir(destination)).length)throw new Error('Use an empty, non-symlink output directory.');
  let files=0;
  async function copy(directory) {
    for(const entry of await readdir(directory,{withFileTypes:true})) {
      const file=join(directory,entry.name),name=relative(source,file).replaceAll('\\','/');
      if(!isPublicSitePath(name,{directory:entry.isDirectory()}))continue;
      if(entry.isSymbolicLink())throw new Error('Public files must not be symbolic links.');
      const target=join(destination,name);
      if(entry.isDirectory()){await mkdir(target,{recursive:true});await copy(file);}
      else if(entry.isFile()){
        if(/\.html$/i.test(name))await writeFile(target,secureHTML(await readFile(file,'utf8')));
        else await copyFile(file,target);
        files++;
      }
    }
  }
  await copy(source);
  return {files};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)console.log('Prepared public site:',await prepareSite(process.cwd(),process.argv[2] || '_site'));
