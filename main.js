import OBR, { buildShape } from "https://cdn.jsdelivr.net/npm/@owlbear-rodeo/sdk@3.1.0/+esm";
const KEY = "com.vadim.combat/list";
const SAVED = "com.vadim.combat/saved";
let saved = {};
const $ = id => document.getElementById(id);
let data = { round: 1, turn: null, list: [] };

const sorted = () => [...data.list].sort((a, b) => b.init - a.init);

async function save() {
  render();
  try {
    for (const u of data.list) {
      if (u.name) saved[u.name.toLowerCase()] = { hp: u.hp, max: u.max, ac: u.ac, hero: !!u.hero };
    }
    await OBR.room.setMetadata({ [KEY]: data, [SAVED]: saved });
  } catch {
    $("info").textContent = "Не сохранилось: возможно, в комнате кончилось место. Удалите лишних персонажей.";
  }
}

function field(unit, prop) {
  const el = document.createElement("input");
  el.value = unit[prop];
  if (prop === "name") { el.placeholder = "Имя"; el.style.textAlign = "left"; }
  el.onchange = () => {
    const u = data.list.find(x => x.id === unit.id);
    if (!u) return;
    const text = el.value.trim();
    if (prop === "name") { u.name = text; Object.assign(u, saved[text.toLowerCase()]); }
    else {
      const n = Number(text.replace(",", "."));
      if (!text || !Number.isFinite(n)) { el.value = u[prop]; return; }
      u[prop] = Math.round(prop === "hp" && /^[+-]/.test(text) ? u.hp + n : n);
    }
    save();
  };
  el.onkeydown = e => { if (e.key === "Enter") el.blur(); };
  el.onblur = () => setTimeout(render, 100);
  return el;
}

function roll(id) {
  const unit = data.list.find(x => x.id === id);
  if (!unit) return;
  const name = unit.name;
  const die = 1 + crypto.getRandomValues(new Uint32Array(1))[0] % 20;
  const bonus = Math.round(Number($("bonus").value) || 0);
  const line = document.createElement("div");
  const note = die === 20 ? " — крит!" : die === 1 ? " — провал!" : "";
  line.textContent = `🎲 ${label(unit) || "Без имени"}: ${die}${bonus ? (bonus > 0 ? " + " : " − ") + Math.abs(bonus) + " = " + (die + bonus) : ""}${note}`;
  $("rolls").prepend(line);
  if ($("toInit").checked) { unit.init = die + bonus; save(); }
  while ($("rolls").children.length > 4) $("rolls").lastChild.remove();
}

function render() {
  if (document.activeElement?.tagName === "INPUT") return;
  numberUnits();
  $("round").textContent = "Раунд " + data.round;
  $("list").replaceChildren(...sorted().map(unit => {
    const del = document.createElement("button");
    del.textContent = "✕";
    del.title = "Удалить";
    del.onclick = () => { data.list = data.list.filter(x => x.id !== unit.id); save(); };
    const dice = document.createElement("button");
    dice.textContent = "🎲";
    dice.title = "Бросить d20";
    dice.style.padding = "4px";
    dice.onclick = () => roll(unit.id);
    const star = document.createElement("button");
    star.textContent = unit.hero ? "★" : "☆";
    star.title = "Герой: не убирать после боя";
    star.style.padding = "4px 0";
    star.onclick = () => {
      const u = data.list.find(x => x.id === unit.id);
      if (u) { u.hero = !u.hero; save(); }
    };
    const make = (tag, cls) => { const el = document.createElement(tag); el.className = cls; return el; };
    const card = make("div", "card" + (unit.id === data.turn ? " turn" : "") + (unit.hp <= 0 ? " dead" : ""));
    const top = make("div", "top");
    const pen = make("button", "");
    pen.textContent = "✎";
    pen.title = "Переименовать";
    let name;
    if (!unit.name || unit.id === editing) {
      name = field(unit, "name");
      name.addEventListener("blur", () => { editing = null; });
    } else {
      name = make("button", "who");
      name.textContent = label(unit);
      name.title = "Показать на карте";
      name.onclick = () => focusUnit(unit).catch(() => { $("info").textContent = "Не получилось показать токен."; });
    }
    pen.onclick = () => { editing = unit.id; render(); $("list").querySelector("input[placeholder='Имя']")?.focus(); };
    top.append(star, name, pen, dice, del);
    const stats = make("div", "stats");
    for (const [prop, title] of [["init", "Инициатива"], ["hp", "HP"], ["max", "Макс. HP"], ["ac", "КД"]]) {
      const box = make("div", ""), caption = make("span", "");
      caption.textContent = title;
      box.append(caption, field(unit, prop));
      stats.append(box);
    }
    const bar = make("div", "bar"), fill = make("i", "");
    const ratio = unit.max > 0 ? Math.max(0, Math.min(1, unit.hp / unit.max)) : 0;
    fill.style.width = ratio * 100 + "%";
    fill.style.background = ratio > 0.5 ? "#4caf50" : ratio > 0.25 ? "#f0a020" : "#e53935";
    bar.append(fill);
    card.append(top, stats, bar);
    return card;
  }));
}

