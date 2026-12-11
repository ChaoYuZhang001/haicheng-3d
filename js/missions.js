// Story missions. Protagonist 陈龙 returns to 海城 (a Shanghai-inspired city).
// Chapters 1-6 are here; 7-12 (stealth, escort, sniper, river chase, siege, helicopter finale) are in story2.js.
import * as THREE from 'three';
import { G, rpick } from './state.js';
import { Vehicle, steerTo, startTraffic, randomLaneSpot } from './vehicles.js';
import { Ped, LOOKS } from './actors.js';
import { groundY, CURB } from './world.js';
import { addPickup } from './fx.js';
import { sfx } from './audio.js';
import { ring, markerMat, cpMat, say, objective, dist, P, PP, later, clearTimers, tickTimers, spawnCar, spawnEnemy, npc, blipAt } from './mkit.js';
import { CHAPTERS2 } from './story2.js';
import { chapterIntro } from './cutscene.js';
import { spawnPlayer } from './spawnpoint.js';

// Mission giver spots (marker "M" on map), one per chapter
export const GIVERS = [
  { id: 0, name: '阿婆的面馆', who: '李阿婆', x: -306, z: -40 },
  { id: 1, name: '外滩·和平饭店', who: '周老板', x: -114, z: -250 },
  { id: 2, name: '陆家嘴·金融中心', who: '林静', x: 113, z: -190 },
  { id: 3, name: '老城厢·豫园', who: '王师傅', x: -140, z: 317.5 },
  { id: 4, name: '外高桥码头', who: '周老板', x: 556, z: 566 },
  { id: 5, name: '世纪公园', who: '林静', x: 556, z: -55 },
  { id: 6, name: '外高桥·保税区', who: '林静', x: 635.5, z: 694 },
  { id: 7, name: '老城厢·王师傅家', who: '王师傅', x: -225, z: 255 },
  { id: 8, name: '外滩·海关大楼', who: '周老板', x: -114.5, z: -190 },
  { id: 9, name: '十六铺码头', who: '林静', x: -79, z: 88 },
  { id: 10, name: '阿婆的面馆', who: '李阿婆', x: -306, z: -40 },
  { id: 11, name: '人民广场直升机坪', who: '王师傅', x: -470, z: -16 },
];

let giverMarks = [];
export function initMissions() {
  for (const gv of GIVERS) {
    const m = ring(gv.x, gv.z, 1.6);
    giverMarks.push(m);
  }
  refreshGivers();
}
export function refreshGivers() {
  giverMarks.forEach((m, i) => { m.visible = !G.mission && G.progress === i; });
}

