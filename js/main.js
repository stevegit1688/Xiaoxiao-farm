// 消消农场 — 微信小游戏版(原创品牌与美术)
// 牌面:26 个英文字母 + 美国食物饮料图标(Canvas 手绘,无真人照片/无品牌标志/无复制素材)。
// 玩法:点没被压住的牌进 7 格槽,同图案自动归组,三张相同消除;槽塞满就输。
// 小游戏没有 DOM/CSS,全部界面用 Canvas 画;竖屏单屏。
// 共 100 关,难度渐进:牌数 36→168、图案 4→16 种、层数 3→5、
// 第 15 关起两侧出现竖排牌堆并逐渐变高。通关解锁下一关,进度本地存档,
// 左上角「选关」可重玩已解锁关卡。
// 道具(每关重置):撤回 x3、移出到暂存区 x1(点暂存牌可放回槽位)、洗牌 x2。

// ---------- 画布 ----------
var sys = wx.getSystemInfoSync();
var W = sys.windowWidth;
var H = sys.windowHeight;
var DPR = sys.pixelRatio || 1;
var SAFE_TOP = (sys.safeArea && sys.safeArea.top) ? sys.safeArea.top : 20;
var canvas = wx.createCanvas();
canvas.width = W * DPR;
canvas.height = H * DPR;
var ctx = canvas.getContext('2d');
ctx.scale(DPR, DPR);

// ---------- 配色(天空蓝 + 奶油牌面) ----------
var C = {
  bgTop: '#7ec8e3', bgBot: '#2b5ea7',
  card: '#fffdf4', cardEdge: '#d8cfae', cardShadow: 'rgba(18,42,84,0.35)',
  covered: 'rgba(24,48,92,0.55)',
  ink: '#17335e', soft: '#4a6a96', white: '#ffffff',
  tray: 'rgba(255,253,244,0.92)', traySlot: '#e9e2c8',
  btn: '#fffdf4', btnEdge: '#b9d2e8', btnOff: 'rgba(255,253,244,0.45)',
  accent: '#d63a2f', accentDeep: '#a8261d',
  dim: 'rgba(14,32,64,0.55)',
  lockCell: 'rgba(255,253,244,0.35)'
};

// 牌面池共 38 种:26 个英文字母(粗体彩字)+ 12 种美国食物饮料图标(Canvas 手绘,
// 通用造型,无品牌标志)。每关从池里抽 patterns 种(字母/食物各半,随关卡轮换),
// 前期种类少、后期种类多,26 个字母在各关轮流出现。
// 相似字母(O/Q、I/L、M/N、U/V)特意配了差异明显的颜色,方便区分。
var LETTER_COLORS = {
  A:'#d63a2f', B:'#1f6fd6', C:'#1e9e57', D:'#e8762d', E:'#8b3fd9',
  F:'#0d9488', G:'#c2187a', H:'#b8860b', I:'#e91e63', J:'#3949ab',
  K:'#00897b', L:'#5e35b1', M:'#c62828', N:'#1565c0', O:'#ef6c00',
  P:'#6a1b9a', Q:'#2e7d32', R:'#ad1457', S:'#0277bd', T:'#558b2f',
  U:'#d84315', V:'#283593', W:'#00838f', X:'#7b1fa2', Y:'#9e9d24',
  Z:'#4e342e'
};
var FOODS = ['burger','hotdog','pizza','fries','donut','coffee',
             'soda','milkshake','icecream','popcorn','pancakes','pretzel'];
var FACES = [];
(function () {
  var letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  for (var i = 0; i < 26; i++) {
    FACES.push({ kind: 'letter', ch: letters[i], color: LETTER_COLORS[letters[i]] });
  }
  for (var j = 0; j < FOODS.length; j++) {
    FACES.push({ kind: 'icon', icon: FOODS[j] });
  }
})();
// FACES 下标:0-25 为字母 A-Z,26-37 为食物饮料

// 本关抽哪些牌面:字母/食物各半,起始位置随关卡轮换,保证混搭且字母全覆盖
function levelFaces(level, patterns) {
  var nFood = Math.floor(patterns / 2);
  var nLetter = patterns - nFood;
  var picked = [];
  var lStart = ((level - 1) * 5) % 26;
  var fStart = ((level - 1) * 3) % FOODS.length;
  for (var i = 0; i < nLetter; i++) picked.push((lStart + i) % 26);
  for (var j = 0; j < nFood; j++) picked.push(26 + ((fStart + j) % FOODS.length));
  return picked;
}

var TOTAL_LEVELS = 100;

// ---------- 关卡难度曲线 ----------
// 第 1 关固定热身(36 张/4 种图案);之后牌面尺寸、层数、图案数、
// 两侧牌堆高度随关卡平滑增长,第 100 关 168 张/16 种图案/5 层。
// 列数最多 6 列(牌面更大),牌数靠更高的两侧牌堆补齐,难度不变。
function levelConfig(level) {
  var t = (level - 1) / (TOTAL_LEVELS - 1); // 0..1
  return {
    cols: 5 + (level > 6 ? 1 : 0),                                // 5→6
    rows: 4 + Math.floor(t * 3.99),                               // 4→7
    layers: 3 + (level > 30 ? 1 : 0) + (level > 65 ? 1 : 0),      // 3→4→5
    patterns: 4 + Math.round(12 * t),                             // 4→16
    stackEach: level < 15 ? 0 : 6 + Math.round(24 * (level - 15) / 85) // 0→6→30
  };
}

