# Third-party notices

- **Three.js** r187 (MIT License) — https://github.com/mrdoob/three.js — local vendored copy under vendor/three/; modules used: three.core.js / three.module.js, GLTFLoader.js, RoomEnvironment.js, BufferGeometryUtils.js, SkeletonUtils.js.
- **RobotExpressive** (CC0 1.0 Universal) — model by Tomás Laulhé (Quaternius), modifications by Don McCurdy — game/assets/models/RobotExpressive.glb; source: Three.js examples examples/models/gltf/RobotExpressive; used in the character preview page, as an optional player avatar, and temporarily as the initial monster ("示警机器人") in the game (3 instances); no staff/attack animation was added.
- **Dania** character: Tripo-generated / Blender-edited non-commercial fan model for this course project; Wuthering Waves character design rights remain with Kuro Games.
- **New Q-version characters** (金发礼帽 / 薄荷发少女 / 羊角警员): generated with Tripo AI from reference images supplied by the user, then rigged/edited locally in Blender for this non-commercial course project; character designs remain with their original rights holders. Final game assets: game/assets/models/characters/{blonde,mint,ram}.glb. Tripo auto-rigging was used for skin weights, remapped to the project Ashen Base Rig.
- **Ashen Labyrinth maze and game UI**: project-original; procedural wall textures, ivy, torches and chests are generated at runtime in game/play/environment.js / game/play/play.js.
- **Procedural runtime environment**: no paid or third-party environment models/textures were added for the Voronoi walls, ivy, torches or chests.

- **Monster runtime, water bubbles and audio**: game/play/monsters.js, game/play/bubble.js, game/play/audio.js, game/data/monsters.json and the WAV files under game/assets/audio/ are project-original (audio synthesized with Python/NumPy by tools/qa-tools/generate_audio_assets.py). No third-party audio is bundled.
- **Monster archive page**: game/monsters/ is project-original; it renders the CC0 RobotExpressive model for the temporary monster.
