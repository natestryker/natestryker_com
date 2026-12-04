import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Homepage and patch notes need Zoe's artwork and abilities, not the item catalog.
export function displayAssets(assets) {
  return {schemaVersion:assets.schemaVersion,version:assets.version,verifiedDate:assets.verifiedDate,sources:assets.sources,abilities:assets.abilities,splash:assets.splash};
}

export async function writeDisplayAssets(root=process.cwd()) {
  const assets=JSON.parse(await readFile(resolve(root,'zoe/data/game-assets.json'),'utf8'));
  await writeFile(resolve(root,'zoe/data/display-assets.json'),JSON.stringify(displayAssets(assets),null,2)+'\n');
}

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  await writeDisplayAssets(resolve(process.argv[2] || '.'));
  console.log('Updated lightweight Zoe display assets.');
}