// Each mission: list of stages. stage = {start(m), update(m,dt) -> true when done}
const MISSIONS = [
  { title: '第一章 · 归乡', reward: 1500, giver: 0, stages: [
    { start(m) {
      m.granny = npc(-306, -36, { skin: 0xe0b896, hair: 0x9a9a9a, top: 0x6b2e2e, bottom: 0x2a2a2a, female: true }, Math.PI);
      say('李阿婆', '阿龙，你总算回来了！三年没见，瘦了。', 4);
      later(() => say('李阿婆', '黑虎帮的人天天来面馆收保护费，这次又抢了我的收银箱，往外滩那边跑了。', 5), 4200);
      later(() => say('陈龙', '阿婆放心，我去拿回来。', 3), 9400);
      m.car = spawnCar('sedan', -330, -60, 0, 0x2b2f36); m.blip = blipAt(m.car.pos.x, m.car.pos.z, '#3ba7ff');
      objective('坐上门口的<b>车</b>（按 <kbd>F</kbd> 上车）');
    }, update(m) { m.blip = blipAt(m.car.pos.x, m.car.pos.z, '#3ba7ff'); return P().vehicle === m.car; } },
    { start(m) {
      m.thief = spawnCar('van', -210, -60, Math.PI, 0x8a8f96); m.thief.locked = true;
      const d = new Ped({ x: -210, z: -60, look: LOOKS.gang(), role: 'gang', weapon: 'pistol' }); d.vehicle = m.thief; d.mesh.visible = false; m.thief.driver = d; d.keep = true;
      m.thief.mode = 'mission'; m.thief.health = 700; m.thief.ai = {};
      m.path = [[-210, -770 + 110 * 4], [-100, -330], [-100, -550], [-210, -550], [-320, -550], [-320, -330], [-430, -330], [-430, -110], [-320, -110], [-210, -110], [-210, 0]];
      m.pi = 0; m.thief.missionAI = (v, dt) => {
        const [tx, tz] = m.path[m.pi % m.path.length];
        const d = steerTo(v, tx, tz, dt, 0.82);
        if (d < 14) m.pi++;
      };
      objective('追上抢劫犯的<b>面包车</b>，把它撞坏！');
      say('陈龙', '就是那辆灰色面包车！', 3);
    }, update(m) {
      m.blip = blipAt(m.thief.pos.x, m.thief.pos.z, '#ff3b3b');
      if (dist(m.thief.pos, PP().x, PP().z) > 420) return G.failMission('抢劫犯逃跑了');
      if (m.thief.health < 260 || m.thief.dead) {
        const v = m.thief; v.mode = 'free'; v.health = Math.max(v.health, 120); v.burning = false;
        const d = v.driver; v.driver = null; d.vehicle = null; d.pos.copy(v.pos).add(new THREE.Vector3(2.5, 0, 0)); d.mesh.visible = true; d.mood = 'flee'; d.fleeFrom = P(); G.peds.push(d); m.thiefPed = d; d.health = 40; d.keep = true;
        return true;
      }
    } },
    { start(m) { objective('劫匪下车逃跑了 —— <b>打倒</b>他拿回收银箱'); say('陈龙', '跑？跑得了吗？', 2.5); }, update(m) {
      const t = m.thiefPed; m.blip = blipAt(t.pos.x, t.pos.z, '#ff3b3b');
      if (t.dead) { m.box = addPickup('cash', t.pos.x, t.pos.y, t.pos.z, 300); return true; }
    } },
    { start(m) { objective('捡起<b>收银箱</b>'); }, update(m) { m.blip = blipAt(m.box.mesh.position.x, m.box.mesh.position.z, '#39d353'); return !m.box.active; } },
    { start(m) { objective('回到<b>阿婆的面馆</b>'); m.dest = ring(-306, -40, 3, cpMat); }, update(m) { m.blip = blipAt(-306, -40); if (dist(PP(), -306, -40) < 4 && (!P().vehicle || P().vehicle.speed < 3)) { G.scene.remove(m.dest); return true; } } },
    { start(m) { say('李阿婆', '好孩子！不过……黑虎帮不会善罢甘休的。去外滩找周老板吧，他当年是你爸的兄弟。', 6); m.endT = 6; }, update(m, dt) { return (m.endT -= dt) <= 0; } },
  ], cleanup(m) { m.granny?.remove(); m.thiefPed && (m.thiefPed.keep = false); if (m.thief) m.thief.keep = false; if (m.car) m.car.keep = false; } },

  { title: '第二章 · 外滩夜色', reward: 3000, giver: 1, stages: [
    { start(m) {
      m.boss = npc(-114, -246, { skin: 0xdcb08a, hair: 0x333333, top: 0xeeeeee, jacket: 0x1b1b1b, bottom: 0x1b1b1b, glasses: true }, -Math.PI / 2);
      say('周老板', '陈家的孩子？长得真像你爸。', 3.5);
      later(() => say('周老板', '黑虎帮今晚在北边的旧仓库交易军火。我需要有人去搅局。', 5), 3600);
      later(() => say('周老板', '后面箱子里有家伙，拿上。', 3), 8800);
      m.gun = addPickup('pistol', -114, CURB, -256, 60); m.gun2 = addPickup('armor', -114, CURB, -260);
      objective('拿起<b>手枪</b>和<b>防弹衣</b>');
    }, update(m) { m.blip = blipAt(-114, -256, '#ffd23b'); return !m.gun.active; } },
    { start(m) {
      const cx = -265, cz = -605; m.cx = cx; m.cz = cz;
      objective('前往虹口<b>旧仓库</b>'); m.blip = blipAt(cx, cz, '#ff3b3b');
    }, update(m) { return dist(PP(), m.cx, m.cz) < 70; } },
    { start(m) {
      m.enemies = [];
      const pts = [[-20, -10], [10, 15], [-15, 20], [25, -20], [0, 0], [-30, 5], [18, 30], [30, 5]];
      for (const [dx, dz] of pts) m.enemies.push(spawnEnemy(m.cx + dx * 0.9, m.cz + dz * 0.9, rpick(['pistol', 'pistol', 'smg']), 60));
      m.enemies.forEach((e) => { e.mood = 'fight'; e.target = P(); });
      m.van = spawnCar('van', m.cx + 5, m.cz - 30, 0, 0x2c2c33);
      objective(`消灭<b>黑虎帮</b>成员 (0/${m.enemies.length})`);
      say('陈龙', '人还不少。', 2);
    }, update(m) {
      const left = m.enemies.filter((e) => !e.dead).length;
      objective(`消灭<b>黑虎帮</b>成员 (${m.enemies.length - left}/${m.enemies.length})`);
      const e = m.enemies.find((x) => !x.dead); if (e) m.blip = blipAt(e.pos.x, e.pos.z, '#ff3b3b');
      return left === 0;
    } },
    { start(m) { objective('开走<b>军火车</b>，送到外滩和平饭店'); say('周老板(电话)', '干得漂亮！把那辆面包车开回来。', 3.5); }, update(m) {
      m.blip = P().vehicle === m.van ? blipAt(-100, -250, '#ffd23b') : blipAt(m.van.pos.x, m.van.pos.z, '#3ba7ff');
      if (m.van.dead) return G.failMission('军火车被毁了');
      if (P().vehicle === m.van && !m.dest) m.dest = ring(-100, -250, 4, cpMat);
      if (P().vehicle === m.van && dist(m.van.pos, -100, -250) < 6 && m.van.speed < 3) { G.scene.remove(m.dest); return true; }
    } },
  ], cleanup(m) { m.boss?.remove(); m.enemies?.forEach((e) => (e.keep = false)); if (m.van) m.van.keep = false; if (m.dest) G.scene.remove(m.dest); } },

  { title: '第三章 · 陆家嘴飙车', reward: 5000, giver: 2, stages: [
    { start(m) {
      m.lin = npc(113, -186, { skin: 0xf0d0b0, hair: 0x111111, top: 0xb33a3a, bottom: 0x111111, female: true, skirt: true }, Math.PI / 2);
      say('林静', '你就是陈龙？我叫林静，是记者。我在查黑虎帮背后的人。', 5);
      later(() => say('林静', '想要我的情报，先证明你够快。那辆跑车，环陆家嘴跑一圈，90 秒内。', 5.5), 5200);
      m.car = spawnCar('sports', 110, -200, Math.PI, 0xff6a00);
      objective('坐上<b>跑车</b>');
    }, update(m) { m.blip = blipAt(m.car.pos.x, m.car.pos.z, '#3ba7ff'); return P().vehicle === m.car; } },
    { start(m) {
      m.cps = [[100, -330], [100, -440], [210, -440], [320, -440], [430, -440], [430, -330], [430, -220], [430, -110], [320, -110], [320, 0], [210, 0], [100, 0], [100, -110], [100, -220]];
      m.ci = 0; m.time = 90; m.mark = ring(...m.cps[0], 6, cpMat); objective('按顺序通过<b>检查点</b>'); G.timer = m.time;
    }, update(m, dt) {
      m.time -= dt; G.timer = m.time;
      if (m.time <= 0) return G.failMission('超时了');
      if (m.car.dead) return G.failMission('跑车被毁了');
      const [x, z] = m.cps[m.ci]; m.blip = blipAt(x, z, '#ffd23b');
      if (dist(PP(), x, z) < 9) {
        sfx('checkpoint'); m.ci++; G.scene.remove(m.mark);
        if (m.ci >= m.cps.length) { G.timer = null; return true; }
        m.mark = ring(...m.cps[m.ci], 6, cpMat);
      }
      objective(`通过<b>检查点</b> ${m.ci}/${m.cps.length}`);
    } },
    { start(m) { say('林静(电话)', '有点本事。黑虎帮的老大叫"虎哥"，可他背后还有人——华盛集团的赵董。', 5.5); later(() => say('林静(电话)', '去豫园找王师傅，他知道更多。', 3.5), 5800); m.endT = 9; }, update(m, dt) { return (m.endT -= dt) <= 0; } },
  ], cleanup(m) { m.lin?.remove(); if (m.mark) G.scene.remove(m.mark); G.timer = null; if (m.car) m.car.keep = false; } },

  { title: '第四章 · 豫园旧事', reward: 4000, giver: 3, stages: [
    { start(m) {
      m.wang = npc(-140, 316, { skin: 0xd2a17a, hair: 0x777777, top: 0x2d2d2d, bottom: 0x2d2d2d }, 0);
      say('王师傅', '你爸当年就是因为不肯给华盛集团让地，才被人害死的。', 5);
      later(() => say('王师傅', '我有个证人，被他们关在老城厢。去把人救出来。', 4.5), 5200);
      m.cx = -265; m.cz = 385;
    }, update(m) { m.blip = blipAt(m.cx, m.cz, '#ff3b3b'); objective('前往<b>老城厢</b>救出证人'); return dist(PP(), m.cx, m.cz) < 60; } },
    { start(m) {
      m.enemies = [];
      for (let k = 0; k < 7; k++) m.enemies.push(spawnEnemy(m.cx + (Math.random() - 0.5) * 50, m.cz + (Math.random() - 0.5) * 50, rpick(['pistol', 'smg', 'shotgun']), 70));
      m.enemies.forEach((e) => { e.mood = 'fight'; e.target = P(); });
      m.witness = npc(m.cx, m.cz, { skin: 0xe8c4a0, hair: 0x222222, top: 0x5d7c4a, bottom: 0x2e2a26 });
      objective('消灭看守');
    }, update(m) {
      const left = m.enemies.filter((e) => !e.dead).length;
      objective(`消灭看守 (${m.enemies.length - left}/${m.enemies.length})`);
      const e = m.enemies.find((x) => !x.dead); if (e) m.blip = blipAt(e.pos.x, e.pos.z, '#ff3b3b');
      return left === 0;
    } },
    { start(m) { say('证人', '谢谢！快带我走，他们的人马上就到！', 3); objective('靠近<b>证人</b>'); }, update(m) { m.blip = blipAt(m.witness.pos.x, m.witness.pos.z, '#3ba7ff'); return P().pos.distanceTo(m.witness.pos) < 3; } },
    { start(m) {
      G.setWanted(2);
      m.witness.think = function (dt) { // follow the player
        const p = G.player; this.hidden = !!p.vehicle; if (p.vehicle) { this.pos.copy(p.vehicle.pos); return; } const d = this.pos.distanceTo(p.pos);
        if (d > 2.5) { const dx = p.pos.x - this.pos.x, dz = p.pos.z - this.pos.z; this.move(dx / d, dz / d, d > 6 ? 6 : 3.5, dt); this.heading = Math.atan2(dx, dz); } else this.move(0, 0, 0, dt);
        this.physics(dt);
      };
      objective('甩掉警察，把证人送到<b>豫园</b>');
    }, update(m) {
      m.blip = blipAt(-140, 317, '#ffd23b');
      if (!m.dest) m.dest = ring(-140, 317, 3, cpMat);
      if (G.wanted === 0 && dist(PP(), -140, 317) < 5) { G.scene.remove(m.dest); return true; }
      if (G.wanted > 0) objective('先<b>甩掉警察</b>（离开警察视线）');
      else objective('把证人送到<b>豫园</b>');
    } },
    { start(m) { say('王师傅', '好！有了证人，赵董的事就藏不住了。周老板说码头那边有大动作，去看看吧。', 5); m.endT = 5; }, update(m, dt) { return (m.endT -= dt) <= 0; } },
  ], cleanup(m) { m.wang?.remove(); m.witness?.remove(); m.enemies?.forEach((e) => (e.keep = false)); if (m.dest) G.scene.remove(m.dest); } },

  { title: '第五章 · 码头风暴', reward: 8000, giver: 4, stages: [
    { start(m) {
      say('周老板', '虎哥今晚亲自在码头接货。这是你报仇的机会。', 4);
      m.gun = addPickup('rifle', 560, CURB, 570, 120); m.gun2 = addPickup('health', 564, CURB, 570); m.gun3 = addPickup('armor', 568, CURB, 570);
      objective('拿起<b>步枪</b>，准备战斗');
    }, update(m) { m.blip = blipAt(560, 570); return !m.gun.active; } },
    { start(m) {
      m.cx = 600; m.cz = 595; m.enemies = [];
      for (let k = 0; k < 12; k++) m.enemies.push(spawnEnemy(m.cx + (Math.random() - 0.5) * 70, m.cz + (Math.random() - 0.5) * 30, rpick(['smg', 'rifle', 'shotgun', 'pistol']), 80));
      m.boss = spawnEnemy(m.cx + 20, m.cz + 30, 'rifle', 400, { top: 0x7a1010, jacket: 0x111111, bottom: 0x111111, glasses: true, female: false });
      m.boss.armor = 100;
      m.enemies.forEach((e) => { e.mood = 'fight'; e.target = P(); }); m.boss.mood = 'fight'; m.boss.target = P();
      say('虎哥', '陈家的小崽子？今天就送你去见你爸！', 3.5);
      objective('消灭<b>虎哥</b>和他的手下');
    }, update(m) {
      const left = m.enemies.filter((e) => !e.dead).length;
      m.blip = m.boss.dead ? (left ? blipAt(m.enemies.find((e) => !e.dead).pos.x, m.enemies.find((e) => !e.dead).pos.z, '#ff3b3b') : null) : blipAt(m.boss.pos.x, m.boss.pos.z, '#ff3b3b');
      objective(`${m.boss.dead ? '虎哥已死 · ' : '击败<b>虎哥</b> · '}手下剩余 ${left}`);
      return m.boss.dead && left <= 2;
    } },
    { start(m) {
      say('陈龙', '……爸，第一笔账算清了。', 3);
      later(() => say('林静(电话)', '赵董坐车往世纪公园方向跑了！他的保镖车队在保护他。', 4.5), 3200);
      m.endT = 7;
    }, update(m, dt) { return (m.endT -= dt) <= 0; } },
  ], cleanup(m) { m.enemies?.forEach((e) => (e.keep = false)); if (m.boss) m.boss.keep = false; } },

  { title: '第六章 · 世纪车队', reward: 12000, giver: 5, stages: [
    { start(m) {
      say('林静', '赵董的车队要从这里经过逃往机场。拦下他——证据我已经发给警方了。', 5);
      m.car = spawnCar('suv', 550, -70, Math.PI, 0x111214); m.car.health = 2500;
      objective('上<b>车</b>，拦截赵董的车队');
    }, update(m) { m.blip = blipAt(m.car.pos.x, m.car.pos.z, '#3ba7ff'); return !!P().vehicle; } },
    { start(m) {
      m.convoy = [];
      const types = ['suv', 'sedan', 'suv'];
      types.forEach((t, i) => {
        const v = spawnCar(t, 647, -330 + i * 12, 0, 0x111111); v.mode = 'mission'; v.health = i === 1 ? 1600 : 900; v.ai = {};
        const d = new Ped({ x: v.pos.x, z: v.pos.z, look: LOOKS.gang(), role: 'gang', weapon: 'smg' }); d.vehicle = v; d.mesh.visible = false; v.driver = d; d.keep = true;
        v.locked = true;
        m.convoy.push(v);
      });
      m.vip = m.convoy[1];
      const route = [[650, -220], [650, 0], [650, 220], [760, 220], [760, 440], [650, 440], [650, 660], [540, 660], [430, 660], [430, 440], [430, 220], [540, 220], [540, -110], [650, -110]];
      m.convoy.forEach((v, i) => { v.ri = 0; v.missionAI = (vv, dt) => {
        const [tx, tz] = route[vv.ri % route.length]; const d = steerTo(vv, tx, tz, dt, 0.8); if (d < 14) vv.ri++;
        // escorts shoot
        if (vv !== m.vip && vv.pos.distanceTo(PP()) < 35 && Math.random() < dt * 2) {
          const o = vv.pos.clone().add(new THREE.Vector3(0, 1.4, 0)), dir = PP().clone().add(new THREE.Vector3(0, 1, 0)).sub(o).normalize();
          vv.driver.fire(dir, o.addScaledVector(dir, 2.6));
        }
      }; });
      say('陈龙', '赵董，你跑不掉的。', 2.5);
      objective('摧毁<b>赵董的车</b>（红色标记）');
      m.time = 240; G.timer = m.time;
    }, update(m, dt) {
      m.time -= dt; G.timer = m.time; if (m.time <= 0) return G.failMission('赵董逃走了');
      m.blip = blipAt(m.vip.pos.x, m.vip.pos.z, '#ff3b3b');
      m.extraBlips = m.convoy.filter((v) => v !== m.vip && !v.dead).map((v) => blipAt(v.pos.x, v.pos.z, '#ff8a3b'));
      if (m.vip.health < 300 || m.vip.dead) {
        G.timer = null; m.extraBlips = null;
        const v = m.vip; v.mode = 'free'; v.burning = false; v.health = Math.max(v.health, 100);
        const d = v.driver; v.driver = null; d.vehicle = null; d.pos.copy(v.pos).add(new THREE.Vector3(-2.5, 0, 0)); d.mesh.visible = true; G.peds.push(d);
        m.zhao = new Ped({ x: v.pos.x + 2.5, z: v.pos.z, look: { top: 0xeeeeee, jacket: 0x3a3a46, bottom: 0x3a3a46, hair: 0x555555, glasses: true, female: false }, role: 'gang', weapon: 'pistol', health: 150 });
        m.zhao.keep = true; m.zhao.mood = 'flee'; m.zhao.fleeFrom = P(); G.peds.push(m.zhao);
        d.mood = 'fight'; d.target = P();
        return true;
      }
    } },
    { start(m) { say('赵董', '你知道我是谁吗？！海城是我的！', 3); objective('抓住<b>赵董</b>'); }, update(m) {
      m.blip = blipAt(m.zhao.pos.x, m.zhao.pos.z, '#ff3b3b');
      if (m.zhao.dead) return true;
    } },
    { start(m) {
      G.setWanted(0);
      say('林静(电话)', '结束了……至少华盛集团完了，警方已经查封了他们的总部。', 4.5);
      later(() => say('陈龙', '可我总觉得，事情没这么简单。', 3.5), 4800);
      later(() => say('林静(电话)', '你的直觉没错：赵董的账本不见了。明晚来外高桥保税区找我。', 5), 8600);
      m.endT = 14;
    }, update(m, dt) { return (m.endT -= dt) <= 0; } },
  ], cleanup(m) { m.convoy?.forEach((v) => { v.keep = false; v.locked = false; }); if (m.zhao) m.zhao.keep = false; if (m.car) m.car.keep = false; G.timer = null; } },
  ...CHAPTERS2,
];
export const MISSION_TITLES = MISSIONS.map((m) => m.title);

