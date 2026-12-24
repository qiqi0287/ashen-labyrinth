import { validateBytes } from 'gltf-validator';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const files=process.argv.slice(2); const results=[]; let bad=0;
for(const file of files){
  try{
    const data=await readFile(file);
    const r=await validateBytes(new Uint8Array(data), { uri: path.basename(file), maxIssues: 5000 });
    const byCode={};
    for(const m of r.issues.messages){ const k=(m.severity===0?'E':'W')+':'+m.code; byCode[k]=(byCode[k]||0)+1; }
    const out={ file:path.resolve(file), bytes:data.length, errors:r.issues.numErrors, warnings:r.issues.numWarnings, infos:r.issues.numInfos, hints:r.issues.numHints, truncated:r.issues.truncated, byCode };
    console.log(path.basename(file), 'ERR', out.errors, 'WARN', out.warnings, JSON.stringify(byCode));
    results.push(out); if(out.errors) bad++;
  } catch(e){ console.error(file,'FAILED',e.message); bad++; results.push({file,error:e.message}); }
}
await writeFile('gltf_validator_results.json', JSON.stringify({generatedAt:new Date().toISOString(), engineStatus:'No Unity/Unreal installed on this machine', results},null,2));
process.exit(bad?1:0);
