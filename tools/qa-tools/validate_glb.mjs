import { validateBytes } from 'gltf-validator';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const files=process.argv.slice(2);
if(!files.length){ console.error('usage: node validate_glb.mjs file.glb [...]'); process.exit(2); }
let bad=0;
for(const file of files){
  try{
    const data=await readFile(file);
    const result=await validateBytes(new Uint8Array(data), { uri: path.basename(file), maxIssues: 2000 });
    const issues=result.issues;
    const summary={
      file: path.resolve(file),
      bytes: data.length,
      errors: issues.numErrors, warnings: issues.numWarnings, infos: issues.numInfos, hints: issues.numHints,
      truncated: issues.truncated,
      messages: issues.messages.slice(0,80).map(m=>({code:m.code, severity:m.severity, message:m.message, pointer:m.pointer})),
      info: { anims: result.info.animationCount, drawCalls: result.info.drawCallCount, materials: result.info.materialCount, hasSkins: result.info.hasSkins, hasMorphTargets: result.info.hasMorphTargets, boneCount: result.info.skinJointCount },
    };
    console.log(JSON.stringify(summary,null,2));
    if(issues.numErrors) bad++;
  } catch(e){ console.error(file, 'VALIDATION_FAILED', e.message); bad++; }
}
process.exit(bad ? 1 : 0);