function difficultyTag(level) {
  if (level <= 5) return '热身';
  if (level <= 25) return '简单';
  if (level <= 50) return '进阶';
  if (level <= 75) return '困难';
  if (level < 100) return '地狱';
  return '终极地狱';
}

// ---------- 进度存档 ----------
var unlocked = 1; // 已解锁的最高关卡
try {
  var saved = wx.getStorageSync('xxfarm_unlocked');
  if (saved && saved >= 1 && saved <= TOTAL_LEVELS) unlocked = saved;
} catch (e) { /* 存档不可用时从第 1 关开始 */ }
function saveUnlocked() {
  try { wx.setStorageSync('xxfarm_unlocked', unlocked); } catch (e) {}
}

// ---------- 布局 ----------
var TILE = 0;          // 牌边长(按关卡算)
var boardTop = 0;      // 牌面区域顶部
var trayY = 0;         // 槽位 y
var holdY = 0;         // 暂存区 y
var btnY = 0;          // 道具按钮 y

function layout(cfg) {
  // 槽位:7 格,底部上方(槽位牌也放大)
  var slotW = Math.min(50, (W - 32) / 7);
  btnY = H - 52;
  trayY = btnY - 58;
  holdY = trayY - 56;
  boardTop = SAFE_TOP + 88;
  var boardH = holdY - boardTop - 8;
  // 牌面尽量占满宽度:有牌堆时总宽 = 主牌面 cols 列 + 两侧各 1 列;
  // 无牌堆时主牌面 + 上层四分之一格错位
  var widthUnits = cfg.cols + (cfg.stackEach > 0 ? 2 : 0.35);
  // 高度也要装得下两侧牌堆(每张露出 0.34 格)
  var stackUnits = cfg.stackEach > 0 ? 1.4 + (cfg.stackEach - 1) * 0.34 : 0;
  var heightUnits = Math.max(cfg.rows + 1.2, stackUnits);
  TILE = Math.min((W - 8) / widthUnits, boardH / heightUnits);
  // 牌面在可用高度里略居中(宽度受限时不贴顶);牌堆高度也算进去
  var usedH = Math.max(cfg.rows + (cfg.layers - 1) * 0.45, stackUnits) * TILE;
  if (usedH < boardH) boardTop += (boardH - usedH) / 3;
  return slotW;
}

// ---------- 状态 ----------
var screen = 'game';   // 'game' | 'select'
var selectPage = 0;    // 选关页码(每页 25 关,共 4 页)
var S = null;
function newState(level) {
  return {
    level: level,
    tiles: [],        // {id,type,x,y,layer,stack,gone}
    tray: [],         // tile ids(按归组顺序)
    holding: [],      // tile ids
    history: [],      // {id, from:'board'|'holding', cleared:[ids]|null}
    undoLeft: 3, moveOutLeft: 1, shuffleLeft: 2,
    startAt: Date.now(), endAt: 0,
    over: null,       // null | 'win' | 'lose'
    msg: '', msgUntil: 0,
    total: 0
  };
}