G.progress = 0;
export function startMission(i) {
  const def = MISSIONS[i]; if (!def) return;
  const m = { def, si: 0, blip: null };
  G.mission = m; G.retry = null; refreshGivers();
  def.stages[0].start(m);
  // a short letterboxed shot of the hero and whoever gives the job, with the chapter title
  const speaker = G.peds.filter((p) => p.role === 'mission' && !p.dead && p.pos.distanceTo(P().pos) < 9).sort((a, b) => a.pos.distanceTo(P().pos) - b.pos.distanceTo(P().pos))[0];
  if (!P().vehicle && !def.noIntro) chapterIntro(def.title, speaker); else G.banner?.(def.title, '任务开始');
}
G.failMission = (why) => {
  const m = G.mission; if (!m) return false;
  clearTimers();
  try { m.def.cleanup(m); } catch (e) { console.error(e); } G.mission = null; G.timer = null;
  sfx('fail'); G.banner?.('任务失败', `${why} · ${document.body.classList.contains('touch') ? '点上方「重试任务」' : '按 Y 重试'}`, '#ff4040'); objective(''); refreshGivers();
  G.retry = { i: G.progress, t: 20 };
  return false;
};
// Y after a failure: back to where the chapter starts and straight into it
export function retryMission() {
  const r = G.retry, p = P(); if (!r || G.mission || p.dead || G.cutscene) return;
  const gv = GIVERS[r.i]; if (!gv) return;
  if (p.vehicle) { const v = p.vehicle; v.dismount(); v.driver = null; v.mode = 'free'; p.vehicle = null; p.mesh.visible = true; }
  G.setWanted(0);
  spawnPlayer(p, gv.x, gv.z, { min: 0 }); // free pavement by the giver, facing the street
  G.fade?.();
  startMission(r.i);
}
function passMission() {
  const m = G.mission; m.def.cleanup(m); G.mission = null; clearTimers();
  G.money += m.def.reward; G.progress++; G.stats.missions++;
  sfx('mission'); G.banner?.('任务完成', `+¥${m.def.reward}`, '#ffd23b'); objective('');
  refreshGivers();
  if (G.progress >= MISSIONS.length) later(() => G.banner?.('海城风云 · 完', `${G.endingName ? G.endingName + ' · ' : ''}感谢游玩！城市仍可自由探索`, '#ffd23b'), 4500);
  else { const next = GIVERS[G.progress]; later(() => next && G.toast?.(`新任务：${next.name}（地图黄色 M）`), 3500); }
  G.save?.();
}

