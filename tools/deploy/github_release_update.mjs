import { readFile } from 'node:fs/promises';
import crypto from 'node:crypto';
const token = JSON.parse(await readFile('D:/Temp/gh_token.json', 'utf8')).access_token;
const owner = 'qiqi0287';
const repo = 'ashen-labyrinth';
const tag = 'v1.12.0';
const assetName = 'DaniaAshenLabyrinth_Game_Source_v1.zip';
const zipPath = 'dist/' + assetName;
const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'User-Agent': 'ashen-release-update', 'X-GitHub-Api-Version': '2022-11-28' };
async function api(method, path, body) {
  const res = await fetch('https://api.github.com' + path, { method, headers: { ...headers, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(120000) });
  const text = await res.text(); let data; try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) throw new Error(method + ' ' + path + ' -> ' + res.status + ': ' + text.slice(0, 500));
  return data;
}
const releases = await api('GET', '/repos/' + owner + '/' + repo + '/releases');
const release = releases.find((r) => r.tag_name === tag);
if (!release) throw new Error('release not found: ' + tag);
const buf = await readFile(zipPath);
const sha = crypto.createHash('sha256').update(buf).digest('hex');
const findRemoteAsset = async () => {
  const list = await api('GET', '/repos/' + owner + '/' + repo + '/releases');
  const current = list.find((r) => r.tag_name === tag);
  return (current && current.assets ? current.assets : []).find((asset) => asset.name === assetName && Number(asset.size) === buf.length) || null;
};
let uploaded = (release.assets || []).find((asset) => asset.name === assetName && Number(asset.size) === buf.length) || null;
if (uploaded) {
  // A previous attempt may have committed the upload before the client timed out; never re-upload the same bytes.
  console.log('REUSE_EXISTING_ASSET', uploaded.id, uploaded.size, uploaded.browser_download_url);
} else {
  for (const asset of release.assets || []) {
    if (asset.name === assetName || asset.name.startsWith(assetName + '.')) {
      await api('DELETE', '/repos/' + owner + '/' + repo + '/releases/assets/' + asset.id);
      console.log('DELETED_ASSET', asset.id, asset.name);
    }
  }
  console.log('UPLOADING', buf.length, 'bytes sha256=' + sha);
  const url = 'https://uploads.github.com/repos/' + owner + '/' + repo + '/releases/' + release.id + '/assets?name=' + encodeURIComponent(assetName);
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(url, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/zip', 'Content-Length': String(buf.length) }, body: buf, signal: AbortSignal.timeout(600000) });
      const text = await res.text();
      if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + text.slice(0, 500));
      uploaded = JSON.parse(text); console.log('ASSET_UPLOADED', uploaded.id, uploaded.size, uploaded.browser_download_url); break;
    } catch (err) {
      console.error('UPLOAD_ATTEMPT_' + attempt + '_FAILED', err.message);
      // fetch can time out after the asset has been committed server-side. Check before retrying.
      try {
        const committed = await findRemoteAsset();
        if (committed) { uploaded = committed; console.log('ASSET_COMMITTED_AFTER_ERROR', committed.id, committed.size); break; }
      } catch (checkError) { console.error('ASSET_LOOKUP_AFTER_ERROR_FAILED', checkError.message); }
      if (attempt === 2) throw err; await new Promise((r) => setTimeout(r, 5000));
    }
  }
}
if (!uploaded) throw new Error('release asset upload did not complete');
const updated = await api('PATCH', '/repos/' + owner + '/' + repo + '/releases/' + release.id, {
  name: "灰幕回廊 · 余烬试炼 — 菲八回旋礼帽、牛马蛮牛冲撞与统一 10 秒技能冷却（完整游戏与源码包 v1.12.0）",
  body: "可直接下载完整游戏与源码包。本版重点：\n\n**v1.12.0 菲八礼帽 / 牛马蛮牛冲撞与统一 10 秒冷却**\n- **菲八 · 礼帽 / 回旋礼帽**：HUD 武器栏新增「礼帽 / 投掷礼帽 · 右手」；按 F 播放 AN_Base_HatThrow，右手从头顶外侧帽檐摘下单独建模的同款礼帽 blonde_hat.glb 并回旋掷出、返回右手，头顶礼帽始终保留；命中的敌人被击退到礼帽飞行最远点。\n- **牛马 · 蛮牛冲撞**：按 F 播放 AN_Base_Charge，低头前倾以奔跑的两倍速度（10 m/s）冲刺，撞到的敌人被顶飞。\n- **统一冷却**：达妮娅水泡禁锢、菲八回旋礼帽、牛马蛮牛冲撞共用 10 秒冷却，HUD 显示倒计时与冷却条；示例机器人与糯糯暂未装备专属技能，HUD 隐藏武器/技能面板。\n- **资产 / QA**：blonde.glb 新增 AN_Base_HatThrow（25,701,484 B）、ram.glb 新增 AN_Base_Charge（24,686,260 B）、独立礼帽 blonde_hat.glb（1,121,384 B）；character_skills_qa 50/50、tutorial_qa 46/46。\n\n**此前版本 v1.11.0 教程关：整体流程、操作教学与敌人攻击行为演示**\n- 开始界面新增第 02 项“教程关”（主菜单现为七项），进入独立互动教学页 `game/tutorial/`。\n- 菜单分“游戏流程 / 敌人攻击行为演示”两组：整体流程、操作与视角、宝箱与道具、示警机器人、希盲、希夷六个章节；访问进度保存在 localStorage。\n- 操作章节含 17 个可真实按下的键帽练习；流程教学覆盖选角、7 个宝箱、三枚余烬核心、5 只怪物、10:00 倒计时与失败条件；道具说明含白眼、复活甲、手电筒与 4 格快捷栏 + 3×4 背包。\n- 三种敌人用项目现有 GLB 与 `monsters.json` 数据做 3D 攻击演示：示警机器人扇形视野 → 追击 → Punch 抓捕；希盲听觉声纹 → 8 m/s 冲来 → Attack 抓击；希夷感知环 → Loom 接触致盲 → 手电筒 Dispel 驱散 / 重生。演示带步骤条、自动循环、重播和 VFX。\n- 保留 v1.10.0 原创 60 秒全局氛围音乐《灰幕回廊 · 余烬长夜》及其跨页续播、追猎压低、M 静音；教程关也会加载该音乐。\n- 教程专项 QA 45/45；更新器页 QA 49/49；氛围音乐 QA 19/19；未新增第三方资产。\n\n- 在线游玩：https://qiqi0287.github.io/ashen-labyrinth/\n- 教程关：https://qiqi0287.github.io/ashen-labyrinth/game/tutorial/\n- 怪物档案：https://qiqi0287.github.io/ashen-labyrinth/game/monsters/\n- 在线增量更新器：https://qiqi0287.github.io/ashen-labyrinth/updater/\n- QA 报告：源码包内 docs/game/QA_REPORT_Tutorial_v1.md\n- 说明：教程关是菜单式互动教学 + 数据驱动的 3D 攻击演示，不修改正式对局进度；实际怪物判定与数值以游戏本体和 monsters.json 为准。",
});
console.log('RELEASE_UPDATED', updated.name, updated.html_url);
console.log('RELEASE_SUMMARY', JSON.stringify({ tag: updated.tag_name, id: updated.id, htmlUrl: updated.html_url, asset: { name: uploaded.name, size: uploaded.size, id: uploaded.id, downloadUrl: uploaded.browser_download_url } }));