// ---------- 牌面生成(保证三张一组) ----------
function shuffleArr(a) {
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function buildLevel(level) {
  level = Math.max(1, Math.min(TOTAL_LEVELS, level));
  var cfg = levelConfig(level);
  var slotW = layout(cfg);
  S = newState(level);
  S.slotW = slotW;
  screen = 'game';
  var spots = []; // {x,y,layer,stack}
  var cx = W / 2;
  if (level === 1) {
    // 层0:5x4=20;层1:4x3=12(半格错位);层2:2x2=4 → 36
    addGrid(spots, cx, boardTop, 5, 4, 0, 0);
    addGrid(spots, cx, boardTop, 4, 3, 1, 0.5);
    addGrid(spots, cx, boardTop, 2, 2, 2, 1);
  } else {
    // 每上一层横竖各缩一格并向下错位,形成层层半压
    for (var layer = 0; layer < cfg.layers; layer++) {
      var cols = Math.max(2, cfg.cols - layer);
      var rows = Math.max(2, cfg.rows - layer);
      addGrid(spots, cx, boardTop, cols, rows, layer, layer * 0.45);
    }
    if (cfg.stackEach > 0) {
      addStack(spots, 4, boardTop + TILE * 0.4, cfg.stackEach, 'L');
      addStack(spots, W - 4 - TILE, boardTop + TILE * 0.4, cfg.stackEach, 'R');
    }
    // 总数凑成 3 的倍数:从最高层牌面尾部削掉多余的
    while (spots.length % 3 !== 0) {
      var cut = -1, maxLayer = -1;
      for (var i = 0; i < spots.length; i++) {
        if (!spots[i].stack && spots[i].layer >= maxLayer) {
          maxLayer = spots[i].layer; cut = i;
        }
      }
      spots.splice(cut, 1);
    }
  }
  var n = spots.length;
  // 按「三张一组」分配图案:每种图案数量必为 3 的倍数
  var faceSet = levelFaces(level, cfg.patterns);
  var triples = [];
  for (var k = 0; k < n / 3; k++) triples.push(faceSet[k % cfg.patterns]);
  shuffleArr(triples);
  var types = [];
  triples.forEach(function (tp) { types.push(tp, tp, tp); });
  shuffleArr(types);
  for (var j = 0; j < n; j++) {
    S.tiles.push({
      id: j, type: types[j],
      x: spots[j].x, y: spots[j].y,
      layer: spots[j].layer, stack: spots[j].stack || null,
      gone: false
    });
  }
  S.total = n;
}

function addGrid(spots, cx, top, cols, rows, layer, offY) {
  // 每层居中;上层再横移四分之一格,形成半压错位
  var x0 = cx - (cols * TILE) / 2 + (layer > 0 ? TILE * 0.25 : 0);
  var y0 = top + offY * TILE;
  for (var r = 0; r < rows; r++)
    for (var c = 0; c < cols; c++)
      spots.push({ x: x0 + c * TILE, y: y0 + r * TILE, layer: layer });
}

function addStack(spots, x, top, count, side) {
  // 牌堆更高了,每张露出的条带相应变窄,保证整堆不出屏幕
  for (var i = 0; i < count; i++) {
    spots.push({ x: x, y: top + i * TILE * 0.34, layer: i, stack: side });
  }
}

// ---------- 遮挡判定 ----------
function isCovered(tile) {
  for (var i = 0; i < S.tiles.length; i++) {
    var o = S.tiles[i];
    if (o.gone || o.id === tile.id) continue;
    if (tile.stack) {
      // 牌堆:只被同堆上一张压住
      if (o.stack === tile.stack && o.layer > tile.layer) return true;
    } else if (!o.stack && o.layer > tile.layer) {
      // 矩形重叠(留 2px 内缩,贴边不算压)
      if (o.x < tile.x + TILE - 2 && o.x + TILE > tile.x + 2 &&
          o.y < tile.y + TILE - 2 && o.y + TILE > tile.y + 2) return true;
    }
  }
  return false;
}

function tileById(id) { return S.tiles[id]; }
function remaining() {
  var n = 0;
  for (var i = 0; i < S.tiles.length; i++) if (!S.tiles[i].gone) n++;
  return n + S.tray.length + S.holding.length;
}

// ---------- 核心动作 ----------
function toast(msg) { S.msg = msg; S.msgUntil = Date.now() + 1400; }

function insertToTray(id) {
  var type = tileById(id).type;
  var pos = S.tray.length;
  for (var i = S.tray.length - 1; i >= 0; i--) {
    if (tileById(S.tray[i]).type === type) { pos = i + 1; break; }
  }
  S.tray.splice(pos, 0, id);
  // 检查三张相同
  var same = S.tray.filter(function (tid) { return tileById(tid).type === type; });
  if (same.length >= 3) {
    var cleared = same.slice(0, 3);
    S.tray = S.tray.filter(function (tid) { return cleared.indexOf(tid) < 0; });
    return cleared;
  }
  return null;
}

function checkEnd() {
  if (remaining() === 0) {
    S.over = 'win'; S.endAt = Date.now();
    // 解锁下一关并存档
    var next = Math.min(TOTAL_LEVELS, S.level + 1);
    if (next > unlocked) { unlocked = next; saveUnlocked(); }
  } else if (S.tray.length >= 7) {
    S.over = 'lose'; S.endAt = Date.now();
  }
}

function takeFromBoard(tile) {
  tile.gone = true;
  var cleared = insertToTray(tile.id);
  S.history.push({ id: tile.id, from: 'board', cleared: cleared });
  checkEnd();
}

function takeFromHolding(id) {
  if (S.tray.length >= 7) { toast('槽位满了,先消除再放回'); return; }
  S.holding = S.holding.filter(function (h) { return h !== id; });
  var cleared = insertToTray(id);
  S.history.push({ id: id, from: 'holding', cleared: cleared });
  checkEnd();
}

function doUndo() {
  if (S.over || S.undoLeft <= 0) return;
  var last = S.history.pop();
  if (!last) { toast('没有可撤回的步'); return; }
  S.undoLeft--;
  if (last.cleared) {
    // 把消除的三张全部放回牌面原位
    for (var i = 0; i < last.cleared.length; i++) {
      tileById(last.cleared[i]).gone = false;
    }
  } else {
    S.tray = S.tray.filter(function (tid) { return tid !== last.id; });
    if (last.from === 'board') tileById(last.id).gone = false;
    else S.holding.push(last.id);
  }
}

function doMoveOut() {
  if (S.over || S.moveOutLeft <= 0) return;
  if (S.tray.length === 0) { toast('槽位是空的'); return; }
  S.moveOutLeft--;
  var moved = S.tray.splice(0, Math.min(3, S.tray.length));
  S.holding = S.holding.concat(moved);
  S.history = []; // 移出后撤回链失效,避免状态错乱
}

function doShuffle() {
  if (S.over || S.shuffleLeft <= 0) return;
  S.shuffleLeft--;
  var alive = S.tiles.filter(function (t) { return !t.gone; });
  var types = shuffleArr(alive.map(function (t) { return t.type; }));
  alive.forEach(function (t, i) { t.type = types[i]; });
  toast('洗牌完成');
}

// ---------- 绘制 ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- 食物饮料图标(Canvas 手绘简笔,原创通用造型,无品牌标志) ----------
// cx/cy 为牌面中心,s 为牌边长;所有坐标按 s 比例,大小牌都清晰。
function poly(points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (var i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
}
function circ(x, y, r, fill) {
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = fill; ctx.fill();
}
function seg(x1, y1, x2, y2, w, color) {
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2);
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.stroke();
}
function ell(x, y, rx, ry, fill) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fillStyle = fill; ctx.fill();
}

