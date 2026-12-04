import {readdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,join,relative,isAbsolute,sep} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const sourceRoot=fileURLToPath(new URL('../',import.meta.url));

// Compact only the prepared artifact. Source JSON stays readable for authoring.
export async function optimizeSiteOutput(directory) {
  const root=resolve(directory),sourceRelative=relative(root,resolve(sourceRoot));
  const containsSource=!sourceRelative || (!isAbsolute(sourceRelative)&&sourceRelative!=='..'&&!sourceRelative.startsWith('..'+sep));
  if(containsSource)throw new Error('Choose a prepared output directory, not the repository or its parent.');
  let files=0,before=0,after=0;
  async function walk(path) {
    for(const entry of await readdir(path,{withFileTypes:true})) {
      const target=join(path,entry.name);
      if(entry.isSymbolicLink())throw new Error('Output must not contain symbolic links.');
      if(entry.isDirectory())await walk(target);
      else if(entry.isFile()&&entry.name.endsWith('.json')) {
        const original=await readFile(target),compact=Buffer.from(JSON.stringify(JSON.parse(original.toString('utf8')))+'\n');
        before+=original.length;after+=Math.min(original.length,compact.length);files++;
        if(compact.length<original.length)await writeFile(target,compact);
      }
    }
  }
  await walk(root);
  return {files,before,after,saved:before-after};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const result=await optimizeSiteOutput(process.argv[2] || '_site');
  console.log(`Compacted ${result.files} JSON files: ${result.before} -> ${result.after} bytes (${result.saved} saved). Source files are unchanged.`);
}
