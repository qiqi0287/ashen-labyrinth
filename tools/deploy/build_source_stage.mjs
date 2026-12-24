// Rebuild the source-package staging folder and zip from the live project.
// Only explicit deliverable paths are copied so local intermediates (e.g. 13 GB tools/) never enter the zip.
import { cp, copyFile, mkdir, readdir, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOT = 'D:/软件工程设计/3D-Game-TermProject';
const STAGE = path.join(ROOT, 'dist', 'source_stage');
const ZIP = path.join(ROOT, 'dist', 'DaniaAshenLabyrinth_Game_Source_v1.zip');
const abs = (rel) => path.join(ROOT, rel);
const dst = (rel) => path.join(STAGE, rel);
async function copyRel(rel, target = rel) {
  await mkdir(path.dirname(dst(target)), { recursive: true });
  await copyFile(abs(rel), dst(target));
  console.log('COPY', rel, '->', target);
}
await mkdir(STAGE, { recursive: true });
// README roles in the package
await copyRel('docs/开题报告/README_COURSE_DRAFT.md', 'README.md');
await copyRel('docs/开题报告/README_COURSE_DRAFT.md', 'docs/开题报告/README_COURSE_DRAFT.md');
await copyRel('README.md', 'PROJECT_ROOT_README.md');
await copyRel('game/README.md', 'GAME_README.md');
for (const rel of ['CREDITS.md','THIRD_PARTY_NOTICES.md']) await copyRel(rel);
// Live game (exclude transient logs)
await rm(dst('game'), { recursive: true, force: true });
await cp(abs('game'), dst('game'), { recursive: true, filter: (src) => !/\.log$/i.test(src) });
console.log('MIRROR game');
// Online incremental updater source (manifest.json is generated at site deployment)
await rm(dst('updater'), { recursive: true, force: true });
await cp(abs('updater'), dst('updater'), { recursive: true, filter: (src) => path.basename(src) !== 'manifest.json' });
console.log('MIRROR updater');
// v1.9.0: monster source assets (Blender files, generators, textures, QA and preview renders).
// The runtime GLBs themselves are mirrored with game/.
await rm(dst('tools/monster-assets'), { recursive: true, force: true });
await cp(abs('tools/monster-assets'), dst('tools/monster-assets'), {
  recursive: true,
  filter: (src) => !/\.(png|blend1|pyc)$/i.test(src),
});
console.log('MIRROR tools/monster-assets');
// QA evidence and docs: keep text reports/logs but omit large screenshots so the source
// zip can be uploaded reliably to GitHub Releases.
await rm(dst('docs/game'), { recursive: true, force: true });
await cp(abs('docs/game'), dst('docs/game'), {
  recursive: true,
  filter: (src) => !/\.(png|jpe?g|webp|gif|bmp|tiff?|mp4|webm|mov)$/i.test(src),
});
console.log('MIRROR docs/game (text only)');
// Course submission documents: keep the full docs/开题报告 folder (opening report, self-check, README).
await rm(dst('docs/开题报告'), { recursive: true, force: true });
await mkdir(dst('docs/开题报告'), { recursive: true });
for (const name of await readdir(abs('docs/开题报告'))) {
  const st = await stat(path.join(abs('docs/开题报告'), name));
  if (st.isFile()) await copyRel('docs/开题报告/' + name);
}
console.log('MIRROR docs/开题报告');
// QA scripts: refresh top-level scripts/assets without replacing node_modules
for (const name of await readdir(abs('tools/qa-tools'))) {
  if (name === 'node_modules') continue;
  const p = abs('tools/qa-tools/' + name);
  const st = await stat(p);
  if (st.isFile()) await copyRel('tools/qa-tools/' + name);
}
// Course report generator.
await copyRel('tools/course/build_opening_report_docx.py');
// Deployment tooling, including the deploy-time update manifest generator used by QA.
for (const name of await readdir(abs('tools/deploy'))) {
  if (name.endsWith('.mjs')) await copyRel('tools/deploy/' + name);
}
// Character-base: scripts + README + final proof renders (not the 57 MB blends)
for (const name of await readdir(abs('tools/character-base'))) {
  if (name.endsWith('.py') || name === 'README.md') await copyRel('tools/character-base/' + name);
}
// v1.12.0: source for the separately modelled throwable top hat (small blend + band texture).
await copyRel('tools/character-base/blonde_hat.blend');
await copyRel('tools/character-base/textures/blonde_hat_band.png');
// 2026-12-22 character repair artifacts used to reproduce the texture fix.
await copyRel('tools/character-base/textures/blonde_basecolor_fixed_v3.png');
// 2026-12-23 v1.8.1 mouth fix: source 4K baseColor / NormalGL / ORM textures for blonde & mint.
for (const name of await readdir(abs('tools/character-base/textures/mouthfix'))) {
  if (/\.(png|jpe?g)$/i.test(name)) await copyRel('tools/character-base/textures/mouthfix/' + name);
}
const proofDir = abs('tools/character-base/renders/new_character_proof');
await mkdir(dst('tools/character-base/chibi_final_proof'), { recursive: true });
for (const name of await readdir(proofDir)) {
  if (/(blonde|mint|ram)fin_/.test(name)) await copyRel('tools/character-base/renders/new_character_proof/' + name, 'tools/character-base/chibi_final_proof/' + name);
}
// 2026-12-22/23 four-view optimization proof renders (current final versions).
const optProofDir = abs('tools/character-base/renders/character_opt');
await mkdir(dst('tools/character-base/chibi_opt_proof'), { recursive: true });
for (const name of await readdir(optProofDir)) {
  if (/^(blonde|mint)opt_new_/.test(name) && /\.(png|jpe?g)$/i.test(name)) await copyRel('tools/character-base/renders/character_opt/' + name, 'tools/character-base/chibi_opt_proof/' + name);
}
// Reference crops + generation notes
for (const name of await readdir(abs('tools/dania-tripo/character_refs'))) {
  const st = await stat(abs('tools/dania-tripo/character_refs/' + name));
  if (st.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(name)) await copyRel('tools/dania-tripo/character_refs/' + name);
}
await copyRel('tools/dania-tripo/chibi/README.md');
// Tripo generation / rig helpers referenced by the character pipeline.
for (const name of ['tripo_chibi_generate.py','tripo_chibi_rig.py','tripo_chibi_rig_many.py','tripo_mint_v2_generate.py','prepare_mint_refs_v2.py','prepare_chibi_refs_inferred.py','tripo_chibi_optimize_generate.py','tripo_blonde_h31_generate.py']) {
  await copyRel('tools/dania-tripo/' + name);
}
for (const [relDir, targetDir] of [
  ['tools/dania-tripo/chibi/mint/refs_v2', 'tools/dania-tripo/chibi/mint/refs_v2'],
  ['tools/dania-tripo/chibi/blonde/refs_v2', 'tools/dania-tripo/chibi/blonde/refs_v2'],
  ['tools/dania-tripo/chibi/mint/refs_v3', 'tools/dania-tripo/chibi/mint/refs_v3'],
]) {
  for (const name of await readdir(abs(relDir))) {
    if (/\.(png|jpg|jpeg|webp)$/i.test(name)) await copyRel(relDir + '/' + name, targetDir + '/' + name);
  }
}
// Lean release: omit heavy historical proof renders / legacy exports / large source textures.
// The full-resolution artifacts remain in the working tree and the public repository.
for (const rel of [
  'tools/character-base/chibi_final_proof',
  'tools/character-base/chibi_opt_proof',
  'tools/character-base/textures/mouthfix',
  'tools/character-base/textures/blonde_basecolor_fixed_v3.png',
  'tools/dania-tripo/export/DaniaTripo_Game_v3_LOD3.glb',
  'tools/dania-tripo/export/DaniaTripo_Game_v3_export_manifest.json',
  'tools/dania-tripo/export/DaniaTripo_Game_v4_HQ.glb',
  'tools/dania-tripo/export/DaniaTripo_Game_v4_HQ_manifest.json',
]) {
  await rm(dst(rel), { recursive: true, force: true });
}
console.log('TRIMMED large historical source artifacts');
// Write a file manifest for the package
const all = [];
async function walk(dir, rel = '') {
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const r = rel ? rel + '/' + e.name : e.name;
    if (e.isDirectory()) await walk(path.join(dir, e.name), r);
    else all.push({ path: r, size: (await stat(path.join(dir, e.name))).size });
  }
}
await walk(STAGE);
const total = all.reduce((s, f) => s + f.size, 0);
console.log('STAGE_FILES', all.length, 'MB', (total / 1048576).toFixed(1));
// Package via Python's zipfile (UTF-8 names, deflate, deterministic order)
const py = 'import os, zipfile, sys\nstage=sys.argv[1]; out=sys.argv[2]\nwith zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:\n    for base, dirs, files in os.walk(stage):\n        dirs.sort(); files.sort()\n        for name in files:\n            p=os.path.join(base,name); rel=os.path.relpath(p,stage).replace(os.sep,"/")\n            z.write(p, rel)\nprint("ZIP", out, os.path.getsize(out))\n';
const tmp = path.join(ROOT, 'tools', 'deploy', '_zip_stage.py');
const { writeFile } = await import('node:fs/promises');
await writeFile(tmp, py, 'utf8');
const r = spawnSync('python', [tmp, STAGE, ZIP], { stdio: 'inherit', windowsHide: true });
if (r.status !== 0) process.exit(r.status || 1);
console.log('DONE', ZIP);
