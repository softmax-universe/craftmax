// Deliberate golden maintenance only; tests never write expectations.
import {writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {importMesh} from '../../minds/import/index.js';
import {renderDesign} from '../../minds/design/render.js';
const root=fileURLToPath(new URL('./fixtures/',import.meta.url));
for(const [file,size] of [['stool.obj',[6,5,6]],['painted-cube.glb',[6,6,6]]]) {
  const {artifact}=await importMesh({root,file,size}),name=file.split('.')[0];
  await writeFile(new URL(`./fixtures/${name}.json`,import.meta.url),JSON.stringify(artifact,null,2)+'\n');
  for(const f of renderDesign(artifact))await writeFile(new URL(`./fixtures/${name}-${f.azimuth}.png`,import.meta.url),f.png);
  console.log(file,artifact.cells.length,artifact.materials);
}
