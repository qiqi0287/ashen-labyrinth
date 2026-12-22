# Ashen 通用基础建模（隐藏模板）

这是给**后续新增角色/动作**复用的通用人形基础，不在网页角色预览和游戏角色选择里出现；没有注册到 `CHARACTERS` 或 `PLAYABLE_CHARACTERS`。

## 资产

- `AshenCharacterBase_v1.blend`：23 根骨骼的 A-pose 人体人偶、3 个循环动作、用于检查的相机/灯光。
- `AshenCharacterBase_v1.glb`：同一资产（1 mesh / 7124 tris / 23 joints / 3 actions，材质无贴图）。
- `AshenCharacterBase_v1_manifest.json`：骨骼/动作/面数检查记录。
- `renders/base_run_34_sheet.jpg`、`renders/base_run_side_sheet.jpg`：跑步动作检查图。
- `build_base_v1.py` / `render_base.py`：可复现的生成和渲染脚本。

## 骨骼（Blender 朝向：正面 -Y；glTF 标准 Y-up）

```
root
└─ hips
   ├─ spine_01 → spine_02 → chest → neck → head
   │                          ├─ L_clavicle → L_upperarm → L_lowerarm → L_hand
   │                          └─ R_clavicle → R_upperarm → R_lowerarm → R_hand
   ├─ L_thigh → L_shin → L_foot → L_toe
   └─ R_thigh → R_shin → R_foot → R_toe
```

- 23 骨，全部可变形；A-pose，高约 1.80m，没有指骨、发链、布料/脸部附加骨。
- 动作：`AN_Base_Idle`（3s）、`AN_Base_Walk`（1s）、`AN_Base_Run`（0.667s，20 帧双步循环）。跑步动作有交替腿摆、抬膝、摆臂和躯干前倾/回转。

## 后续角色如何选择套用

1. 在 Blender 打开 `AshenCharacterBase_v1.blend`（或复制它作为新角色的工作文件）。
2. 运行：

   ```bash
   blender -b tools/character-base/AshenCharacterBase_v1.blend --python tools/character-base/import_new_character.py -- --model path/to/new.glb --out tools/character-base/new_character.blend
   ```

   脚本会**先询问** `是否将新模型套用到通用基础建模骨骼与动作？[y/N]`；只有输入 yes/加 `--yes` 才会继续。它会把新网格规整到 1.80m、放到脚下 z=0、替换默认人偶，并用 Blender 自动权重绑定到 `ARM_AshenBase`，继承 Idle/Walk/Run。自动权重只是起点，复杂衣服/头发/手指仍需人工整理。
3. 如果回答 no，脚本直接取消节点，不修改基础资产。
4. 若只是新动作：以这套骨骼为骨架制作 Action，即可沿用同一命名和导出流程；若需要成为网页玩家角色，还需再加入 `game/characters/` 和角色选择/游戏 `PLAYABLE_CHARACTERS`，目前这一步刻意未做（用户要求通用建模不在角色预览展示）。

检查范围：生成脚本保存的 .blend 和 GLB 已回读验证（1 mesh / 23 joints / 3 actions）。`import_new_character.py` 的自动绑权流程在无新模型时未做实机验证，使用前请先在副本上确认权重；这不会影响当前网页游戏/角色预览。