function drawIcon(icon, cx, cy, s) {
  var u = s / 100;
  if (icon === 'burger') {
    ell(cx, cy + 26 * u, 34 * u, 11 * u, '#e8a94e');            // 下层面包
    ctx.fillStyle = '#7a4a21';
    ctx.fillRect(cx - 34 * u, cy + 8 * u, 68 * u, 13 * u);      // 肉饼
    poly([[cx - 34 * u, cy + 8 * u], [cx + 34 * u, cy + 8 * u],
          [cx + 20 * u, cy + 20 * u], [cx, cy + 12 * u],
          [cx - 20 * u, cy + 20 * u]], '#f6c453');              // 芝士
    ell(cx, cy + 2 * u, 36 * u, 9 * u, '#5a9367');              // 生菜
    ctx.beginPath();                                            // 上层面包
    ctx.ellipse(cx, cy - 2 * u, 34 * u, 26 * u, 0, Math.PI, Math.PI * 2);
    ctx.closePath(); ctx.fillStyle = '#f0b45c'; ctx.fill();
    [[-16, -18], [0, -24], [16, -18], [-8, -10], [10, -10]].forEach(function (p) {
      ell(cx + p[0] * u, cy + p[1] * u, 3.4 * u, 2 * u, '#fff3d6'); // 芝麻
    });
  } else if (icon === 'hotdog') {
    ell(cx, cy + 6 * u, 40 * u, 17 * u, '#f0b45c');             // 面包
    ell(cx, cy - 4 * u, 38 * u, 12 * u, '#c1442e');             // 香肠
    ctx.beginPath();                                            // 芥末波浪线
    for (var i = 0; i <= 6; i++) {
      var px = cx - 32 * u + i * 10.6 * u;
      var py = cy - 5 * u + (i % 2 ? -4 : 4) * u;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = '#f6c453'; ctx.lineWidth = 4 * u;
    ctx.lineJoin = 'round'; ctx.stroke();
  } else if (icon === 'pizza') {
    poly([[cx - 30 * u, cy - 30 * u], [cx + 30 * u, cy - 30 * u],
          [cx, cy + 38 * u]], '#f6c453');                       // 芝士三角
    ctx.beginPath();                                            // 饼边
    ctx.ellipse(cx, cy - 30 * u, 31 * u, 9 * u, 0, Math.PI, Math.PI * 2);
    ctx.closePath(); ctx.fillStyle = '#e8a94e'; ctx.fill();
    [[-14, -14], [14, -16], [0, 4], [-6, 20]].forEach(function (p) {
      circ(cx + p[0] * u, cy + p[1] * u, 7 * u, '#c1442e');    // 意式香肠片
      circ(cx + p[0] * u, cy + p[1] * u, 4.5 * u, '#d95f43');
    });
  } else if (icon === 'fries') {
    // 薯条
    [[-24, -34, -6], [-12, -40, -2], [0, -36, 2], [12, -42, 4], [24, -32, 8]]
      .forEach(function (p) {
        seg(cx + p[0] * u, cy + 6 * u, cx + (p[0] + p[2]) * u, cy + p[1] * u,
            10 * u, '#f6c453');
      });
    poly([[cx - 32 * u, cy - 8 * u], [cx + 32 * u, cy - 8 * u],
          [cx + 24 * u, cy + 38 * u], [cx - 24 * u, cy + 38 * u]], '#d63a2f'); // 纸盒
    ell(cx, cy + 12 * u, 17 * u, 9 * u, '#ffffff');
  } else if (icon === 'donut') {
    circ(cx, cy, 34 * u, '#e8a94e');                            // 面团
    circ(cx, cy - 3 * u, 30 * u, '#e56aa0');                    // 粉色糖霜
    [[-18, -16], [14, -20], [22, 8], [-24, 10], [2, 20]].forEach(function (p, i) {
      seg(cx + p[0] * u, cy + p[1] * u, cx + (p[0] + 7) * u, cy + (p[1] + 3) * u,
          3.4 * u, ['#ffffff', '#3a86c8', '#f6c453', '#5a9367', '#8b3fd9'][i]); // 糖针
    });
    circ(cx, cy, 12 * u, '#fffdf4');                            // 中间洞(牌面色)
    ctx.beginPath(); ctx.arc(cx, cy, 12 * u, 0, Math.PI * 2);
    ctx.strokeStyle = '#d89a44'; ctx.lineWidth = 3 * u; ctx.stroke();
  } else if (icon === 'coffee') {
    // 热气
    [-12, 2, 16].forEach(function (dx) {
      ctx.beginPath();
      ctx.moveTo(cx + dx * u, cy - 26 * u);
      ctx.quadraticCurveTo(cx + (dx - 5) * u, cy - 34 * u, cx + dx * u, cy - 42 * u);
      ctx.strokeStyle = '#b9c6d4'; ctx.lineWidth = 3.6 * u;
      ctx.lineCap = 'round'; ctx.stroke();
    });
    poly([[cx - 24 * u, cy - 16 * u], [cx + 24 * u, cy - 16 * u],
          [cx + 19 * u, cy + 38 * u], [cx - 19 * u, cy + 38 * u]], '#ffffff'); // 纸杯
    ctx.strokeStyle = '#d5dae1'; ctx.lineWidth = 2 * u;
    ctx.strokeRect(cx - 24 * u, cy - 20 * u, 48 * u, 7 * u);    // 杯盖
    ctx.fillStyle = '#a9713d';
    ctx.fillRect(cx - 22 * u, cy + 2 * u, 44 * u, 18 * u);      // 隔热套
    circ(cx, cy + 11 * u, 6 * u, '#ffffff');
  } else if (icon === 'soda') {
    seg(cx + 8 * u, cy - 12 * u, cx + 26 * u, cy - 42 * u, 8 * u, '#d63a2f'); // 吸管
    poly([[cx - 26 * u, cy - 16 * u], [cx + 26 * u, cy - 16 * u],
          [cx + 19 * u, cy + 40 * u], [cx - 19 * u, cy + 40 * u]], '#3a86c8'); // 杯身
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 27 * u, cy - 21 * u, 54 * u, 8 * u);      // 杯盖
    [[-12, 2], [8, -2], [-2, 18], [13, 22], [-15, 28]].forEach(function (p) {
      circ(cx + p[0] * u, cy + p[1] * u, 3.6 * u, 'rgba(255,255,255,0.75)'); // 气泡
    });
    ell(cx, cy + 10 * u, 15 * u, 8 * u, 'rgba(255,255,255,0.35)');
  } else if (icon === 'milkshake') {
    seg(cx + 6 * u, cy - 18 * u, cx + 24 * u, cy - 44 * u, 8 * u, '#e56aa0'); // 吸管
    poly([[cx - 24 * u, cy - 14 * u], [cx + 24 * u, cy - 14 * u],
          [cx + 17 * u, cy + 40 * u], [cx - 17 * u, cy + 40 * u]], '#f7c8dd'); // 奶昔杯
    ell(cx - 14 * u, cy - 16 * u, 13 * u, 10 * u, '#ffffff');   // 奶油顶
    ell(cx + 2 * u, cy - 24 * u, 14 * u, 11 * u, '#ffffff');
    ell(cx + 16 * u, cy - 15 * u, 12 * u, 9 * u, '#ffffff');
    circ(cx + 2 * u, cy - 34 * u, 7 * u, '#d63a2f');            // 樱桃
    seg(cx + 2 * u, cy - 40 * u, cx + 8 * u, cy - 46 * u, 2.6 * u, '#5a7a3a');
  } else if (icon === 'icecream') {
    poly([[cx - 20 * u, cy + 2 * u], [cx + 20 * u, cy + 2 * u],
          [cx, cy + 42 * u]], '#e0a458');                       // 蛋筒
    seg(cx - 14 * u, cy + 12 * u, cx + 6 * u, cy + 34 * u, 2.6 * u, '#c98a3e');
    seg(cx + 14 * u, cy + 12 * u, cx - 6 * u, cy + 34 * u, 2.6 * u, '#c98a3e');
    circ(cx - 15 * u, cy - 6 * u, 15 * u, '#e56aa0');           // 双球
    circ(cx + 15 * u, cy - 6 * u, 15 * u, '#7ec8a9');
    circ(cx, cy - 24 * u, 16 * u, '#fff3d6');
    circ(cx, cy - 42 * u, 6 * u, '#d63a2f');                    // 樱桃
  } else if (icon === 'popcorn') {
    [[-22, -24], [-8, -34], [8, -36], [22, -24], [0, -22]].forEach(function (p) {
      circ(cx + p[0] * u, cy + p[1] * u, 12 * u, '#fff6dd');   // 爆米花
      circ(cx + p[0] * u, cy + p[1] * u, 5 * u, '#f6d98a');
    });
    poly([[cx - 30 * u, cy - 16 * u], [cx + 30 * u, cy - 16 * u],
          [cx + 22 * u, cy + 40 * u], [cx - 22 * u, cy + 40 * u]], '#ffffff'); // 纸桶
    [-18, 0, 18].forEach(function (dx) {                        // 红条纹
      poly([[cx + (dx - 6) * u, cy - 16 * u], [cx + (dx + 6) * u, cy - 16 * u],
            [cx + (dx + 4) * u, cy + 40 * u], [cx + (dx - 4) * u, cy + 40 * u]],
           '#d63a2f');
    });
  } else if (icon === 'pancakes') {
    ell(cx, cy + 32 * u, 38 * u, 9 * u, '#d5dae1');             // 盘子
    ell(cx, cy + 24 * u, 32 * u, 11 * u, '#e8b96a');
    ell(cx, cy + 12 * u, 30 * u, 11 * u, '#f0c67e');
    ell(cx, cy, 28 * u, 11 * u, '#e8b96a');
    ell(cx, cy - 12 * u, 26 * u, 11 * u, '#f0c67e');
    ctx.beginPath();                                            // 糖浆
    ctx.ellipse(cx, cy - 14 * u, 20 * u, 8 * u, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#8a5a2b'; ctx.fill();
    ctx.fillStyle = '#f6e27a';                                  // 黄油块
    ctx.fillRect(cx - 8 * u, cy - 26 * u, 16 * u, 11 * u);
  } else if (icon === 'pretzel') {
    ctx.beginPath();                                            // 外圈
    ctx.ellipse(cx, cy + 2 * u, 28 * u, 30 * u, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#b0713a'; ctx.lineWidth = 13 * u; ctx.stroke();
    seg(cx - 18 * u, cy + 22 * u, cx + 16 * u, cy - 14 * u, 12 * u, '#b0713a'); // 交叉
    seg(cx + 18 * u, cy + 22 * u, cx - 16 * u, cy - 14 * u, 12 * u, '#a3652f');
    [[-20, -18], [18, -20], [-26, 8], [26, 6], [0, -28]].forEach(function (p) {
      circ(cx + p[0] * u, cy + p[1] * u, 2.6 * u, '#ffffff');  // 粗盐粒
    });
  }
}

function drawTile(x, y, size, type, covered) {
  ctx.fillStyle = C.cardShadow;
  rr(x + 1.5, y + 3, size - 3, size - 3, 8); ctx.fill();
  ctx.fillStyle = C.card;
  rr(x, y, size - 3, size - 3, 8); ctx.fill();
  ctx.strokeStyle = C.cardEdge; ctx.lineWidth = 1;
  rr(x, y, size - 3, size - 3, 8); ctx.stroke();
  var face = FACES[type];
  var cx = x + (size - 3) / 2, cy = y + (size - 3) / 2;
  if (face.kind === 'letter') {
    ctx.fillStyle = face.color;
    ctx.font = 'bold ' + Math.floor(size * 0.64) + 'px sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(face.ch, cx, cy + 2);
  } else {
    drawIcon(face.icon, cx, cy, size - 3);
  }
  if (covered) {
    ctx.fillStyle = C.covered;
    rr(x, y, size - 3, size - 3, 8); ctx.fill();
  }
}

function fmtTime(ms) {
  var s = Math.floor(ms / 1000);
  var m = Math.floor(s / 60);
  s = s % 60;
  return m + ':' + (s < 10 ? '0' : '') + s;
}

function drawBg() {
  var g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, C.bgTop); g.addColorStop(1, C.bgBot);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
}

// 按钮区域(绘制与点击共用)
function buttons() {
  var bw = (W - 64) / 4, gap = 10, x0 = 16;
  return [
    { key: 'undo', label: '撤回 ' + S.undoLeft, x: x0, y: btnY, w: bw, h: 40, on: S.undoLeft > 0 && S.history.length > 0 },
    { key: 'move', label: '移出 ' + S.moveOutLeft, x: x0 + (bw + gap), y: btnY, w: bw, h: 40, on: S.moveOutLeft > 0 && S.tray.length > 0 },
    { key: 'shuffle', label: '洗牌 ' + S.shuffleLeft, x: x0 + (bw + gap) * 2, y: btnY, w: bw, h: 40, on: S.shuffleLeft > 0 },
    { key: 'restart', label: '重开', x: x0 + (bw + gap) * 3, y: btnY, w: bw, h: 40, on: true }
  ];
}

function selectBtnRect() {
  return { x: 12, y: SAFE_TOP + 6, w: 66, h: 34 };
}

function draw() {
  drawBg();
  if (screen === 'select') { drawSelect(); return; }

  // 选关按钮(左上角)
  var sb = selectBtnRect();
  ctx.fillStyle = C.btn;
  rr(sb.x, sb.y, sb.w, sb.h, 17); ctx.fill();
  ctx.strokeStyle = C.btnEdge; ctx.lineWidth = 1;
  rr(sb.x, sb.y, sb.w, sb.h, 17); ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.font = '15px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('☰ 选关', sb.x + sb.w / 2, sb.y + sb.h / 2 + 1);

  // 标题栏
  ctx.fillStyle = C.white;
  ctx.font = 'bold 26px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('🍔 消消农场', W / 2, SAFE_TOP + 24);
  ctx.font = '15px sans-serif';
  var elapsed = (S.over ? S.endAt : Date.now()) - S.startAt;
  ctx.fillText(
    '第 ' + S.level + ' / ' + TOTAL_LEVELS + ' 关 · ' + difficultyTag(S.level) +
    '   剩余 ' + remaining() + ' 张   ⏱ ' + fmtTime(elapsed),
    W / 2, SAFE_TOP + 56);

  // 进度条
  var pw = W - 64, px = 32, py = SAFE_TOP + 72;
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  rr(px, py, pw, 8, 4); ctx.fill();
  ctx.fillStyle = C.accent;
  var done = 1 - remaining() / S.total;
  if (done > 0) { rr(px, py, Math.max(8, pw * done), 8, 4); ctx.fill(); }

  // 牌面:低层先画,高层后画
  var alive = S.tiles.filter(function (t) { return !t.gone; });
  alive.sort(function (a, b) { return a.layer - b.layer; });
  for (var i = 0; i < alive.length; i++) {
    var t = alive[i];
    drawTile(t.x, t.y, TILE, t.type, isCovered(t));
  }

  // 暂存区
  if (S.holding.length > 0 || S.moveOutLeft === 0) {
    ctx.fillStyle = C.white;
    ctx.font = '13px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText('暂存区(点牌放回槽位)', 16, holdY - 8);
    for (var h = 0; h < S.holding.length; h++) {
      drawTile(16 + h * (S.slotW + 6), holdY, S.slotW, tileById(S.holding[h]).type, false);
    }
  }

  // 槽位
  var trayW = S.slotW * 7 + 6 * 6;
  var trayX = (W - trayW) / 2;
  ctx.fillStyle = C.tray;
  rr(trayX - 8, trayY - 6, trayW + 16, S.slotW + 12, 14); ctx.fill();
  for (var sIdx = 0; sIdx < 7; sIdx++) {
    var sx = trayX + sIdx * (S.slotW + 6);
    ctx.fillStyle = C.traySlot;
    rr(sx, trayY, S.slotW - 3, S.slotW - 3, 8); ctx.fill();
    if (sIdx < S.tray.length) {
      drawTile(sx, trayY, S.slotW, tileById(S.tray[sIdx]).type, false);
    }
  }

  // 道具按钮
  var btns = buttons();
  for (var b = 0; b < btns.length; b++) {
    var btn = btns[b];
    ctx.fillStyle = btn.on ? C.btn : C.btnOff;
    rr(btn.x, btn.y, btn.w, btn.h, 12); ctx.fill();
    ctx.strokeStyle = C.btnEdge; ctx.lineWidth = 1;
    rr(btn.x, btn.y, btn.w, btn.h, 12); ctx.stroke();
    ctx.fillStyle = btn.on ? C.ink : C.soft;
    ctx.font = '15px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + btn.h / 2 + 1);
  }

  // 提示
  if (S.msg && Date.now() < S.msgUntil) {
    ctx.font = '15px sans-serif';
    var tw = ctx.measureText(S.msg).width + 32;
    ctx.fillStyle = 'rgba(14,32,64,0.8)';
    rr((W - tw) / 2, H * 0.42, tw, 38, 19); ctx.fill();
    ctx.fillStyle = C.white; ctx.textAlign = 'center';
    ctx.fillText(S.msg, W / 2, H * 0.42 + 20);
  }

  if (S.over) drawEndDialog();
}

// ---------- 选关界面(每页 25 关,共 4 页) ----------
var PAGE_SIZE = 25;
function selectLayout() {
  var cols = 5, gap = 10, x0 = 20;
  var cell = (W - x0 * 2 - gap * (cols - 1)) / cols;
  var y0 = SAFE_TOP + 118;
  var navY = y0 + 5 * (cell + gap) + 18;
  return {
    cols: cols, gap: gap, x0: x0, cell: cell, y0: y0,
    back: { x: 12, y: SAFE_TOP + 6, w: 66, h: 34 },
    prev: { x: x0, y: navY, w: 96, h: 42 },
    next: { x: W - x0 - 96, y: navY, w: 96, h: 42 },
    navY: navY
  };
}

function drawSelect() {
  var L = selectLayout();
  // 返回按钮
  ctx.fillStyle = C.btn;
  rr(L.back.x, L.back.y, L.back.w, L.back.h, 17); ctx.fill();
  ctx.strokeStyle = C.btnEdge; ctx.lineWidth = 1;
  rr(L.back.x, L.back.y, L.back.w, L.back.h, 17); ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.font = '15px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('← 返回', L.back.x + L.back.w / 2, L.back.y + L.back.h / 2 + 1);

  ctx.fillStyle = C.white;
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('🍔 消消农场', W / 2, SAFE_TOP + 24);
  ctx.font = '15px sans-serif';
  ctx.fillText('选择关卡 · 已解锁到第 ' + unlocked + ' 关', W / 2, SAFE_TOP + 56);
  ctx.font = '13px sans-serif';
  ctx.fillText('难度随关卡渐进,越往后牌越多、图案越杂', W / 2, SAFE_TOP + 82);

  var start = selectPage * PAGE_SIZE + 1;
  for (var i = 0; i < PAGE_SIZE; i++) {
    var lv = start + i;
    if (lv > TOTAL_LEVELS) break;
    var cx = L.x0 + (i % L.cols) * (L.cell + L.gap);
    var cy = L.y0 + Math.floor(i / L.cols) * (L.cell + L.gap);
    var isUnlocked = lv <= unlocked;
    var isCurrent = S && lv === S.level;
    ctx.fillStyle = isUnlocked ? C.card : C.lockCell;
    rr(cx, cy, L.cell, L.cell, 12); ctx.fill();
    if (isCurrent) {
      ctx.strokeStyle = C.accent; ctx.lineWidth = 3;
      rr(cx, cy, L.cell, L.cell, 12); ctx.stroke();
    } else {
      ctx.strokeStyle = C.cardEdge; ctx.lineWidth = 1;
      rr(cx, cy, L.cell, L.cell, 12); ctx.stroke();
    }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    if (isUnlocked) {
      ctx.fillStyle = C.ink;
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(String(lv), cx + L.cell / 2, cy + L.cell / 2 - 8);
      ctx.fillStyle = C.soft;
      ctx.font = '11px sans-serif';
      ctx.fillText(lv < unlocked ? '✓ ' + difficultyTag(lv) : difficultyTag(lv),
        cx + L.cell / 2, cy + L.cell / 2 + 14);
    } else {
      ctx.font = '18px sans-serif';
      ctx.fillText('🔒', cx + L.cell / 2, cy + L.cell / 2);
    }
  }

  // 翻页
  var pages = Math.ceil(TOTAL_LEVELS / PAGE_SIZE);
  var navs = [
    { r: L.prev, label: '← 上一页', on: selectPage > 0 },
    { r: L.next, label: '下一页 →', on: selectPage < pages - 1 }
  ];
  navs.forEach(function (n) {
    ctx.fillStyle = n.on ? C.btn : C.btnOff;
    rr(n.r.x, n.r.y, n.r.w, n.r.h, 21); ctx.fill();
    ctx.strokeStyle = C.btnEdge; ctx.lineWidth = 1;
    rr(n.r.x, n.r.y, n.r.w, n.r.h, 21); ctx.stroke();
    ctx.fillStyle = n.on ? C.ink : C.soft;
    ctx.font = '15px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText(n.label, n.r.x + n.r.w / 2, n.r.y + n.r.h / 2 + 1);
  });
  ctx.fillStyle = C.white;
  ctx.font = '15px sans-serif';
  ctx.fillText((selectPage + 1) + ' / ' + pages, W / 2, L.navY + 22);
}

function endDialogRects() {
  var dw = Math.min(W - 64, 320), dh = 270;
  var dx = (W - dw) / 2, dy = (H - dh) / 2 - 30;
  var main = { x: dx + 32, y: dy + dh - 116, w: dw - 64, h: 46 };
  var sub = { x: dx + 32, y: dy + dh - 60, w: dw - 64, h: 42 };
  return { dx: dx, dy: dy, dw: dw, dh: dh, main: main, sub: sub };
}

function drawEndDialog() {
  ctx.fillStyle = C.dim;
  ctx.fillRect(0, 0, W, H);
  var r = endDialogRects();
  ctx.fillStyle = C.card;
  rr(r.dx, r.dy, r.dw, r.dh, 20); ctx.fill();
  ctx.textAlign = 'center';
  ctx.font = '52px sans-serif';
  ctx.fillText(S.over === 'win' ? '🎉' : '🍔', W / 2, r.dy + 56);
  ctx.fillStyle = C.ink;
  ctx.font = 'bold 24px sans-serif';
  var title;
  if (S.over === 'win') {
    title = S.level >= TOTAL_LEVELS ? '100 关全部通关!' : '第 ' + S.level + ' 关通关!';
  } else {
    title = '槽位塞满啦';
  }
  ctx.fillText(title, W / 2, r.dy + 108);
  ctx.fillStyle = C.soft;
  ctx.font = '15px sans-serif';
  ctx.fillText('用时 ' + fmtTime(S.endAt - S.startAt) +
    (S.over === 'lose' ? ' · 还剩 ' + remaining() + ' 张' : ''), W / 2, r.dy + 140);
  // 主按钮
  ctx.fillStyle = C.accent;
  rr(r.main.x, r.main.y, r.main.w, r.main.h, 23); ctx.fill();
  ctx.fillStyle = C.white;
  ctx.font = 'bold 18px sans-serif';
  var label;
  if (S.over === 'win') {
    label = S.level >= TOTAL_LEVELS ? '再玩一次第 100 关' : '下一关(第 ' + (S.level + 1) + ' 关)→';
  } else {
    label = '再来一局';
  }
  ctx.fillText(label, W / 2, r.main.y + r.main.h / 2 + 1);
  // 选关按钮
  ctx.fillStyle = C.btn;
  rr(r.sub.x, r.sub.y, r.sub.w, r.sub.h, 21); ctx.fill();
  ctx.strokeStyle = C.btnEdge; ctx.lineWidth = 1;
  rr(r.sub.x, r.sub.y, r.sub.w, r.sub.h, 21); ctx.stroke();
  ctx.fillStyle = C.ink;
  ctx.font = '16px sans-serif';
  ctx.fillText('☰ 选关', W / 2, r.sub.y + r.sub.h / 2 + 1);
}

// ---------- 点击 ----------
function inRect(x, y, r) {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

function openSelect() {
  selectPage = Math.floor((S.level - 1) / PAGE_SIZE);
  screen = 'select';
}

wx.onTouchStart(function (e) {
  var t = e.touches[0];
  var x = t.clientX, y = t.clientY;

  if (screen === 'select') {
    var L = selectLayout();
    if (inRect(x, y, L.back)) { screen = 'game'; return; }
    var pages = Math.ceil(TOTAL_LEVELS / PAGE_SIZE);
    if (inRect(x, y, L.prev) && selectPage > 0) { selectPage--; return; }
    if (inRect(x, y, L.next) && selectPage < pages - 1) { selectPage++; return; }
    var start = selectPage * PAGE_SIZE + 1;
    for (var i = 0; i < PAGE_SIZE; i++) {
      var lv = start + i;
      if (lv > TOTAL_LEVELS) break;
      var cx = L.x0 + (i % L.cols) * (L.cell + L.gap);
      var cy = L.y0 + Math.floor(i / L.cols) * (L.cell + L.gap);
      if (x >= cx && x <= cx + L.cell && y >= cy && y <= cy + L.cell) {
        if (lv <= unlocked) buildLevel(lv);
        return;
      }
    }
    return;
  }

  if (S.over) {
    var r = endDialogRects();
    if (inRect(x, y, r.sub)) { openSelect(); return; }
    if (inRect(x, y, r.main)) {
      if (S.over === 'win' && S.level < TOTAL_LEVELS) buildLevel(S.level + 1);
      else buildLevel(S.level);
    }
    return;
  }

  // 选关按钮
  if (inRect(x, y, selectBtnRect())) { openSelect(); return; }

  // 道具按钮
  var btns = buttons();
  for (var b = 0; b < btns.length; b++) {
    if (inRect(x, y, btns[b])) {
      if (btns[b].key === 'undo') doUndo();
      else if (btns[b].key === 'move') doMoveOut();
      else if (btns[b].key === 'shuffle') doShuffle();
      else if (btns[b].key === 'restart') buildLevel(S.level);
      return;
    }
  }

  // 暂存区
  for (var h = 0; h < S.holding.length; h++) {
    var hx = 16 + h * (S.slotW + 6);
    if (x >= hx && x <= hx + S.slotW && y >= holdY && y <= holdY + S.slotW) {
      takeFromHolding(S.holding[h]);
      return;
    }
  }

  // 牌面:高层优先,只点没被压住的
  var alive = S.tiles.filter(function (tl) { return !tl.gone; });
  alive.sort(function (a, b2) { return b2.layer - a.layer; });
  for (var i2 = 0; i2 < alive.length; i2++) {
    var tile = alive[i2];
    if (x >= tile.x && x <= tile.x + TILE - 3 &&
        y >= tile.y && y <= tile.y + TILE - 3) {
      if (isCovered(tile)) return; // 被压住,点不动
      if (S.tray.length >= 7) return;
      takeFromBoard(tile);
      return;
    }
  }
});

// ---------- 主循环 ----------
// 打开直接进已解锁的最高关;想重玩旧关点左上角「选关」
buildLevel(unlocked);
function loop() {
  draw();
  if (canvas.requestAnimationFrame) canvas.requestAnimationFrame(loop);
  else setTimeout(loop, 33);
}
loop();