export function updateMissions(dt) {
  tickTimers(dt);
  if (G.retry && (G.retry.t -= dt) <= 0) G.retry = null;
  giverMarks.forEach((g) => g.children[0] && (g.children[0].material.opacity = 0.25 + Math.sin(G.time * 4) * 0.1));
  if (!G.mission) {
    const gv = GIVERS[G.progress];
    if (gv && !P().dead && !G.cutscene && dist(PP(), gv.x, gv.z) < 2.5 && !P().vehicle) startMission(G.progress);
    return;
  }
  const m = G.mission, st = m.def.stages[m.si];
  try {
    const r = st.update(m, dt);
    if (r === true && G.mission === m) {
      m.si++;
      if (m.si >= m.def.stages.length) passMission();
      else m.def.stages[m.si].start(m);
    }
  } catch (e) { // a scripting bug ends the chapter (retry with Y) instead of stopping the whole game
    console.error(e);
    if (G.mission === m) { try { G.failMission('任务出错了'); } catch (e2) { console.error(e2); G.mission = null; } }
  }
}
export function missionBlips() {
  if (G.mission) { const b = []; if (G.mission.blip) b.push(G.mission.blip); if (G.mission.extraBlips) b.push(...G.mission.extraBlips); return b; }
  const gv = GIVERS[G.progress]; return gv ? [{ x: gv.x, z: gv.z, color: '#ffd23b', label: 'M' }] : [];
}
export function onPlayerDied() { if (G.mission) G.failMission('你倒下了'); }
