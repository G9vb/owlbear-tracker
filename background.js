import OBR, { buildShape } from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.1.0/+esm";
const KEY = "com.vadim.combat/list";
const SAVED = "com.vadim.combat/saved";
const RING = "com.vadim.combat/ring";
let shown = null, queue = Promise.resolve();

async function showTurn(data, moveCamera) {
  if (!(await OBR.scene.isReady())) return;
  const gm = (await OBR.player.getRole()) === "GM";
  const unit = data?.list.find(u => u.id === data.turn);
  const key = unit ? unit.id : null;
  if (key === shown) return;
  const old = await OBR.scene.local.getItems(i => RING in i.metadata);
  if (old.length) await OBR.scene.local.deleteItems(old.map(i => i.id));
  shown = key;
  if (!unit) return;
  const nameOf = i => (i.text?.plainText || i.name).trim().toLowerCase();
  const items = await OBR.scene.items.getItems(i => i.type === "IMAGE" && (gm || i.visible));
  const token = items.find(i => i.id === unit.id) ?? items.find(i => unit.name && nameOf(i) === unit.name.toLowerCase());
  if (!token) return;
  const box = await OBR.scene.items.getItemBounds([token.id]);
  const size = Math.max(box.width, box.height) * 1.25;
  await OBR.scene.local.addItems([
    buildShape().shapeType("CIRCLE").width(size).height(size).position(box.center)
      .fillColor("#ffd400").fillOpacity(0.2).strokeColor("#ffd400").strokeOpacity(1).strokeWidth(size * 0.06)
      .attachedTo(token.id).layer("ATTACHMENT").locked(true).disableHit(true)
      .metadata({ [RING]: true }).build()
  ]);
  if (gm && moveCamera) {
    const [w, h, scale] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight(), OBR.viewport.getScale()]);
    await OBR.viewport.animateTo({ scale, position: { x: w / 2 - box.center.x * scale, y: h / 2 - box.center.y * scale } });
  }
}

const HP = "com.vadim.combat/hp";
let drawn = null;

// Полоски HP: у всех, но только на токенах, видимых игрокам.
async function showHp(data) {
  if (!(await OBR.scene.isReady())) return;
  const nameOf = i => (i.text?.plainText || i.name).trim().toLowerCase();
  const tokens = await OBR.scene.items.getItems(i => i.type === "IMAGE");
  const found = [];
  for (const u of data?.list ?? []) {
    const token = tokens.find(i => i.id === u.id) ?? tokens.find(i => u.name && nameOf(i) === u.name.toLowerCase());
    if (token && token.visible && u.max > 0) found.push({ token, ratio: Math.min(1, Math.max(0, u.hp / u.max)) });
  }
  const key = JSON.stringify(found.map(f => [f.token.id, f.ratio, f.token.scale]));
  if (key === drawn) return;
  const bars = [];
  for (const { token, ratio } of found) {
    const box = await OBR.scene.items.getItemBounds([token.id]);
    const width = box.width * 0.7, height = Math.max(box.height * 0.07, 4);
    const position = { x: box.center.x - width / 2, y: box.max.y - height };
    const bar = (w, color, opacity, z) => buildShape().shapeType("RECTANGLE")
      .width(w).height(height).position(position)
      .fillColor(color).fillOpacity(opacity).strokeOpacity(0).strokeWidth(0)
      .attachedTo(token.id).disableAttachmentBehavior(["ROTATION", "SCALE"])
      .layer("ATTACHMENT").zIndex(z).locked(true).disableHit(true)
      .metadata({ [HP]: true }).build();
    const now = Date.now();
    bars.push(bar(width, "#000000", 0.65, now));
    if (ratio > 0) bars.push(bar(width * ratio, ratio > 0.5 ? "#4caf50" : ratio > 0.25 ? "#f0a020" : "#e53935", 1, now + 1));
  }
  const old = await OBR.scene.local.getItems(i => HP in i.metadata);
  if (old.length) await OBR.scene.local.deleteItems(old.map(i => i.id));
  if (bars.length) await OBR.scene.local.addItems(bars);
  drawn = key;
}

const update = (data, move) => {
  queue = queue.then(() => showTurn(data, move)).catch(console.error).then(() => showHp(data)).catch(console.error);
};
const refresh = async () => { shown = null; drawn = null; update((await OBR.room.getMetadata())[KEY], false); };

OBR.onReady(() => {
  OBR.room.onMetadataChange(meta => update(meta[KEY], true));
  OBR.scene.items.onChange(() => {
    queue = queue.then(async () => showHp((await OBR.room.getMetadata())[KEY])).catch(console.error);
  });
  OBR.scene.onReadyChange(ready => { if (ready) refresh(); });
  refresh();
  OBR.contextMenu.create({
    id: "com.vadim.combat/add",
    icons: [{ icon: new URL("icon.svg", location.href).pathname, label: "Добавить в бой",
      filter: { roles: ["GM"], every: [{ key: "type", value: "IMAGE" }] } }],
    async onClick(ctx) {
      const meta = await OBR.room.getMetadata();
      const data = meta[KEY] ?? { round: 1, turn: null, list: [] };
      const saved = meta[SAVED] ?? {};
      for (const item of ctx.items) {
        if (data.list.some(u => u.id === item.id)) continue;
        const name = (item.text?.plainText || item.name).trim();
        data.list.push({ id: item.id, name, init: 0, hp: 10, max: 10, ac: 10, ...saved[name.toLowerCase()] });
      }
      await OBR.room.setMetadata({ [KEY]: data });
    }
  });
});