let editing = null;
const same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
const twins = unit => data.list.filter(u => unit.name && same(u.name, unit.name));
const label = unit => twins(unit).length > 1 ? `${unit.name} ${unit.num}` : unit.name;
// Одинаковым именам раздаём номера; номер не меняется, когда кто-то выбывает.
function numberUnits() {
  for (const unit of data.list) {
    const group = twins(unit);
    if (group.length < 2) continue;
    if (unit.numFor === unit.name.toLowerCase() && unit.num) continue;
    const used = group.filter(u => u !== unit && u.numFor === unit.name.toLowerCase()).map(u => u.num);
    let n = 1;
    while (used.includes(n)) n++;
    unit.num = n;
    unit.numFor = unit.name.toLowerCase();
  }
}

// Камера плавно переезжает к токену, он на пару секунд подсвечивается.
async function focusUnit(unit) {
  const tokens = await OBR.scene.items.getItems(i => i.type === "IMAGE");
  const named = tokens.filter(i => same(i.text?.plainText || i.name, unit.name));
  const token = tokens.find(i => i.id === unit.id) ?? named[(unit.num || 1) - 1] ?? named[0];
  if (!token) { $("info").textContent = "Токен не найден: имя должно совпадать с именем токена."; return; }
  const box = await OBR.scene.items.getItemBounds([token.id]);
  const [w, h, scale] = await Promise.all([OBR.viewport.getWidth(), OBR.viewport.getHeight(), OBR.viewport.getScale()]);
  await OBR.viewport.animateTo({ scale, position: { x: w / 2 - box.center.x * scale, y: h / 2 - box.center.y * scale } });
  const size = Math.max(box.width, box.height) * 1.5;
  const ring = buildShape().shapeType("CIRCLE").position(box.center).width(size).height(size)
    .fillOpacity(0).strokeColor("#4fd2ff").strokeWidth(size * 0.07).layer("POINTER").locked(true).disableHit(true).build();
  await OBR.scene.local.addItems([ring]);
  setTimeout(() => OBR.scene.local.deleteItems([ring.id]), 2200);
}

let armed = null;
const disarm = () => { clearTimeout(armed); armed = null; $("clear").textContent = "Убрать монстров"; };
// Два нажатия вместо confirm(), чтобы не снести список случайно.
$("clear").onclick = () => {
  if (!data.list.some(u => u.hero)) {
    $("info").textContent = "Сначала отметьте героев звёздочкой ☆.";
    return;
  }
  if (!armed) {
    $("clear").textContent = "Точно убрать? Нажмите ещё раз";
    armed = setTimeout(disarm, 3000);
    return;
  }
  disarm();
  // В памяти по имени монстры снова получают полное HP.
  for (const u of data.list) {
    const record = saved[u.name.toLowerCase()];
    if (!u.hero && record) record.hp = record.max;
  }
  data.list = data.list.filter(u => u.hero);
  data.round = 1;
  data.turn = null;
  $("toInit").checked = true;
  save();
};
$("add").onclick = () => {
  data.list.push({ id: Date.now().toString(36), name: "", init: 0, hp: 10, max: 10, ac: 10 });
  save();
};
$("next").onclick = () => {
  const list = sorted();
  if (!list.length) return;
  const n = list.findIndex(x => x.id === data.turn) + 1;
  if (n >= list.length) data.round++;
  data.turn = list[n % list.length].id;
  $("toInit").checked = false;
  save();
};
$("reset").onclick = () => { $("toInit").checked = true; data.round = 1; data.turn = null; save(); };

OBR.onReady(async () => {
  if ((await OBR.player.getRole()) !== "GM") {
    document.body.textContent = "Трекер доступен только мастеру.";
    return;
  }
  const load = m => { data = m[KEY] ?? data; saved = m[SAVED] ?? saved; render(); };
  OBR.room.onMetadataChange(load);
  load(await OBR.room.getMetadata());
  if (data.turn) $("toInit").checked = false;
});
