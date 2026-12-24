# 战利品与道具数据说明（后台数据表）

日期：2026-12-24 · 适用于当前版本
相关文件：`game/data/items.json`（version 3）、`game/data/loot_tables.json`（version 4）。游戏在 `loadAssets()` 启动时读取这两个文件；修改后刷新页面即可生效，不需要重打 GLB。

当前规则：**每个宝箱只随机给出 1 件道具**。白眼、复活甲、手电筒权重均为 1，实际概率各为 **1/3**；槽位 4 为后续道具预留。

## items.json

```json
{
  "version": 3,
  "items": {
    "white_eye": {
      "id": "white_eye", "name": "白眼", "icon": "eye",
      "stackLimit": null, "usable": true,
      "use": { "type": "xray", "seconds": 30 }
    },
    "revive_armor": {
      "id": "revive_armor", "name": "复活甲", "icon": "armor",
      "stackLimit": null, "usable": false, "passive": true,
      "autoRevive": { "stealthSeconds": 5 },
      "teammateRevive": { "enabled": true, "stealthSeconds": 0, "effect": "revive_only" }
    },
    "flashlight": {
      "id": "flashlight", "name": "手电筒", "icon": "flashlight",
      "stackLimit": 1, "usable": true, "batterySeconds": 20,
      "use": { "type": "flashlight", "batterySeconds": 20 }
    },
    "ember_core": {
      "id": "ember_core", "name": "余烬核心", "icon": "core",
      "stackLimit": null, "usable": false, "questCore": true
    }
  }
}
```

- `id`：道具唯一 ID；战利品表、核心任务物品与调试 API 都用它引用。
- `icon`：图标键，对应 `game/play/play.js` 顶部的 `ITEM_ICONS`：`eye`（白眼）、`armor`（复活甲）、`flashlight`（手电筒）、`core`（余烬核心）。新增图标需在该表补充 SVG。
- `stackLimit`：`null` 表示同类无限叠加（白眼、复活甲、余烬核心）；`1` 表示每格 1 件（手电筒）。三枚余烬核心共用一个 `ember_core` 道具 ID，可叠放在同一格；快捷栏 4 格与背包 3×4 格的入格顺序为快捷栏优先，再进入背包；没有空格时给出无法放入提示。
- `use.type`：`xray` 使用白眼 30 秒轮廓透视；`flashlight` 在手电筒选中后开启/关闭，电量逐件保存在槽位的 `batterySeconds` 中，初始 20 秒，开启时耗电、关闭时不耗电。
- `passive: true`：复活甲携带即生效，无需按 R。`autoRevive.stealthSeconds = 5` 控制免死后的隐匿秒数。`teammateRevive` 为多人模式预留的“仅复活、不附带隐匿”字段（当前单机没有其他玩家，不会触发）。
- 余烬核心共 3 枚，全部使用 `ember_core` 道具 ID，由 `game/play/play.js` 的场景核心拾取逻辑放入行囊；它们不在宝箱战利品表中。`state.coreOrder` 记录当前携带的核心来自哪一个场景核心；丢弃时每格无论有多少枚都只移除 1 枚，并把最后一枚还原到玩家前方，同时扣减 `state.shardCount`。再次拾取会重新进入同一核心堆叠并继续计入撤离需求，但只计分一次。
- 道具对象运行时会自动汇总到 `ITEMS` / `ITEM_DATABASE`；UI 图标、快捷栏、背包、丢弃与拾取提示都从它读取。

## loot_tables.json

```json
{
  "version": 4,
  "chanceUnit": "weight",
  "rollMode": "weighted_pick",
  "tables": {
    "chest_default": {
      "name": "标准宝箱",
      "slots": [
        { "slot": 1, "item": "white_eye", "chance": 1, "min": 1, "max": 1 },
        { "slot": 2, "item": "revive_armor", "chance": 1, "min": 1, "max": 1 },
        { "slot": 3, "item": "flashlight", "chance": 1, "min": 1, "max": 1 },
        { "slot": 4, "item": null, "chance": 0, "min": 0, "max": 0, "reserved": true }
      ]
    }
  },
  "chests": {
    "default": "chest_default",
    "chest_bell": "chest_default",
    "chest_workshop": "chest_default",
    "chest_quench": "chest_default",
    "chest_muster": "chest_default",
    "chest_high": "chest_default",
    "chest_armory_nw": "chest_default",
    "chest_armory_se": "chest_default"
  }
}
```

- `chanceUnit`：当前为 `weight`；`chance` 是相对权重，不要求总和为 100。白眼、复活甲、手电筒权重均为 1，合计 3，因此实际概率各为 1/3。
- `rollMode: "weighted_pick"`：每次开箱从有效槽位中按权重归一化抽取一个，再按该槽位的 `min..max` 取数量；当前三个有效槽位均为 1..1，所以每箱恰好 1 件，不会空箱，也不会同时掉多件。
- `rollMode: "independent_slots"` 仍受支持（表中 `table.rollMode` 可覆盖顶层）：每个 `chance > 0` 的槽位独立判定，可能掉多件或空箱。当前默认表不使用此模式。
- 槽位 4 是保留位（`reserved: true`，`item: null`）。7 个宝箱全部显式映射到 `chest_default`；未映射的箱会回落到 `chests.default`。
- 三个有效槽位的数量上限当前均固定为 1 件；如需改变每箱数量，需要同时确认 `min/max` 与“只给一个随机物品”的需求。

## 丢弃、拾取与核心

- 快捷栏选中的道具按 G 丢弃 1 个；打开背包后，可将道具拖到丢弃区丢整叠，或右键菜单选择丢弃 1 个 / 全部。
- 非核心道具会生成一个可被 E 或左键射线拾取的世界掉落物，保留数量与手电筒电量；拾取后按相同堆叠规则回到快捷栏 / 背包。
- 丢弃余烬核心不会生成 `droppedItems` 普通物品，而是把对应场景核心对象还原到玩家前方，并扣减 `state.shardCount`；无论堆叠数量多少，每次丢弃只还原 1 枚。右键菜单中核心的“全部丢弃”按钮会隐藏；拖入丢弃区与 G 键也都只丢 1 枚。之后必须手动 E / 点击拾取核心对象。
- 丢弃（包括暂停的背包中丢弃）都会产生 `drop` 声音事件并进入噪声日志；主音频暂停时仍通过独立 HTMLAudio 播放丢弃音效。
- 掉落物与丢弃逻辑在 `game/play/play.js` 中实现，不写入 `loot_tables.json`。

## 扩展流程

1. 在 `items.json` 的 `items` 中登记道具（名称、描述、图标键、`stackLimit`；可选 `use` / `passive` / `autoRevive` / `batterySeconds` / `questCore`）。
2. 如果使用新图标键，在 `game/play/play.js` 的 `ITEM_ICONS` 中补充 SVG。
3. 在 `loot_tables.json` 的相应表 / 槽位引用该 ID。若保持 `weighted_pick`，请重新确认权重与 `chanceUnit`，并保证有效槽位仍只抽一个；当前可直接使用保留槽位 4，或新建表并映射到指定宝箱。
4. 刷新游戏并打开对应宝箱，验证弹窗、快捷栏 / 背包道具数量、堆叠上限、使用 / 丢弃与噪声事件。
