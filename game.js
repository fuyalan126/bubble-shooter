(() => {
  "use strict";

  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  const WIDTH = 900;
  const HEIGHT = 720;
  const PLAY_TOP = 74;
  const SHOOTER_Y = 650;
  const DANGER_Y = SHOOTER_Y - 44;
  const BUBBLE_R = 20;
  const ROW_GAP = Math.sqrt(3) * BUBBLE_R;
  const COLS = 18;
  const ROW_INTERVAL = 10;
  const MAX_AIM_SWEEP = 0.86;
  const LEADERBOARD_KEY = "bubble-shooter-leaderboard-v1";
  const PLAYER_NAME_KEY = "bubble-shooter-player-name-v1";
  const MAX_LEADERS = 8;
  const LEADERBOARD_BUTTON = { x: 756, y: 24, w: 96, h: 30 };
  const COLORS = [
    "#f45b69",
    "#2f9c95",
    "#f6c85f",
    "#6c7bd9",
    "#7fc241",
    "#f08a4b",
  ];

  let state;
  let pointer = { x: WIDTH / 2, y: 230, down: false };
  let lastTime = performance.now();
  let rafId = 0;
  let idCounter = 0;
  let renderScale = 1;
  let leaderboard = loadLeaderboard();
  let playerName = loadPlayerName();

  function createState() {
    const bubbles = [];
    for (let row = 0; row < 8; row += 1) {
      const cells = row % 2 === 0 ? COLS : COLS - 1;
      for (let col = 0; col < cells; col += 1) {
        if (row > 4 && Math.random() < 0.26) continue;
        const color = COLORS[Math.floor(Math.random() * COLORS.length)];
        const pos = gridToWorld(row, col);
        bubbles.push({
          id: makeId(),
          row,
          col,
          x: pos.x,
          y: pos.y,
          color,
          vy: 0,
          falling: false,
        });
      }
    }

    return {
      mode: "ready",
      bubbles,
      shots: 0,
      score: 0,
      combo: 0,
      rowTimer: ROW_INTERVAL,
      rowsAdded: 0,
      scoreSubmitted: false,
      lastRank: null,
      leaderboardOpen: false,
      message: "点击开始",
      shooter: {
        x: WIDTH / 2,
        y: SHOOTER_Y,
        angle: -Math.PI / 2,
        current: randomColor(),
        next: randomColor(),
        projectile: null,
      },
      particles: [],
      flash: 0,
    };
  }

  function randomColor() {
    return COLORS[Math.floor(Math.random() * COLORS.length)];
  }

  function makeId() {
    idCounter += 1;
    return `bubble-${idCounter}`;
  }

  function gridToWorld(row, col) {
    const offset = row % 2 === 0 ? BUBBLE_R + 50 : BUBBLE_R * 2 + 50;
    return {
      x: offset + col * BUBBLE_R * 2,
      y: PLAY_TOP + BUBBLE_R + row * ROW_GAP,
    };
  }

  function worldToGrid(x, y) {
    const roughRow = Math.max(0, Math.round((y - PLAY_TOP - BUBBLE_R) / ROW_GAP));
    const offset = roughRow % 2 === 0 ? BUBBLE_R + 50 : BUBBLE_R * 2 + 50;
    const maxCol = roughRow % 2 === 0 ? COLS - 1 : COLS - 2;
    return {
      row: roughRow,
      col: clamp(Math.round((x - offset) / (BUBBLE_R * 2)), 0, maxCol),
    };
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function setupCanvas() {
    const nextScale = Math.max(2, Math.min(3, window.devicePixelRatio || 1));
    const targetWidth = Math.round(WIDTH * nextScale);
    const targetHeight = Math.round(HEIGHT * nextScale);
    if (canvas.width !== targetWidth || canvas.height !== targetHeight || renderScale !== nextScale) {
      canvas.width = targetWidth;
      canvas.height = targetHeight;
      renderScale = nextScale;
    }
    ctx.setTransform(renderScale, 0, 0, renderScale, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
  }

  function resetGame() {
    state = createState();
    render();
  }

  function loadLeaderboard() {
    try {
      const raw = localStorage.getItem(LEADERBOARD_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((entry) => entry && typeof entry.name === "string" && Number.isFinite(entry.score))
        .map((entry) => ({
          name: entry.name.slice(0, 10) || "玩家",
          score: Math.max(0, Math.round(entry.score)),
          shots: Math.max(0, Math.round(entry.shots || 0)),
          rows: Math.max(0, Math.round(entry.rows || 0)),
          time: entry.time || entry.date || "",
        }))
        .sort((a, b) => b.score - a.score || a.shots - b.shots)
        .slice(0, MAX_LEADERS);
    } catch {
      return [];
    }
  }

  function saveLeaderboard() {
    try {
      localStorage.setItem(LEADERBOARD_KEY, JSON.stringify(leaderboard));
    } catch {
      state.message = "排行榜保存失败";
    }
  }

  function loadPlayerName() {
    try {
      return (localStorage.getItem(PLAYER_NAME_KEY) || "玩家").slice(0, 10) || "玩家";
    } catch {
      return "玩家";
    }
  }

  function setPlayerName(nextName) {
    const cleaned = String(nextName || "").trim().replace(/\s+/g, " ").slice(0, 10);
    playerName = cleaned || "玩家";
    try {
      localStorage.setItem(PLAYER_NAME_KEY, playerName);
    } catch {
      // Best effort only; gameplay should continue if storage is unavailable.
    }
    state.message = `玩家 ${playerName}`;
  }

  function promptPlayerName() {
    const nextName = window.prompt("输入排行榜昵称（最多10个字）", playerName);
    if (nextName !== null) setPlayerName(nextName);
  }

  function submitScore(reason) {
    if (state.scoreSubmitted) return;
    state.scoreSubmitted = true;
    if (state.score <= 0 && leaderboard.length >= MAX_LEADERS) return;

    const entry = {
      name: playerName,
      score: Math.max(0, Math.round(state.score)),
      shots: state.shots,
      rows: state.rowsAdded,
      time: formatScoreTime(new Date()),
      result: reason,
    };
    leaderboard = [...leaderboard, entry]
      .sort((a, b) => b.score - a.score || a.shots - b.shots || a.rows - b.rows)
      .slice(0, MAX_LEADERS);
    state.lastRank = leaderboard.findIndex((item) => item === entry) + 1 || null;
    saveLeaderboard();
  }

  function formatScoreTime(date) {
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    return `${month}/${day} ${hour}:${minute}`;
  }

  function isInsideRect(x, y, rect) {
    return x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
  }

  function toggleLeaderboard(force) {
    state.leaderboardOpen = typeof force === "boolean" ? force : !state.leaderboardOpen;
    render();
  }

  function setPointerFromEvent(event) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * WIDTH;
    pointer.y = ((event.clientY - rect.top) / rect.height) * HEIGHT;
    updateAim();
  }

  function updateAim() {
    const reach = WIDTH / 2 - 88;
    const normalized = clamp((pointer.x - state.shooter.x) / reach, -1, 1);
    const shaped = Math.sign(normalized) * Math.pow(Math.abs(normalized), 0.72);
    state.shooter.angle = -Math.PI / 2 + shaped * MAX_AIM_SWEEP;
  }

  function shoot() {
    if (state.mode === "ready") {
      state.mode = "playing";
      state.message = "10秒后新增一行";
    }
    if (state.mode === "won" || state.mode === "lost") {
      resetGame();
      return;
    }
    if (state.shooter.projectile) return;

    const speed = 680;
    state.shooter.projectile = {
      x: state.shooter.x,
      y: state.shooter.y - 28,
      vx: Math.cos(state.shooter.angle) * speed,
      vy: Math.sin(state.shooter.angle) * speed,
      color: state.shooter.current,
    };
    state.shots += 1;
    state.message = "发射";
  }

  function placeProjectile(projectile) {
    const nearest = findNearestOpenCell(projectile.x, projectile.y);
    const pos = gridToWorld(nearest.row, nearest.col);
    const bubble = {
      id: makeId(),
      row: nearest.row,
      col: nearest.col,
      x: pos.x,
      y: pos.y,
      color: projectile.color,
      vy: 0,
      falling: false,
    };
    state.bubbles.push(bubble);
    state.shooter.projectile = null;
    state.shooter.current = state.shooter.next;
    state.shooter.next = randomColor();
    resolveMatches(bubble);
    checkEndState();
  }

  function addPressureRow() {
    if (state.mode !== "playing") return;

    for (const bubble of state.bubbles) {
      if (bubble.falling) continue;
      bubble.row += 1;
      const pos = gridToWorld(bubble.row, bubble.col);
      bubble.x = pos.x;
      bubble.y = pos.y;
    }

    const cells = COLS;
    for (let col = 0; col < cells; col += 1) {
      const pos = gridToWorld(0, col);
      state.bubbles.push({
        id: makeId(),
        row: 0,
        col,
        x: pos.x,
        y: pos.y,
        color: randomColor(),
        vy: 0,
        falling: false,
        newBorn: 0.35,
      });
    }

    state.rowsAdded += 1;
    state.message = `新增第 ${state.rowsAdded} 行`;
    state.flash = 0.38;
    checkEndState();
  }

  function findNearestOpenCell(x, y) {
    const occupied = new Set(state.bubbles.filter((b) => !b.falling).map(cellKey));
    const base = worldToGrid(x, y);
    let best = null;
    for (let row = Math.max(0, base.row - 2); row <= base.row + 2; row += 1) {
      const maxCol = row % 2 === 0 ? COLS - 1 : COLS - 2;
      for (let col = 0; col <= maxCol; col += 1) {
        if (occupied.has(`${row}:${col}`)) continue;
        const pos = gridToWorld(row, col);
        const dist = Math.hypot(pos.x - x, pos.y - y);
        if (!best || dist < best.dist) best = { row, col, dist };
      }
    }
    if (best) return best;
    for (let row = 0; row < 15; row += 1) {
      const maxCol = row % 2 === 0 ? COLS - 1 : COLS - 2;
      for (let col = 0; col <= maxCol; col += 1) {
        if (!occupied.has(`${row}:${col}`)) return { row, col };
      }
    }
    return base;
  }

  function resolveMatches(origin) {
    const cluster = collectSameColor(origin);
    if (cluster.length >= 3) {
      popBubbles(cluster);
      const falling = findFloatingBubbles();
      if (falling.length) dropBubbles(falling);
      state.combo += 1;
      state.score += cluster.length * 100 + falling.length * 150 + (state.combo - 1) * 80;
      state.message = falling.length ? `连消 ${cluster.length} + 掉落 ${falling.length}` : `消除 ${cluster.length}`;
      state.flash = 0.25;
    } else {
      state.combo = 0;
      state.message = "继续找同色三连";
    }
  }

  function popBubbles(group) {
    const remove = new Set(group.map((b) => b.id));
    for (const b of group) addBurst(b.x, b.y, b.color);
    state.bubbles = state.bubbles.filter((b) => !remove.has(b.id));
  }

  function dropBubbles(group) {
    const drop = new Set(group.map((b) => b.id));
    state.bubbles.forEach((b) => {
      if (drop.has(b.id)) {
        b.falling = true;
        b.vy = 120 + Math.random() * 130;
      }
    });
  }

  function collectSameColor(origin) {
    const visited = new Set();
    const result = [];
    const stack = [origin];
    while (stack.length) {
      const bubble = stack.pop();
      if (!bubble || visited.has(bubble.id) || bubble.color !== origin.color || bubble.falling) continue;
      visited.add(bubble.id);
      result.push(bubble);
      for (const neighbor of getNeighbors(bubble)) stack.push(neighbor);
    }
    return result;
  }

  function findFloatingBubbles() {
    const anchored = new Set();
    const stack = state.bubbles.filter((b) => !b.falling && b.row === 0);
    while (stack.length) {
      const bubble = stack.pop();
      if (!bubble || anchored.has(bubble.id)) continue;
      anchored.add(bubble.id);
      for (const neighbor of getNeighbors(bubble)) {
        if (!neighbor.falling && !anchored.has(neighbor.id)) stack.push(neighbor);
      }
    }
    return state.bubbles.filter((b) => !b.falling && !anchored.has(b.id));
  }

  function getNeighbors(bubble) {
    const map = new Map(state.bubbles.filter((b) => !b.falling).map((b) => [cellKey(b), b]));
    const even = bubble.row % 2 === 0;
    const offsets = even
      ? [
          [0, -1],
          [0, 1],
          [-1, -1],
          [-1, 0],
          [1, -1],
          [1, 0],
        ]
      : [
          [0, -1],
          [0, 1],
          [-1, 0],
          [-1, 1],
          [1, 0],
          [1, 1],
        ];
    return offsets
      .map(([dr, dc]) => map.get(`${bubble.row + dr}:${bubble.col + dc}`))
      .filter(Boolean);
  }

  function cellKey(bubble) {
    return `${bubble.row}:${bubble.col}`;
  }

  function addBurst(x, y, color) {
    for (let i = 0; i < 8; i += 1) {
      const angle = (Math.PI * 2 * i) / 8;
      state.particles.push({
        x,
        y,
        vx: Math.cos(angle) * (80 + Math.random() * 80),
        vy: Math.sin(angle) * (80 + Math.random() * 80),
        life: 0.45,
        color,
      });
    }
  }

  function checkEndState() {
    const live = state.bubbles.filter((b) => !b.falling);
    if (live.length === 0) {
      state.mode = "won";
      state.message = "清空全场";
      state.score += 1200;
      submitScore("won");
      return;
    }
    if (live.some((b) => b.y + BUBBLE_R > DANGER_Y)) {
      state.mode = "lost";
      state.message = "泡泡压线";
      submitScore("lost");
    }
  }

  function update(dt) {
    updateAim();
    if (state.flash > 0) state.flash -= dt;

    if (state.mode === "playing") {
      state.rowTimer -= dt;
      while (state.rowTimer <= 0 && state.mode === "playing") {
        addPressureRow();
        state.rowTimer += ROW_INTERVAL;
      }
      checkEndState();
    }

    const p = state.shooter.projectile;
    if (p && state.mode !== "won" && state.mode !== "lost") {
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.x - BUBBLE_R <= 50 || p.x + BUBBLE_R >= WIDTH - 50) {
        p.x = clamp(p.x, 50 + BUBBLE_R, WIDTH - 50 - BUBBLE_R);
        p.vx *= -1;
      }
      const collision = state.bubbles.some(
        (b) => !b.falling && Math.hypot(p.x - b.x, p.y - b.y) <= BUBBLE_R * 1.85,
      );
      if (p.y <= PLAY_TOP + BUBBLE_R || collision) placeProjectile(p);
    }

    for (const bubble of state.bubbles) {
      if (!bubble.falling) continue;
      bubble.vy += 620 * dt;
      bubble.y += bubble.vy * dt;
    }
    for (const bubble of state.bubbles) {
      if (bubble.newBorn) bubble.newBorn = Math.max(0, bubble.newBorn - dt);
    }
    state.bubbles = state.bubbles.filter((b) => !b.falling || b.y < HEIGHT + 80);

    for (const particle of state.particles) {
      particle.life -= dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.vy += 220 * dt;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
  }

  function render() {
    setupCanvas();
    drawBackground();
    drawHeader();
    drawPlayfield();
    for (const bubble of state.bubbles) {
      const birthScale = bubble.newBorn ? 1 + bubble.newBorn * 0.22 : 1;
      drawBubble(bubble.x, bubble.y, BUBBLE_R * birthScale, bubble.color, bubble.falling);
    }
    drawParticles();
    drawShooter();
    if (state.shooter.projectile) {
      const p = state.shooter.projectile;
      drawBubble(p.x, p.y, BUBBLE_R, p.color, false);
    }
    if (state.mode === "ready" || state.mode === "won" || state.mode === "lost") drawOverlay();
    if (state.leaderboardOpen) drawLeaderboardModal();
  }

  function drawBackground() {
    const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    gradient.addColorStop(0, "#c8f4ff");
    gradient.addColorStop(0.34, "#fff4b8");
    gradient.addColorStop(0.68, "#f7d2e7");
    gradient.addColorStop(1, "#d8e5ff");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    const glow = ctx.createRadialGradient(725, 140, 20, 725, 140, 250);
    glow.addColorStop(0, "rgba(255,255,255,0.72)");
    glow.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = glow;
    ctx.fillRect(470, 0, 430, 350);

    ctx.fillStyle = "rgba(255,255,255,0.46)";
    for (let i = 0; i < 36; i += 1) {
      const x = (i * 83 + state.rowsAdded * 17) % WIDTH;
      const y = 84 + ((i * 47) % 520);
      ctx.beginPath();
      ctx.arc(x, y, 2 + (i % 5), 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = "rgba(255,255,255,0.3)";
    ctx.lineWidth = 2;
    for (let y = 104; y < HEIGHT; y += 92) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.bezierCurveTo(230, y - 32, 430, y + 42, WIDTH, y - 8);
      ctx.stroke();
    }
  }

  function drawHeader() {
    ctx.save();
    ctx.shadowColor = "rgba(45,79,100,0.18)";
    ctx.shadowBlur = 20;
    ctx.fillStyle = "rgba(255,255,255,0.84)";
    roundRect(28, 16, WIDTH - 56, 46, 8);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#26393b";
    ctx.font = "800 24px system-ui, sans-serif";
    ctx.fillText("泡泡龙", 48, 47);
    ctx.font = "600 16px system-ui, sans-serif";
    drawHudPill(164, 26, 98, `分数 ${state.score}`);
    drawHudPill(272, 26, 92, `发射 ${state.shots}`);
    drawHudPill(374, 26, 146, `新增 ${Math.ceil(Math.max(0, state.rowTimer))}s`);
    ctx.fillStyle = "#2f474b";
    ctx.font = "700 15px system-ui, sans-serif";
    ctx.fillText(state.message, 540, 45);
    drawLeaderboardButton();
  }

  function drawHudPill(x, y, w, label) {
    ctx.fillStyle = "rgba(47,156,149,0.14)";
    roundRect(x, y, w, 25, 8);
    ctx.fill();
    ctx.fillStyle = "#284649";
    ctx.font = "700 14px system-ui, sans-serif";
    ctx.fillText(label, x + 12, y + 17);
  }

  function drawLeaderboardButton() {
    const rect = LEADERBOARD_BUTTON;
    ctx.save();
    ctx.shadowColor = "rgba(47,156,149,0.18)";
    ctx.shadowBlur = 14;
    ctx.fillStyle = state.leaderboardOpen ? "rgba(47,156,149,0.24)" : "rgba(47,156,149,0.14)";
    roundRect(rect.x, rect.y, rect.w, rect.h, 8);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#284649";
    ctx.font = "800 14px system-ui, sans-serif";
    ctx.fillText("排行榜", rect.x + 27, rect.y + 20);
  }

  function drawPlayfield() {
    ctx.save();
    ctx.fillStyle = "rgba(255,255,255,0.23)";
    roundRect(50, PLAY_TOP, WIDTH - 100, DANGER_Y - PLAY_TOP, 8);
    ctx.fill();

    ctx.strokeStyle = "rgba(41,68,73,0.28)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(50, PLAY_TOP);
    ctx.lineTo(WIDTH - 50, PLAY_TOP);
    ctx.lineTo(WIDTH - 50, DANGER_Y + 10);
    ctx.moveTo(50, PLAY_TOP);
    ctx.lineTo(50, DANGER_Y + 10);
    ctx.stroke();

    ctx.setLineDash([9, 10]);
    ctx.lineWidth = 3;
    ctx.strokeStyle = state.mode === "lost" ? "rgba(244,91,105,0.86)" : "rgba(244,91,105,0.42)";
    ctx.beginPath();
    ctx.moveTo(50, DANGER_Y);
    ctx.lineTo(WIDTH - 50, DANGER_Y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "rgba(244,91,105,0.72)";
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.fillText("压线失败", 58, DANGER_Y - 10);
    ctx.restore();
  }

  function drawShooter() {
    const s = state.shooter;
    const aimPath = traceAim();
    ctx.strokeStyle = "rgba(36,48,51,0.42)";
    ctx.lineWidth = 4;
    ctx.setLineDash([8, 9]);
    ctx.beginPath();
    aimPath.forEach((point, index) => {
      if (index === 0) ctx.moveTo(point.x, point.y);
      else ctx.lineTo(point.x, point.y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.save();
    const base = ctx.createRadialGradient(s.x, s.y - 4, 12, s.x, s.y, 70);
    base.addColorStop(0, "rgba(255,255,255,0.7)");
    base.addColorStop(1, "rgba(47,156,149,0)");
    ctx.fillStyle = base;
    ctx.beginPath();
    ctx.arc(s.x, s.y - 4, 70, 0, Math.PI * 2);
    ctx.fill();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.angle + Math.PI / 2);
    ctx.fillStyle = "#31474d";
    ctx.shadowColor = "rgba(31,58,66,0.28)";
    ctx.shadowBlur = 16;
    roundRect(-12, -48, 24, 58, 8);
    ctx.fill();
    ctx.restore();

    drawBubble(s.x, s.y - 22, BUBBLE_R + 3, s.current, false);
    drawBubble(s.x + 72, s.y - 5, BUBBLE_R * 0.75, s.next, false);
    ctx.fillStyle = "#425356";
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.fillText("NEXT", s.x + 50, s.y + 32);
  }

  function traceAim() {
    let x = state.shooter.x;
    let y = state.shooter.y - 30;
    let vx = Math.cos(state.shooter.angle);
    const vy = Math.sin(state.shooter.angle);
    const points = [{ x, y }];
    for (let i = 0; i < 900; i += 12) {
      x += vx * 12;
      y += vy * 12;
      if (x <= 50 + BUBBLE_R || x >= WIDTH - 50 - BUBBLE_R) {
        x = clamp(x, 50 + BUBBLE_R, WIDTH - 50 - BUBBLE_R);
        points.push({ x, y });
        vx *= -1;
      }
      if (y <= PLAY_TOP + 12) break;
    }
    points.push({ x, y });
    return points;
  }

  function drawBubble(x, y, r, color, ghost) {
    const gradient = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.15, x, y, r);
    gradient.addColorStop(0, "#ffffff");
    gradient.addColorStop(0.18, color);
    gradient.addColorStop(1, shade(color, -28));
    const pulse = ghost ? 0.68 : 1;
    ctx.globalAlpha = pulse;
    ctx.save();
    ctx.shadowColor = shade(color, -18);
    ctx.shadowBlur = ghost ? 4 : 10;
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(35,49,53,0.2)";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.68)";
    ctx.beginPath();
    ctx.arc(x - r * 0.32, y - r * 0.35, r * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  function drawParticles() {
    for (const p of state.particles) {
      ctx.globalAlpha = clamp(p.life / 0.45, 0, 1);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawLeaderboardModal() {
    const x = 190;
    const y = 118;
    const w = 520;
    const h = 392;
    ctx.save();
    ctx.fillStyle = "rgba(43,62,68,0.28)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.shadowColor = "rgba(36,55,62,0.24)";
    ctx.shadowBlur = 26;
    ctx.fillStyle = "rgba(255,255,255,0.93)";
    roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.restore();

    ctx.fillStyle = "#26393b";
    ctx.font = "900 26px system-ui, sans-serif";
    ctx.fillText("排行榜", x + 28, y + 45);
    ctx.fillStyle = "#607377";
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.fillText(`当前玩家：${playerName}`, x + 30, y + 69);

    const close = getLeaderboardCloseRect();
    ctx.fillStyle = "rgba(244,91,105,0.12)";
    roundRect(close.x, close.y, close.w, close.h, 8);
    ctx.fill();
    ctx.fillStyle = "#a94753";
    ctx.font = "900 17px system-ui, sans-serif";
    ctx.fillText("×", close.x + 12, close.y + 21);

    const headerY = y + 106;
    ctx.fillStyle = "rgba(47,156,149,0.12)";
    roundRect(x + 28, headerY - 24, w - 56, 32, 8);
    ctx.fill();
    ctx.fillStyle = "#42575c";
    ctx.font = "800 14px system-ui, sans-serif";
    ctx.fillText("名次", x + 48, headerY - 3);
    ctx.fillText("玩家", x + 124, headerY - 3);
    ctx.fillText("分数", x + 286, headerY - 3);
    ctx.fillText("时间", x + 378, headerY - 3);

    if (!leaderboard.length) {
      ctx.fillStyle = "#607377";
      ctx.font = "700 17px system-ui, sans-serif";
      ctx.fillText("还没有成绩，完成一局后会自动入榜。", x + 100, y + 238);
      return;
    }

    leaderboard.slice(0, MAX_LEADERS).forEach((entry, index) => {
      const rowY = y + 138 + index * 30;
      const isLatest = state.lastRank === index + 1 && state.scoreSubmitted;
      if (isLatest) {
        ctx.fillStyle = "rgba(246,200,95,0.28)";
        roundRect(x + 28, rowY - 21, w - 56, 26, 7);
        ctx.fill();
      }
      ctx.fillStyle = index < 3 ? "#d26d35" : "#41565b";
      ctx.font = "900 15px system-ui, sans-serif";
      ctx.fillText(`${index + 1}`, x + 58, rowY);
      ctx.fillStyle = "#2f454a";
      ctx.font = "700 15px system-ui, sans-serif";
      ctx.fillText(entry.name, x + 124, rowY);
      ctx.fillText(String(entry.score), x + 286, rowY);
      ctx.fillText(entry.time || "--", x + 378, rowY);
    });
  }

  function getLeaderboardCloseRect() {
    return { x: 662, y: 138, w: 30, h: 30 };
  }

  function drawOverlay() {
    ctx.save();
    ctx.shadowColor = "rgba(43,66,74,0.22)";
    ctx.shadowBlur = 24;
    ctx.fillStyle = "rgba(255,255,255,0.84)";
    roundRect(250, 236, 400, 160, 8);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = "#26393b";
    ctx.textAlign = "center";
    ctx.font = "800 34px system-ui, sans-serif";
    const title = state.mode === "won" ? "你赢了" : state.mode === "lost" ? "再来一局" : "泡泡龙";
    ctx.fillText(title, WIDTH / 2, 292);
    ctx.font = "600 18px system-ui, sans-serif";
    const rankText = state.lastRank ? `，第 ${state.lastRank} 名` : "";
    const line = state.mode === "ready" ? "点击任意位置开始发射" : `得分 ${state.score}${rankText}，点击重开`;
    ctx.fillText(line, WIDTH / 2, 334);
    ctx.font = "500 15px system-ui, sans-serif";
    ctx.fillStyle = "#526568";
    ctx.fillText("每 10 秒新增一行，越过虚线就失败", WIDTH / 2, 365);
    ctx.textAlign = "left";
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function shade(hex, amount) {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp((n >> 16) + amount, 0, 255);
    const g = clamp(((n >> 8) & 255) + amount, 0, 255);
    const b = clamp((n & 255) + amount, 0, 255);
    return `rgb(${r},${g},${b})`;
  }

  function frame(now) {
    const dt = Math.min(0.04, (now - lastTime) / 1000);
    lastTime = now;
    update(dt);
    render();
    rafId = requestAnimationFrame(frame);
  }

  function renderGameToText() {
    const projectile = state.shooter.projectile
      ? {
          x: Math.round(state.shooter.projectile.x),
          y: Math.round(state.shooter.projectile.y),
          vx: Math.round(state.shooter.projectile.vx),
          vy: Math.round(state.shooter.projectile.vy),
          color: state.shooter.projectile.color,
        }
      : null;
    const liveBubbles = state.bubbles
      .filter((b) => !b.falling)
      .slice(0, 80)
      .map((b) => ({ row: b.row, col: b.col, x: Math.round(b.x), y: Math.round(b.y), color: b.color }));
    return JSON.stringify({
      note: "origin top-left, x right, y down, canvas 900x720",
      mode: state.mode,
      score: state.score,
      canvasPixels: { width: canvas.width, height: canvas.height, scale: renderScale },
      shots: state.shots,
      rowTimer: Number(state.rowTimer.toFixed(2)),
      rowsAdded: state.rowsAdded,
      playerName,
      leaderboard: leaderboard.map((entry, index) => ({
        rank: index + 1,
        name: entry.name,
        score: entry.score,
        time: entry.time || "--",
      })),
      scoreSubmitted: state.scoreSubmitted,
      lastRank: state.lastRank,
      leaderboardOpen: state.leaderboardOpen,
      message: state.message,
      shooter: {
        x: state.shooter.x,
        y: state.shooter.y,
        angle: Number(state.shooter.angle.toFixed(3)),
        current: state.shooter.current,
        next: state.shooter.next,
      },
      projectile,
      bubbleCount: state.bubbles.filter((b) => !b.falling).length,
      fallingCount: state.bubbles.filter((b) => b.falling).length,
      bubbles: liveBubbles,
    });
  }

  function advanceTime(ms) {
    const steps = Math.max(1, Math.round(ms / (1000 / 60)));
    for (let i = 0; i < steps; i += 1) update(1 / 60);
    render();
  }

  canvas.addEventListener("pointermove", setPointerFromEvent);
  canvas.addEventListener("pointerdown", (event) => {
    pointer.down = true;
    setPointerFromEvent(event);
    if (isInsideRect(pointer.x, pointer.y, LEADERBOARD_BUTTON)) {
      toggleLeaderboard();
      return;
    }
    if (state.leaderboardOpen) {
      if (isInsideRect(pointer.x, pointer.y, getLeaderboardCloseRect())) toggleLeaderboard(false);
      return;
    }
    shoot();
  });
  canvas.addEventListener("pointerup", () => {
    pointer.down = false;
  });

  window.addEventListener("keydown", (event) => {
    if (event.key === "r" || event.key === "R") resetGame();
    if (event.key === "n" || event.key === "N") promptPlayerName();
    if (event.key === "l" || event.key === "L") toggleLeaderboard();
    if (event.key === "Escape" && state.leaderboardOpen) toggleLeaderboard(false);
    if (event.key === "f" || event.key === "F") {
      if (document.fullscreenElement) document.exitFullscreen();
      else canvas.requestFullscreen();
    }
    if (event.key === " " || event.key === "Enter") shoot();
    if (event.key === "ArrowLeft") {
      pointer.x = clamp(pointer.x - 40, 60, WIDTH - 60);
      pointer.y = Math.min(pointer.y, SHOOTER_Y - 150);
      updateAim();
    }
    if (event.key === "ArrowRight") {
      pointer.x = clamp(pointer.x + 40, 60, WIDTH - 60);
      pointer.y = Math.min(pointer.y, SHOOTER_Y - 150);
      updateAim();
    }
  });

  window.render_game_to_text = renderGameToText;
  window.advanceTime = advanceTime;
  window.resetBubbleShooter = resetGame;
  window.setBubbleShooterName = setPlayerName;
  window.toggleBubbleShooterLeaderboard = toggleLeaderboard;
  window.getBubbleShooterLeaderboard = () => leaderboard.map((entry) => ({ ...entry }));

  resetGame();
  cancelAnimationFrame(rafId);
  rafId = requestAnimationFrame(frame);
})();
