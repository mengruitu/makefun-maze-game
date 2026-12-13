(() => {
  "use strict";

  const WIDTH = 1280;
  const HEIGHT = 720;
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");
  const darknessCanvas = document.createElement("canvas");
  darknessCanvas.width = WIDTH;
  darknessCanvas.height = HEIGHT;
  const darknessContext = darknessCanvas.getContext("2d");
  const heldKeys = [];
  const buttonRects = {};
  let maze;
  let seen;
  let state = "title";
  let level = 1;
  let oil = 1;
  let elapsed = 0;
  let steps = 0;
  let player = { x: 1, y: 1 };
  let motion = null;
  let repeatWait = 0;
  let facing = { x: 0, y: -1 };
  let exitSeen = false;
  let lastFrame = 0;

  function makeRandom(seed) {
    let value = seed >>> 0;
    if (value === 0) value = 0x6d2b79f5;
    return () => {
      value ^= value << 13;
      value ^= value >>> 17;
      value ^= value << 5;
      return (value >>> 0) / 4294967296;
    };
  }

  function randomSeed() {
    return Math.floor(Math.random() * 0x7fffffff) + 1;
  }

  function shuffle(items, random) {
    const result = items.slice();
    for (let index = result.length - 1; index > 0; index -= 1) {
      const other = Math.floor(random() * (index + 1));
      const value = result[index];
      result[index] = result[other];
      result[other] = value;
    }
    return result;
  }

  function createMaze(width, height, seed, mazeLevel) {
    const random = makeRandom(seed);
    const cells = Array.from({ length: height }, () => Array(width).fill(1));
    const start = { x: 1, y: height - 2 };
    const exit = { x: width - 2, y: 1 };
    const stack = [start];
    cells[start.y][start.x] = 0;

    while (stack.length > 0) {
      const current = stack[stack.length - 1];
      const directions = shuffle([[2, 0], [-2, 0], [0, 2], [0, -2]], random);
      let next = null;
      let connector = null;
      for (const direction of directions) {
        const x = current.x + direction[0];
        const y = current.y + direction[1];
        if (x > 0 && x < width - 1 && y > 0 && y < height - 1 && cells[y][x] === 1) {
          next = { x, y };
          connector = { x: current.x + direction[0] / 2, y: current.y + direction[1] / 2 };
          break;
        }
      }
      if (next) {
        cells[connector.y][connector.x] = 0;
        cells[next.y][next.x] = 0;
        stack.push(next);
      } else {
        stack.pop();
      }
    }

    const deadEnds = [];
    for (let y = 1; y < height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        if (cells[y][x] !== 0 || (x === start.x && y === start.y) || (x === exit.x && y === exit.y)) continue;
        let exits = 0;
        if (cells[y - 1][x] === 0) exits += 1;
        if (cells[y + 1][x] === 0) exits += 1;
        if (cells[y][x - 1] === 0) exits += 1;
        if (cells[y][x + 1] === 0) exits += 1;
        if (exits === 1) deadEnds.push({ x, y });
      }
    }
    const flaskCount = Math.min(8, 3 + Math.floor(mazeLevel * 0.8));
    const oils = shuffle(deadEnds, random).slice(0, flaskCount);
    return { width, height, cells, start, exit, deadEnds, oils, seed };
  }

  function mazePath(from, to) {
    const total = maze.width * maze.height;
    const previous = new Int32Array(total);
    previous.fill(-1);
    const startIndex = from.y * maze.width + from.x;
    const goalIndex = to.y * maze.width + to.x;
    const queue = [startIndex];
    previous[startIndex] = startIndex;
    for (let cursor = 0; cursor < queue.length && previous[goalIndex] === -1; cursor += 1) {
      const index = queue[cursor];
      const x = index % maze.width;
      const y = Math.floor(index / maze.width);
      const neighbors = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
      for (const neighbor of neighbors) {
        const nx = neighbor[0];
        const ny = neighbor[1];
        if (nx < 0 || nx >= maze.width || ny < 0 || ny >= maze.height || maze.cells[ny][nx] !== 0) continue;
        const nextIndex = ny * maze.width + nx;
        if (previous[nextIndex] !== -1) continue;
        previous[nextIndex] = index;
        queue.push(nextIndex);
      }
    }
    if (previous[goalIndex] === -1) return [];
    const path = [];
    let index = goalIndex;
    while (index !== startIndex) {
      path.push({ x: index % maze.width, y: Math.floor(index / maze.width) });
      index = previous[index];
    }
    path.push({ x: from.x, y: from.y });
    path.reverse();
    return path;
  }

  function currentLayout() {
    const tile = Math.min(32, (WIDTH - 96) / maze.width, (HEIGHT - 130) / maze.height);
    const gridWidth = tile * maze.width;
    const gridHeight = tile * maze.height;
    return {
      tile,
      x: (WIDTH - gridWidth) / 2,
      y: 100 + (590 - gridHeight) / 2,
      width: gridWidth,
      height: gridHeight
    };
  }

  function cellIndex(x, y) {
    return y * maze.width + x;
  }

  function hasSight(x0, y0, x1, y1) {
    let x = x0;
    let y = y0;
    const dx = Math.abs(x1 - x0);
    const dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let error = dx - dy;
    while (x !== x1 || y !== y1) {
      const doubled = 2 * error;
      if (doubled > -dy) {
        error -= dy;
        x += sx;
      }
      if (doubled < dx) {
        error += dx;
        y += sy;
      }
      if (x === x1 && y === y1) break;
      if (maze.cells[y][x] === 1) return false;
    }
    return true;
  }

  function revealFrom(origin, radius) {
    const reach = Math.ceil(radius);
    for (let y = Math.max(0, origin.y - reach); y <= Math.min(maze.height - 1, origin.y + reach); y += 1) {
      for (let x = Math.max(0, origin.x - reach); x <= Math.min(maze.width - 1, origin.x + reach); x += 1) {
        const distance = Math.hypot(x - origin.x, y - origin.y);
        if (distance > radius || !hasSight(origin.x, origin.y, x, y)) continue;
        seen[cellIndex(x, y)] = 1;
        if (x === maze.exit.x && y === maze.exit.y) exitSeen = true;
      }
    }
    seen[cellIndex(origin.x, origin.y)] = 1;
  }

  function lightRadius() {
    return Math.max(76, 78 + Math.pow(oil, 0.78) * 174 - (level - 1) * 10);
  }

  function revealCurrent() {
    const layout = currentLayout();
    const cellX = Math.round(player.x);
    const cellY = Math.round(player.y);
    revealFrom({ x: cellX, y: cellY }, lightRadius() / layout.tile);
  }

  function initializeRun(nextLevel, seed, startAtTitle) {
    level = nextLevel;
    const width = 31 + (level - 1) * 4;
    const height = 17 + (level - 1) * 2;
    maze = createMaze(width, height, seed, level);
    seen = new Uint8Array(width * height);
    player = { x: maze.start.x, y: maze.start.y };
    motion = null;
    repeatWait = 0;
    oil = 1;
    elapsed = 0;
    steps = 0;
    exitSeen = false;
    state = startAtTitle ? "title" : "playing";
    revealCurrent();
  }

  function revealShotRoute(path, stride) {
    for (let index = 0; index < path.length; index += stride) {
      const point = path[index];
      revealFrom(point, 4.7);
      seen[cellIndex(point.x, point.y)] = 1;
    }
    const last = path[path.length - 1];
    revealFrom(last, 5.5);
  }

  function configureShot(shot) {
    initializeRun(1, 41027, true);
    const fullPath = mazePath(maze.start, maze.exit);
    if (shot === "start") {
      state = "title";
      revealCurrent();
      return;
    }
    if (shot === "play") {
      const goalLength = fullPath.length;
      let selected = null;
      let selectedScore = Infinity;
      for (const deadEnd of maze.deadEnds) {
        const route = mazePath(maze.start, deadEnd);
        if (route.length < goalLength * 0.32 || route.length > goalLength * 0.76) continue;
        const nearPlayer = route[route.length - 2];
        const score = Math.abs(route.length / goalLength - 0.5);
        if (score < selectedScore) {
          selected = { route, nearPlayer, deadEnd };
          selectedScore = score;
        }
      }
      const route = selected ? selected.route : fullPath.slice(0, Math.floor(fullPath.length * 0.48) + 1);
      const position = selected ? selected.nearPlayer : route[route.length - 1];
      if (selected) {
        maze.oils = [selected.deadEnd, ...maze.oils.filter((cell) => cell.x !== selected.deadEnd.x || cell.y !== selected.deadEnd.y).slice(0, 3)];
      }
      player = { x: position.x, y: position.y };
      steps = route.length - 1;
      elapsed = 96.4;
      oil = 0.68;
      state = "playing";
      revealShotRoute(route, 3);
      revealCurrent();
      return;
    }
    if (shot === "exit") {
      const positionIndex = Math.max(0, fullPath.length - 4);
      const route = fullPath.slice(0, positionIndex + 1);
      player = { x: route[route.length - 1].x, y: route[route.length - 1].y };
      steps = route.length - 1;
      elapsed = 211.8;
      oil = 0.42;
      state = "playing";
      revealShotRoute(route, 2);
      revealFrom(maze.exit, 3);
      revealCurrent();
      return;
    }
    if (shot === "win") {
      player = { x: maze.exit.x, y: maze.exit.y };
      steps = fullPath.length - 1;
      elapsed = 187.6;
      oil = 0.57;
      state = "won";
      seen.fill(1);
      exitSeen = true;
      return;
    }
  }

  function cellCenter(point, layout) {
    return {
      x: layout.x + (point.x + 0.5) * layout.tile,
      y: layout.y + (point.y + 0.5) * layout.tile
    };
  }

  function roundedRect(context, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    context.beginPath();
    context.moveTo(x + r, y);
    context.arcTo(x + width, y, x + width, y + height, r);
    context.arcTo(x + width, y + height, x, y + height, r);
    context.arcTo(x, y + height, x, y, r);
    context.arcTo(x, y, x + width, y, r);
    context.closePath();
  }

  function hashCell(x, y) {
    let value = (x * 374761393 + y * 668265263 + maze.seed * 69069) | 0;
    value = Math.imul(value ^ (value >>> 13), 1274126177);
    return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
  }

  function drawBackground() {
    const gradient = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
    gradient.addColorStop(0, "#111a24");
    gradient.addColorStop(0.52, "#18222c");
    gradient.addColorStop(1, "#090f17");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const vignette = ctx.createRadialGradient(WIDTH * 0.5, HEIGHT * 0.48, 140, WIDTH * 0.5, HEIGHT * 0.48, 780);
    vignette.addColorStop(0, "rgba(38, 52, 65, 0.18)");
    vignette.addColorStop(1, "rgba(1, 4, 9, 0.76)");
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function drawFloor(x, y, tile) {
    const variation = hashCell(x, y);
    const tones = ["#34414c", "#394650", "#313e49", "#3c4851"];
    ctx.fillStyle = tones[Math.floor(variation * tones.length)];
    ctx.fillRect(x, y, tile, tile);
    ctx.strokeStyle = "rgba(132, 147, 155, 0.11)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 0.5, y + 0.5, tile - 1, tile - 1);
    if (variation > 0.58) {
      ctx.fillStyle = "rgba(176, 183, 177, 0.12)";
      ctx.fillRect(x + tile * (0.22 + variation * 0.25), y + tile * 0.29, 1.5, 1.5);
      ctx.fillRect(x + tile * 0.68, y + tile * 0.73, 1, 1);
    }
    if (variation < 0.13) {
      ctx.strokeStyle = "rgba(14, 21, 29, 0.26)";
      ctx.beginPath();
      ctx.moveTo(x + tile * 0.18, y + tile * 0.8);
      ctx.lineTo(x + tile * 0.34, y + tile * 0.72);
      ctx.lineTo(x + tile * 0.42, y + tile * 0.84);
      ctx.stroke();
    }
  }

  function drawWall(x, y, tile, gridX, gridY) {
    const variation = hashCell(gridX + 71, gridY + 19);
    const top = variation > 0.5 ? "#536271" : "#4b5a69";
    const bottom = variation > 0.5 ? "#293744" : "#26333f";
    const gradient = ctx.createLinearGradient(x, y, x, y + tile);
    gradient.addColorStop(0, top);
    gradient.addColorStop(0.16, "#3f4e5b");
    gradient.addColorStop(1, bottom);
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, tile, tile);
    ctx.fillStyle = "rgba(161, 175, 182, 0.24)";
    ctx.fillRect(x + 1, y + 1, tile - 2, Math.max(2, tile * 0.065));
    ctx.fillStyle = "rgba(7, 12, 19, 0.3)";
    ctx.fillRect(x + tile - 2, y + 2, 2, tile - 2);
    ctx.fillRect(x + 2, y + tile - 2, tile - 2, 2);
    ctx.strokeStyle = "rgba(171, 181, 185, 0.13)";
    ctx.lineWidth = 1;
    ctx.strokeRect(x + 2.5, y + 3.5, tile - 5, tile - 6);
    if (variation > 0.37 && tile > 25) {
      ctx.strokeStyle = "rgba(16, 24, 33, 0.45)";
      ctx.beginPath();
      ctx.moveTo(x + tile * 0.25, y + tile * 0.24);
      ctx.lineTo(x + tile * 0.43, y + tile * 0.38);
      ctx.lineTo(x + tile * 0.37, y + tile * 0.55);
      ctx.lineTo(x + tile * 0.52, y + tile * 0.68);
      ctx.stroke();
    }
  }

  function drawExit(layout) {
    const center = cellCenter(maze.exit, layout);
    const size = layout.tile;
    const glow = ctx.createRadialGradient(center.x, center.y, 2, center.x, center.y, size * 2.7);
    glow.addColorStop(0, "rgba(255, 194, 91, 0.62)");
    glow.addColorStop(0.35, "rgba(237, 151, 48, 0.25)");
    glow.addColorStop(1, "rgba(237, 151, 48, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(center.x - size * 2.7, center.y - size * 2.7, size * 5.4, size * 5.4);
    const doorWidth = size * 0.53;
    const doorHeight = size * 0.68;
    const left = center.x - doorWidth / 2;
    const top = center.y - doorHeight / 2 + 2;
    ctx.fillStyle = "#17212a";
    ctx.fillRect(left, top + 4, doorWidth, doorHeight - 4);
    ctx.strokeStyle = "#e6ae59";
    ctx.lineWidth = Math.max(1.4, size * 0.055);
    ctx.beginPath();
    ctx.moveTo(left, top + doorHeight);
    ctx.lineTo(left, top + 7);
    ctx.arc(center.x, top + 7, doorWidth / 2, Math.PI, 0);
    ctx.lineTo(left + doorWidth, top + doorHeight);
    ctx.stroke();
    const portal = ctx.createLinearGradient(left, top, left + doorWidth, top + doorHeight);
    portal.addColorStop(0, "rgba(255, 215, 134, 0.3)");
    portal.addColorStop(0.5, "rgba(245, 174, 75, 0.86)");
    portal.addColorStop(1, "rgba(255, 227, 157, 0.48)");
    ctx.fillStyle = portal;
    ctx.fillRect(left + doorWidth * 0.19, top + doorHeight * 0.35, doorWidth * 0.62, doorHeight * 0.65);
    ctx.fillStyle = "#fff0c7";
    ctx.beginPath();
    ctx.arc(center.x, top + doorHeight * 0.58, Math.max(1.2, size * 0.045), 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFlask(point, layout, time) {
    const center = cellCenter(point, layout);
    const tile = layout.tile;
    const pulse = 0.86 + Math.sin(time * 2.5 + point.x) * 0.1;
    const glow = ctx.createRadialGradient(center.x, center.y, 1, center.x, center.y, tile * 1.2);
    glow.addColorStop(0, "rgba(244, 165, 57, " + (0.32 * pulse) + ")");
    glow.addColorStop(1, "rgba(244, 165, 57, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(center.x - tile * 1.2, center.y - tile * 1.2, tile * 2.4, tile * 2.4);
    ctx.save();
    ctx.translate(center.x, center.y);
    ctx.fillStyle = "#8e5427";
    ctx.beginPath();
    ctx.moveTo(-tile * 0.2, tile * 0.08);
    ctx.quadraticCurveTo(-tile * 0.21, -tile * 0.05, -tile * 0.12, -tile * 0.16);
    ctx.lineTo(-tile * 0.08, -tile * 0.3);
    ctx.lineTo(tile * 0.08, -tile * 0.3);
    ctx.lineTo(tile * 0.12, -tile * 0.16);
    ctx.quadraticCurveTo(tile * 0.21, -tile * 0.05, tile * 0.2, tile * 0.08);
    ctx.quadraticCurveTo(0, tile * 0.28, -tile * 0.2, tile * 0.08);
    ctx.fill();
    ctx.fillStyle = "#f3ab4e";
    ctx.fillRect(-tile * 0.07, -tile * 0.34, tile * 0.14, tile * 0.11);
    ctx.fillStyle = "#ffe0a1";
    ctx.fillRect(-tile * 0.1, -tile * 0.02, tile * 0.055, tile * 0.13);
    ctx.restore();
  }

  function drawPlayer(point, layout, time) {
    const center = cellCenter(point, layout);
    const tile = layout.tile;
    const lamp = {
      x: center.x + facing.x * tile * 0.14 + tile * 0.16,
      y: center.y + facing.y * tile * 0.11 + tile * 0.11
    };
    const glow = ctx.createRadialGradient(lamp.x, lamp.y, 0, lamp.x, lamp.y, tile * 1.15);
    glow.addColorStop(0, "rgba(255, 205, 118, 0.62)");
    glow.addColorStop(0.26, "rgba(245, 164, 70, 0.23)");
    glow.addColorStop(1, "rgba(245, 164, 70, 0)");
    ctx.fillStyle = glow;
    ctx.fillRect(lamp.x - tile * 1.15, lamp.y - tile * 1.15, tile * 2.3, tile * 2.3);
    ctx.fillStyle = "rgba(0, 0, 0, 0.38)";
    ctx.beginPath();
    ctx.ellipse(center.x, center.y + tile * 0.2, tile * 0.27, tile * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#111b27";
    ctx.beginPath();
    ctx.ellipse(center.x, center.y + tile * 0.04, tile * 0.27, tile * 0.31, -0.15, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(144, 162, 170, 0.55)";
    ctx.lineWidth = Math.max(1, tile * 0.035);
    ctx.stroke();
    ctx.fillStyle = "#263542";
    ctx.beginPath();
    ctx.arc(center.x, center.y - tile * 0.12, tile * 0.17, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#0b121a";
    ctx.beginPath();
    ctx.arc(center.x + facing.x * tile * 0.025, center.y - tile * 0.11, tile * 0.115, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffce79";
    ctx.shadowColor = "#ffae4d";
    ctx.shadowBlur = 10 + Math.sin(time * 5) * 2;
    ctx.beginPath();
    ctx.arc(lamp.x, lamp.y, Math.max(2, tile * 0.075), 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
  }

  function drawDarkness(point, layout, time) {
    const center = cellCenter(point, layout);
    const radius = lightRadius();
    darknessContext.clearRect(0, 0, WIDTH, HEIGHT);
    darknessContext.globalCompositeOperation = "source-over";
    darknessContext.fillStyle = "rgba(3, 7, 15, 0.9)";
    darknessContext.fillRect(0, 0, WIDTH, HEIGHT);
    darknessContext.globalCompositeOperation = "destination-out";
    const clear = darknessContext.createRadialGradient(center.x, center.y, 8, center.x, center.y, radius);
    clear.addColorStop(0, "rgba(0, 0, 0, 1)");
    clear.addColorStop(0.68, "rgba(0, 0, 0, 0.84)");
    clear.addColorStop(1, "rgba(0, 0, 0, 0)");
    darknessContext.fillStyle = clear;
    darknessContext.fillRect(center.x - radius, center.y - radius, radius * 2, radius * 2);
    darknessContext.globalCompositeOperation = "source-over";
    ctx.drawImage(darknessCanvas, 0, 0);

    const flicker = 0.93 + Math.sin(time * 6.7) * 0.035 + Math.sin(time * 10.3) * 0.02;
    const warmth = ctx.createRadialGradient(center.x, center.y, 1, center.x, center.y, radius * 0.92);
    warmth.addColorStop(0, "rgba(249, 174, 86, " + (0.19 * flicker) + ")");
    warmth.addColorStop(0.42, "rgba(240, 158, 71, " + (0.09 * flicker) + ")");
    warmth.addColorStop(0.78, "rgba(240, 158, 71, 0.025)");
    warmth.addColorStop(1, "rgba(240, 158, 71, 0)");
    ctx.fillStyle = warmth;
    ctx.fillRect(center.x - radius, center.y - radius, radius * 2, radius * 2);
  }

  function drawMaze(time) {
    const layout = currentLayout();
    drawBackground();
    for (let y = 0; y < maze.height; y += 1) {
      for (let x = 0; x < maze.width; x += 1) {
        const left = layout.x + x * layout.tile;
        const top = layout.y + y * layout.tile;
        if (maze.cells[y][x] === 0) drawFloor(left, top, layout.tile, x, y);
        else drawWall(left, top, layout.tile, x, y);
      }
    }
    drawExit(layout);
    for (const flask of maze.oils) drawFlask(flask, layout, time);
    let position = player;
    if (motion) {
      const t = Math.min(1, motion.progress);
      const eased = t * t * (3 - 2 * t);
      position = {
        x: motion.from.x + (motion.to.x - motion.from.x) * eased,
        y: motion.from.y + (motion.to.y - motion.from.y) * eased
      };
    }
    drawDarkness(position, layout, time);
    drawPlayer(position, layout, time);
    return { layout, position };
  }

  function drawPanel(x, y, width, height, alpha) {
    roundedRect(ctx, x, y, width, height, 14);
    ctx.fillStyle = "rgba(8, 14, 22, " + alpha + ")";
    ctx.fill();
    ctx.strokeStyle = "rgba(159, 174, 181, 0.19)";
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  function drawHud(time) {
    drawPanel(24, 20, 303, 61, 0.84);
    ctx.fillStyle = "#b8c4ca";
    ctx.font = "700 11px Arial, sans-serif";
    ctx.letterSpacing = "1.8px";
    ctx.fillText("LANTERN OIL", 43, 42);
    ctx.letterSpacing = "0px";
    ctx.fillStyle = "rgba(144, 158, 166, 0.3)";
    roundedRect(ctx, 43, 54, 194, 10, 5);
    ctx.fill();
    const barWidth = 194 * Math.max(0, oil);
    if (barWidth > 0) {
      const bar = ctx.createLinearGradient(43, 0, 237, 0);
      bar.addColorStop(0, oil < 0.24 ? "#ad603b" : "#e3a54d");
      bar.addColorStop(1, oil < 0.24 ? "#e07943" : "#ffda86");
      ctx.fillStyle = bar;
      roundedRect(ctx, 43, 54, barWidth, 10, 5);
      ctx.fill();
    }
    ctx.fillStyle = "#f2d49d";
    ctx.font = "12px Arial, sans-serif";
    ctx.fillText(Math.ceil(oil * 100) + "%", 249, 63);

    const stats = [
      { x: 342, width: 119, label: "TIME", value: formatTime(elapsed) },
      { x: 474, width: 128, label: "STEPS", value: String(steps) },
      { x: 615, width: 113, label: "LEVEL", value: String(level).padStart(2, "0") }
    ];
    for (const stat of stats) {
      drawPanel(stat.x, 20, stat.width, 61, 0.78);
      ctx.fillStyle = "#8e9da6";
      ctx.font = "700 10px Arial, sans-serif";
      ctx.letterSpacing = "1.7px";
      ctx.fillText(stat.label, stat.x + 15, 41);
      ctx.letterSpacing = "0px";
      ctx.fillStyle = "#e2e7e5";
      ctx.font = "20px Georgia, serif";
      ctx.fillText(stat.value, stat.x + 15, 66);
    }
    drawMinimap();
  }

  function drawMinimap() {
    const panel = { x: 1020, y: 18, width: 236, height: 112 };
    drawPanel(panel.x, panel.y, panel.width, panel.height, 0.86);
    ctx.fillStyle = "#aebbc1";
    ctx.font = "700 9px Arial, sans-serif";
    ctx.letterSpacing = "1.6px";
    ctx.fillText("THE KNOWN WAY", panel.x + 14, panel.y + 17);
    ctx.letterSpacing = "0px";
    const maxWidth = panel.width - 26;
    const maxHeight = panel.height - 32;
    const cell = Math.min(maxWidth / maze.width, maxHeight / maze.height);
    const left = panel.x + (panel.width - cell * maze.width) / 2;
    const top = panel.y + 23 + (maxHeight - cell * maze.height) / 2;
    for (let y = 0; y < maze.height; y += 1) {
      for (let x = 0; x < maze.width; x += 1) {
        if (seen[cellIndex(x, y)] !== 1) continue;
        if (x === maze.exit.x && y === maze.exit.y && exitSeen) ctx.fillStyle = "#f5c46d";
        else if (maze.cells[y][x] === 0) ctx.fillStyle = "#a9aaa0";
        else ctx.fillStyle = "#50606a";
        ctx.fillRect(left + x * cell, top + y * cell, Math.max(1, cell * 0.83), Math.max(1, cell * 0.83));
      }
    }
    const playerX = left + (player.x + 0.5) * cell;
    const playerY = top + (player.y + 0.5) * cell;
    ctx.fillStyle = "#ffe5a2";
    ctx.beginPath();
    ctx.arc(playerX, playerY, Math.max(2.2, cell * 0.62), 0, Math.PI * 2);
    ctx.fill();
  }

  function formatTime(seconds) {
    const whole = Math.floor(seconds);
    const minutes = Math.floor(whole / 60);
    const remainder = whole % 60;
    return String(minutes).padStart(2, "0") + ":" + String(remainder).padStart(2, "0");
  }

  function drawTitle(time) {
    const overlay = ctx.createLinearGradient(0, 110, 680, 650);
    overlay.addColorStop(0, "rgba(5, 10, 17, 0.81)");
    overlay.addColorStop(0.78, "rgba(7, 12, 18, 0.67)");
    overlay.addColorStop(1, "rgba(8, 14, 21, 0.08)");
    ctx.fillStyle = overlay;
    ctx.fillRect(90, 105, 650, 535);
    ctx.fillStyle = "rgba(238, 186, 107, 0.82)";
    ctx.font = "700 12px Arial, sans-serif";
    ctx.letterSpacing = "3px";
    ctx.fillText("A DESCENT INTO THE OLD STONE", 150, 194);
    ctx.letterSpacing = "0px";
    ctx.fillStyle = "#f2eee2";
    ctx.font = "76px Georgia, serif";
    ctx.fillText("Lantern", 146, 283);
    ctx.fillText("Deep", 146, 357);
    ctx.fillStyle = "#d3b47f";
    ctx.fillRect(151, 382, 72, 2);
    ctx.fillStyle = "#c7d0d0";
    ctx.font = "italic 24px Georgia, serif";
    ctx.fillText("find the door before the light dies", 150, 431);

    const controlsY = 491;
    ctx.fillStyle = "#83939a";
    ctx.font = "700 10px Arial, sans-serif";
    ctx.letterSpacing = "1.8px";
    ctx.fillText("MOVE", 152, controlsY);
    ctx.fillText("OR", 330, controlsY);
    ctx.letterSpacing = "0px";
    drawKeycap("W A S D", 152, controlsY + 15, 146);
    drawKeycap("↑ ↓ ← →", 333, controlsY + 15, 153);
    ctx.fillStyle = "#9da9a9";
    ctx.font = "14px Arial, sans-serif";
    ctx.fillText("Click a visible floor tile beside you to step.", 152, 568);
    const alpha = 0.66 + Math.sin(time * 3.1) * 0.2;
    ctx.fillStyle = "rgba(255, 217, 148, " + alpha + ")";
    ctx.font = "700 14px Arial, sans-serif";
    ctx.letterSpacing = "1px";
    ctx.fillText("CLICK OR PRESS ENTER TO START", 152, 611);
    ctx.letterSpacing = "0px";
  }

  function drawKeycap(label, x, y, width) {
    roundedRect(ctx, x, y, width, 31, 7);
    ctx.fillStyle = "rgba(178, 194, 198, 0.09)";
    ctx.fill();
    ctx.strokeStyle = "rgba(196, 207, 205, 0.24)";
    ctx.stroke();
    ctx.fillStyle = "#dce3dc";
    ctx.font = "700 12px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, x + width / 2, y + 20);
    ctx.textAlign = "left";
  }

  function drawButton(label, rect, primary) {
    roundedRect(ctx, rect.x, rect.y, rect.width, rect.height, 8);
    ctx.fillStyle = primary ? "rgba(198, 135, 57, 0.96)" : "rgba(116, 132, 140, 0.22)";
    ctx.fill();
    ctx.strokeStyle = primary ? "rgba(255, 221, 160, 0.7)" : "rgba(197, 209, 209, 0.27)";
    ctx.stroke();
    ctx.fillStyle = primary ? "#171817" : "#e1e5de";
    ctx.font = "700 13px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(label, rect.x + rect.width / 2, rect.y + 25);
    ctx.textAlign = "left";
  }

  function drawResults(won) {
    ctx.fillStyle = "rgba(3, 7, 13, 0.59)";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    const panel = { x: 385, y: 127, width: 510, height: won ? 470 : 426 };
    drawPanel(panel.x, panel.y, panel.width, panel.height, 0.96);
    ctx.textAlign = "center";
    ctx.fillStyle = won ? "#f2c16c" : "#c98760";
    ctx.font = "700 11px Arial, sans-serif";
    ctx.letterSpacing = "3px";
    ctx.fillText(won ? "THE DOOR OPENS" : "THE DARK HAS FOUND YOU", WIDTH / 2, panel.y + 54);
    ctx.letterSpacing = "0px";
    ctx.fillStyle = "#f1eee4";
    ctx.font = "52px Georgia, serif";
    ctx.fillText(won ? "A way through" : "Lantern out", WIDTH / 2, panel.y + 116);
    ctx.fillStyle = "#98a7a8";
    ctx.font = "16px Georgia, serif";
    ctx.fillText(won ? "You carried the last flame to the threshold." : "The passage closes around your final step.", WIDTH / 2, panel.y + 150);

    const rowY = panel.y + 204;
    const resultStats = [
      { label: "TIME", value: formatTime(elapsed) },
      { label: "STEPS", value: String(steps) },
      { label: "OIL LEFT", value: Math.ceil(oil * 100) + "%" }
    ];
    resultStats.forEach((stat, index) => {
      const x = panel.x + 48 + index * 139;
      ctx.fillStyle = "#77888e";
      ctx.font = "700 10px Arial, sans-serif";
      ctx.letterSpacing = "1.4px";
      ctx.fillText(stat.label, x + 45, rowY, 110);
      ctx.letterSpacing = "0px";
      ctx.fillStyle = "#e5e3d8";
      ctx.font = "26px Georgia, serif";
      ctx.fillText(stat.value, x + 45, rowY + 37);
      if (index < 2) {
        ctx.fillStyle = "rgba(163, 177, 177, 0.17)";
        ctx.fillRect(x + 114, rowY - 19, 1, 63);
      }
    });
    buttonRects.retry = { x: WIDTH / 2 - 87, y: panel.y + panel.height - 77, width: 174, height: 42 };
    if (won) {
      buttonRects.next = { x: WIDTH / 2 - 194, y: panel.y + panel.height - 77, width: 174, height: 42 };
      buttonRects.retry = { x: WIDTH / 2 + 20, y: panel.y + panel.height - 77, width: 174, height: 42 };
      drawButton("NEXT LEVEL", buttonRects.next, true);
      drawButton("PLAY AGAIN", buttonRects.retry, false);
    } else {
      drawButton("TRY AGAIN", buttonRects.retry, true);
    }
    ctx.textAlign = "left";
  }

  function draw(time) {
    const scene = drawMaze(time);
    if (state === "playing") {
      drawHud(time);
    } else if (state === "title") {
      drawTitle(time);
    } else if (state === "won" || state === "lost") {
      drawHud(time);
      drawResults(state === "won");
    }
    return scene;
  }

  function startMove(dx, dy) {
    if (state !== "playing" || motion) return false;
    const x = Math.round(player.x) + dx;
    const y = Math.round(player.y) + dy;
    if (x < 0 || x >= maze.width || y < 0 || y >= maze.height || maze.cells[y][x] !== 0) return false;
    facing = { x: dx, y: dy };
    motion = {
      from: { x: Math.round(player.x), y: Math.round(player.y) },
      to: { x, y },
      progress: 0
    };
    repeatWait = 0.15;
    return true;
  }

  function completeMove() {
    player = { x: motion.to.x, y: motion.to.y };
    motion = null;
    steps += 1;
    const oilIndex = maze.oils.findIndex((flask) => flask.x === player.x && flask.y === player.y);
    if (oilIndex !== -1) {
      maze.oils.splice(oilIndex, 1);
      oil = Math.min(1, oil + 0.26);
    }
    revealCurrent();
    if (player.x === maze.exit.x && player.y === maze.exit.y) {
      state = "won";
      heldKeys.length = 0;
    }
  }

  function directionForKey(code) {
    if (code === "ArrowUp" || code === "KeyW") return { x: 0, y: -1 };
    if (code === "ArrowDown" || code === "KeyS") return { x: 0, y: 1 };
    if (code === "ArrowLeft" || code === "KeyA") return { x: -1, y: 0 };
    if (code === "ArrowRight" || code === "KeyD") return { x: 1, y: 0 };
    return null;
  }

  function beginFromTitle() {
    if (state !== "title") return;
    initializeRun(1, randomSeed(), false);
  }

  function positionAtMouse(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) * WIDTH / rect.width,
      y: (event.clientY - rect.top) * HEIGHT / rect.height
    };
  }

  function onCanvasClick(event) {
    const point = positionAtMouse(event);
    if (state === "title") {
      beginFromTitle();
      return;
    }
    if (state === "won") {
      if (inside(point, buttonRects.next)) initializeRun(level + 1, randomSeed(), false);
      else if (inside(point, buttonRects.retry)) initializeRun(1, randomSeed(), true);
      return;
    }
    if (state === "lost") {
      if (inside(point, buttonRects.retry)) initializeRun(1, randomSeed(), true);
      return;
    }
    if (state !== "playing" || motion) return;
    const layout = currentLayout();
    const x = Math.floor((point.x - layout.x) / layout.tile);
    const y = Math.floor((point.y - layout.y) / layout.tile);
    if (x < 0 || x >= maze.width || y < 0 || y >= maze.height || seen[cellIndex(x, y)] !== 1) return;
    const dx = x - player.x;
    const dy = y - player.y;
    if (Math.abs(dx) + Math.abs(dy) === 1) startMove(dx, dy);
  }

  function inside(point, rect) {
    return rect && point.x >= rect.x && point.x <= rect.x + rect.width && point.y >= rect.y && point.y <= rect.y + rect.height;
  }

  function update(delta) {
    if (state !== "playing") return;
    elapsed += delta;
    oil = Math.max(0, oil - delta * (0.21 + (level - 1) * 0.07));
    repeatWait = Math.max(0, repeatWait - delta);
    if (oil <= 0) {
      state = "lost";
      motion = null;
      heldKeys.length = 0;
      return;
    }
    if (motion) {
      motion.progress += delta / 0.145;
      if (motion.progress >= 1) completeMove();
    } else if (repeatWait <= 0 && heldKeys.length > 0) {
      const direction = directionForKey(heldKeys[heldKeys.length - 1]);
      if (direction) startMove(direction.x, direction.y);
      repeatWait = 0.13;
    }
    revealCurrent();
  }

  function frame(timestamp) {
    const seconds = timestamp / 1000;
    const delta = lastFrame === 0 ? 0 : Math.min(0.05, (timestamp - lastFrame) / 1000);
    lastFrame = timestamp;
    update(delta);
    draw(seconds);
    requestAnimationFrame(frame);
  }

  window.addEventListener("keydown", (event) => {
    const direction = directionForKey(event.code);
    if (direction) {
      event.preventDefault();
      if (!heldKeys.includes(event.code)) heldKeys.push(event.code);
      if (state === "playing" && !motion) {
        startMove(direction.x, direction.y);
      }
      return;
    }
    if (event.code === "Enter" || event.code === "Space") {
      event.preventDefault();
      if (state === "title") beginFromTitle();
      else if (state === "lost") initializeRun(1, randomSeed(), true);
      else if (state === "won") initializeRun(level + 1, randomSeed(), false);
    }
  });

  window.addEventListener("keyup", (event) => {
    const index = heldKeys.indexOf(event.code);
    if (index !== -1) heldKeys.splice(index, 1);
  });
  window.addEventListener("blur", () => {
    heldKeys.length = 0;
  });
  canvas.addEventListener("click", onCanvasClick);

  const shot = window.LANTERN_SHOT;
  if (shot === "start" || shot === "play" || shot === "exit" || shot === "win") {
    configureShot(shot);
  } else {
    initializeRun(1, randomSeed(), true);
  }
  requestAnimationFrame(frame);
})();
