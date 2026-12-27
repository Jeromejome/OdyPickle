// Winners poster: a shareable image of a finished open play — Gold / Silver / Bronze, the full
// standings and every game's result, court by court. Drawn on a canvas, so it downloads as a PNG.
// Uses app.js helpers (standingsRows, teamNames, compareCourtNames, club, posterBlocks).

const POSTER = {
  width: 1080,
  pad: 64,
  font: '"Segoe UI", system-ui, -apple-system, Arial, sans-serif',
  ink: "#17231e",
  muted: "#66716a",
  line: "#e6eae3",
  paper: "#f5f6f2",
  navy: "#1b2b25",
  green: "#b8ef68",
  greenDeep: "#47733a",
  medals: [
    { label: "GOLD", fill: "#f4c542", soft: "#fff3cc", text: "#7a5c00" },
    { label: "SILVER", fill: "#b9c0c9", soft: "#eef0f3", text: "#4c5560" },
    { label: "BRONZE", fill: "#d08a5a", soft: "#f8e6d8", text: "#7d4424" }
  ]
};

const posterEls = {
  dialog: document.querySelector("#poster-dialog"),
  image: document.querySelector("#poster-image"),
  close: document.querySelector("#poster-close"),
  download: document.querySelector("#poster-download"),
  share: document.querySelector("#poster-share"),
  note: document.querySelector("#poster-note"),
  eyebrow: document.querySelector("#poster-eyebrow"),
  kinds: document.querySelectorAll("[data-poster-kind]")
};
let posterFile = null; // { blob, name } of the poster on screen

function posterFont(size, weight = 400) {
  return `${weight} ${size}px ${POSTER.font}`;
}

// Text cut to a width with "…".
function fitText(ctx, text, maxWidth) {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

function roundRect(ctx, x, y, w, h, r, fill, stroke) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawText(ctx, text, x, y, { size = 24, weight = 400, color = POSTER.ink, align = "left", max, spacing } = {}) {
  ctx.font = posterFont(size, weight);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  if ("letterSpacing" in ctx) ctx.letterSpacing = spacing ? `${spacing}px` : "0px";
  ctx.fillText(max ? fitText(ctx, text, max) : text, x, y);
  if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
}

// One line of text at the biggest size (from `size` down to `minSize`) that fits `max`; cut with "…"
// only if even the smallest size doesn't fit.
function drawFittedLine(ctx, text, x, y, { size, minSize, max, ...rest }) {
  let fontSize = size;
  for (; fontSize > minSize; fontSize -= 1) {
    ctx.font = posterFont(fontSize, rest.weight || 400);
    if ("letterSpacing" in ctx) ctx.letterSpacing = rest.spacing ? `${rest.spacing}px` : "0px";
    const fits = ctx.measureText(text).width <= max;
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    if (fits) break;
  }
  drawText(ctx, text, x, y, { ...rest, size: fontSize, max });
}

// The club name for the narrow Top 3 panel: one big line if it fits, otherwise two lines (split
// between words), otherwise cut. Returns how much lower the next line should go.
function drawClubNameBlock(ctx, name, x, y, max) {
  const style = { weight: 800, color: POSTER.green, spacing: 2 };
  const width = (text, size) => {
    ctx.font = posterFont(size, 800);
    if ("letterSpacing" in ctx) ctx.letterSpacing = "2px";
    const measured = ctx.measureText(text).width;
    if ("letterSpacing" in ctx) ctx.letterSpacing = "0px";
    return measured;
  };
  for (let size = 38; size >= 28; size -= 1) {
    if (width(name, size) <= max) {
      drawText(ctx, name, x, y, { ...style, size, max });
      return 0;
    }
  }
  const words = name.split(/\s+/);
  if (words.length > 1) {
    for (let size = 30; size >= 20; size -= 1) {
      let best = null;
      for (let i = 1; i < words.length; i += 1) {
        const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
        const widest = Math.max(...lines.map((line) => width(line, size)));
        if (!best || widest < best.widest) best = { lines, widest };
      }
      if (best.widest <= max || size === 20) {
        const lineHeight = Math.round(size * 1.18);
        drawText(ctx, best.lines[0], x, y, { ...style, size, max });
        drawText(ctx, best.lines[1], x, y + lineHeight, { ...style, size, max });
        return lineHeight;
      }
    }
  }
  drawText(ctx, name, x, y, { ...style, size: 28, max });
  return 0;
}

// A pickleball: a disc with the ball's ring of holes. `alpha` keeps it faint as a background design.
function drawPickleball(ctx, cx, cy, radius, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = POSTER.green;
  ctx.fill();
  ctx.fillStyle = POSTER.navy;
  // Holes: one in the middle, then rings of 6 and 12, like a real outdoor ball.
  const hole = radius * 0.11;
  const rings = [[0, 1], [radius * 0.38, 6], [radius * 0.72, 12]];
  rings.forEach(([distance, count], ring) => {
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2 + ring * 0.26;
      ctx.beginPath();
      ctx.arc(cx + Math.cos(angle) * distance, cy + Math.sin(angle) * distance, hole, 0, Math.PI * 2);
      ctx.fill();
    }
  });
  ctx.restore();
}

// A pickleball paddle outline (head + handle), tilted by `angle` radians.
function drawPaddle(ctx, cx, cy, size, angle, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy);
  ctx.rotate(angle);
  ctx.strokeStyle = POSTER.green;
  ctx.lineWidth = size * 0.035;
  const w = size * 0.78;
  const h = size;
  ctx.beginPath();
  ctx.roundRect(-w / 2, -h / 2, w, h, [w * 0.42, w * 0.42, w * 0.22, w * 0.22]);
  ctx.stroke();
  // Edge guard line just inside the head
  ctx.globalAlpha = alpha * 0.6;
  ctx.beginPath();
  ctx.roundRect(-w / 2 + size * 0.06, -h / 2 + size * 0.06, w - size * 0.12, h - size * 0.12, [w * 0.36, w * 0.36, w * 0.17, w * 0.17]);
  ctx.stroke();
  // Handle
  ctx.globalAlpha = alpha;
  ctx.fillStyle = POSTER.green;
  ctx.beginPath();
  ctx.roundRect(-size * 0.09, h / 2 - size * 0.02, size * 0.18, size * 0.5, size * 0.06);
  ctx.fill();
  ctx.restore();
}

// Pickleball design for the dark panel: a court's kitchen lines, a paddle and a ball, faint, kept
// in the lower right so they sit behind nothing important.
function drawPanelDecor(ctx, panelWidth, height) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, panelWidth, height);
  ctx.clip();
  // Court lines sweeping across the bottom corner
  ctx.strokeStyle = POSTER.green;
  ctx.lineWidth = 3;
  ctx.globalAlpha = 0.08;
  [[0, 560, panelWidth, 455], [0, 610, panelWidth, 505]].forEach(([x1, y1, x2, y2]) => {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  });
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(270, height);
  ctx.lineTo(panelWidth, 500);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.restore();
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, panelWidth, height);
  ctx.clip();
  drawPaddle(ctx, panelWidth - 100, height - 160, 132, -0.5, 0.22);
  drawPickleball(ctx, panelWidth - 18, height - 22, 72, 0.2);
  ctx.restore();
}

// The club's logo (uploaded on the Owner dashboard), loaded once per address. Loaded with CORS so
// the poster can still be saved; if it can't be loaded, posters are drawn without it.
const logoCache = new Map();
function loadClubLogo() {
  const url = club && club.logo_url;
  if (!url) return Promise.resolve(null);
  if (!logoCache.has(url)) {
    logoCache.set(url, new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = "anonymous";
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      // Its own address, so the browser doesn't reuse the page's non-CORS copy of the logo.
      img.src = `${url}${url.includes("?") ? "&" : "?"}poster=1`;
    }));
  }
  return logoCache.get(url);
}

// The logo inside a white disc (fitted, not cropped), with a soft ring.
function drawLogo(ctx, img, cx, cy, radius) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = "#fff";
  ctx.fill();
  ctx.clip();
  const box = radius * 2 * 0.8;
  const scale = Math.min(box / img.naturalWidth, box / img.naturalHeight);
  const w = img.naturalWidth * scale;
  const h = img.naturalHeight * scale;
  ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  ctx.restore();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(184, 239, 104, .7)";
  ctx.lineWidth = Math.max(3, radius * 0.06);
  ctx.stroke();
}

// A podium name, centred on `baseline`: full size if it fits, otherwise a bit smaller, otherwise
// on two lines (split between words), and only then cut with "…".
function drawFittedName(ctx, name, cx, baseline, size, maxWidth) {
  const style = (fontSize) => ({ size: fontSize, weight: 800, align: "center", max: maxWidth });
  const fits = (fontSize, text) => {
    ctx.font = posterFont(fontSize, 800);
    return ctx.measureText(text).width <= maxWidth;
  };
  for (let fontSize = size; fontSize >= Math.round(size * 0.72); fontSize -= 2) {
    if (fits(fontSize, name)) return drawText(ctx, name, cx, baseline, style(fontSize));
  }
  const words = name.trim().split(/\s+/);
  let small = Math.round(size * 0.62);
  if (words.length > 1) {
    // The split that keeps the two lines closest in length — never starting a line with "&",
    // so a team reads "Danica &" / "Edzen".
    let best = null;
    ctx.font = posterFont(small, 800);
    for (let i = 1; i < words.length; i += 1) {
      if (words[i] === "&") continue;
      const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
      if (!best || widest < best.widest) best = { lines, widest };
    }
    // Shrink the two lines (to about half the full size) before anything gets cut.
    const smallest = Math.round(size * 0.5);
    while (small > smallest && best.lines.some((line) => !fits(small, line))) small -= 1;
    const lineHeight = small * 1.1;
    drawText(ctx, best.lines[0], cx, baseline - lineHeight * 0.55, style(small));
    drawText(ctx, best.lines[1], cx, baseline + lineHeight * 0.45, style(small));
    return;
  }
  drawText(ctx, name, cx, baseline, style(small));
}

// A medal: coloured disc with the place number.
function drawMedal(ctx, cx, cy, radius, place) {
  const medal = POSTER.medals[place - 1];
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = medal.fill;
  ctx.fill();
  ctx.beginPath();
  ctx.arc(cx, cy, radius * 0.78, 0, Math.PI * 2);
  ctx.strokeStyle = "rgba(255,255,255,.65)";
  ctx.lineWidth = Math.max(2, radius * 0.08);
  ctx.stroke();
  ctx.font = posterFont(Math.round(radius * 0.95), 800);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(place), cx, cy + radius * 0.04);
  ctx.textBaseline = "alphabetic";
}

function posterData(block, logo = null) {
  const rows = standingsRows(block.games).map((row, index) => {
    const games = row.wins + row.losses;
    return { ...row, rank: index + 1, games, rate: games ? Math.round((row.wins / games) * 100) : 0 };
  });
  // Medals only for players who won at least one game (same rule as the standings card).
  const podium = rows.slice(0, 3).filter((row) => row.wins > 0);
  const byCourt = new Map();
  block.games.forEach((game) => {
    if (!byCourt.has(game.court)) byCourt.set(game.court, []);
    byCourt.get(game.court).push(game);
  });
  const courts = [...byCourt.entries()]
    .sort((a, b) => compareCourtNames(a[0], b[0]))
    .map(([court, list]) => ({
      court,
      games: list.map(({ match }, index) => {
        const winners = match.winner === "A" ? match.teamA : match.teamB;
        const losers = match.winner === "A" ? match.teamB : match.teamA;
        return { round: index + 1, winners: teamNames(winners), losers: teamNames(losers) };
      })
    }));
  const session = block.session || {};
  return {
    rows,
    podium,
    courts,
    clubName: club && club.name ? club.name : "Our club",
    title: block.dayTitle,
    time: block.heading.time,
    venue: session.venue || "",
    gameCount: block.games.length,
    logo,
    date: session.date || "",
    // Wording: the posters are shared by open plays and tournaments.
    fullTitle: "Open Play Winners",
    topTitle: "Top 3 Winners",
    topLines: [block.dayTitle, block.heading.time, session.venue || ""],
    entryWord: "player",
    metric: { label: "WIN %", value: (row) => `${row.rate}%` },
    fileName: "winners",
    spotEvent: ["Open Play", session.venue, block.heading.time].filter(Boolean).join("  ·  "),
    spotDate: block.dayTitle
  };
}

// Poster data for a finished tournament: medals from the tournament itself, standings with points
// (when scores were entered), and every game in play order with its stage and score.
function tournamentPosterData(block, logo) {
  const { tournament, games } = block;
  const standings = tournamentStandingRows(tournament, games);
  const rows = standings.map((row, index) => {
    const played = row.wins + row.losses;
    return { ...row, rank: index + 1, games: played, rate: played ? Math.round((row.wins / played) * 100) : 0 };
  });
  const medals = tournamentMedals(tournament) || tournament.medals || {};
  const byId = new Map(rows.map((row) => [row.id, row]));
  const podium = [medals.gold, medals.silver, medals.bronze].map((id) => (id ? byId.get(id) : null));
  const anyScores = rows.some((row) => row.scored);
  const gameList = [...games].sort(playOrder).map((match) => {
    const hasScore = Number.isInteger(match.scoreA) && Number.isInteger(match.scoreB);
    const winA = match.winner === "A";
    return {
      stage: matchLabel(tournament, match).replace(/^[^\p{L}\p{N}]+/u, ""), // drop the medal emoji
      court: match.court || "",
      winners: entryName(tournament, winA ? match.a : match.b) || "TBD",
      losers: entryName(tournament, winA ? match.b : match.a) || "TBD",
      score: hasScore ? (winA ? `${match.scoreA}–${match.scoreB}` : `${match.scoreB}–${match.scoreA}`) : ""
    };
  });
  const dateText = tournament.date ? formatSessionDate(tournament.date) : "";
  const kind = `${categoryOf(tournament).label} · ${formatLabel(tournament)}`;
  const doubles = isDoublesCategory(tournament);
  return {
    rows,
    podium,
    courts: [],
    gameList,
    clubName: club && club.name ? club.name : "Our club",
    title: dateText,
    time: kind,
    venue: tournament.venue || "",
    gameCount: games.length,
    logo,
    date: tournament.date || "",
    fullTitle: tournament.name,
    topTitle: tournament.name,
    topLines: [`Top 3 · ${kind}`, dateText, tournament.venue || ""],
    entryWord: doubles ? "team" : "player",
    metric: anyScores
      ? { label: "PTS +/−", value: (row) => (row.scored ? `${row.pf - row.pa > 0 ? "+" : ""}${row.pf - row.pa}` : "—") }
      : { label: "WIN %", value: (row) => `${row.rate}%` },
    fileName: tournament.name || "tournament",
    spotEvent: [tournament.name, categoryOf(tournament).label, tournament.venue].filter(Boolean).join("  ·  "),
    spotDate: dateText
  };
}

// Dark band with club, title, and date · time · venue. Returns where the content below starts.
function drawPosterHeader(ctx, data, title) {
  const { width, pad } = POSTER;
  const inner = width - pad * 2;
  const headerHeight = 300;
  if (ctx) {
    ctx.fillStyle = POSTER.navy;
    ctx.fillRect(0, 0, width, headerHeight);
    ctx.fillStyle = POSTER.green;
    ctx.fillRect(0, headerHeight - 10, width, 10);
    // Club logo on the right of the band; the text keeps clear of it.
    const logoRadius = 92;
    const textMax = data.logo ? inner - logoRadius * 2 - 32 : inner;
    if (data.logo) drawLogo(ctx, data.logo, width - pad - logoRadius, headerHeight / 2 - 4, logoRadius);
    drawFittedLine(ctx, data.clubName.toUpperCase(), pad, 98, { size: 44, minSize: 26, weight: 800, color: POSTER.green, spacing: 3, max: textMax });
    drawFittedLine(ctx, title, pad, 176, { size: 62, minSize: 34, weight: 800, color: "#fff", max: textMax });
    const when = [data.title, data.time, data.venue].filter(Boolean).join("  ·  ");
    drawText(ctx, when, pad, 234, { size: 26, weight: 500, color: "#cfd8d2", max: textMax });
  }
  return headerHeight + 56;
}

// Podium sizes: compact for the full-results poster, large for the Top 3 poster.
const PODIUM = {
  compact: { cardHeight: 342, lift: [36, 0, 56], radius: 26, medalY: 66, medal: 42, pillY: 124, pillW: 124, pillH: 34, pillText: 18,
    nameY: 206, nameSize: [40, 34], recordY: 248, recordSize: 24 },
  // Top 3 landscape poster (1200 × 630 layout).
  landscape: { cardHeight: 396, lift: [36, 0, 62], radius: 24, gap: 18, medalY: 82, medal: 52, pillY: 150, pillW: 140, pillH: 36, pillText: 17,
    nameY: 240, nameSize: [44, 36], recordY: 290, recordSize: 24 }
};

// Silver | Gold | Bronze, Gold tallest, all standing on the same line. Draws across the poster's
// content width, or inside `area` ({ x, width }) when given. Returns the height used.
function drawPodium(ctx, data, y, size, area) {
  const { width, pad } = POSTER;
  const left = area ? area.x : pad;
  const inner = area ? area.width : width - pad * 2;
  const p = PODIUM[size];
  const gap = p.gap || 24;
  const slotWidth = (inner - 2 * gap) / 3;
  const order = [1, 0, 2]; // silver left, gold centre, bronze right
  if (ctx) {
    order.forEach((placeIndex, column) => {
      const row = data.podium[placeIndex];
      const medal = POSTER.medals[placeIndex];
      const x = left + column * (slotWidth + gap);
      const top = y + p.lift[column];
      const height = p.cardHeight - p.lift[column];
      roundRect(ctx, x, top, slotWidth, height, p.radius, row ? "#fff" : "#fbfcfa", row ? medal.fill : POSTER.line);
      const cx = x + slotWidth / 2;
      drawMedal(ctx, cx, top + p.medalY, p.medal, placeIndex + 1);
      roundRect(ctx, cx - p.pillW / 2, top + p.pillY, p.pillW, p.pillH, p.pillH / 2, medal.soft);
      drawText(ctx, medal.label, cx, top + p.pillY + p.pillH / 2 + p.pillText * 0.36, { size: p.pillText, weight: 800, color: medal.text, align: "center", spacing: 2 });
      if (row) {
        drawFittedName(ctx, row.name, cx, top + p.nameY, p.nameSize[placeIndex === 0 ? 0 : 1], slotWidth - 32);
        drawText(ctx, `${row.wins}–${row.losses}  ·  ${row.rate}%`, cx, top + p.recordY, { size: p.recordSize, weight: 600, color: POSTER.muted, align: "center" });
        if (p.gamesY) {
          drawText(ctx, `${row.games} ${row.games === 1 ? "game" : "games"}`, cx, top + p.gamesY, { size: p.gamesSize, weight: 500, color: POSTER.muted, align: "center" });
        }
      } else {
        drawText(ctx, "—", cx, top + p.nameY, { size: p.nameSize[1], weight: 700, color: POSTER.muted, align: "center" });
      }
    });
  }
  return p.cardHeight;
}

// "13 games · 10 players" (or "6 teams" for doubles tournaments).
function posterTotals(data) {
  const entries = data.rows.length;
  return `${data.gameCount} ${data.gameCount === 1 ? "game" : "games"}  ·  ${entries} ${data.entryWord}${entries === 1 ? "" : "s"}`;
}

// "13 games · 10 players" and the OdyZPickle mark. Returns the bottom of the poster.
function drawPosterFooter(ctx, data, y) {
  const { width, pad } = POSTER;
  const inner = width - pad * 2;
  if (ctx) {
    ctx.fillStyle = POSTER.line;
    ctx.fillRect(pad, y, inner, 2);
    drawText(ctx, posterTotals(data), pad, y + 52, { size: 22, weight: 600, color: POSTER.muted });
    ctx.font = posterFont(20, 800);
    const right = pad + inner;
    const wPickle = ctx.measureText("Pickle").width;
    const wZ = ctx.measureText("Z").width;
    const wOdy = ctx.measureText("Ody").width;
    drawText(ctx, "Pickle", right, y + 53, { size: 20, weight: 800, color: POSTER.navy, align: "right" });
    drawText(ctx, "Z", right - wPickle, y + 53, { size: 20, weight: 800, color: "#6d5bf5", align: "right" });
    drawText(ctx, "Ody", right - wPickle - wZ, y + 53, { size: 20, weight: 800, color: POSTER.navy, align: "right" });
    drawText(ctx, "Made with", right - wPickle - wZ - wOdy - 7, y + 52, { size: 16, weight: 500, color: POSTER.muted, align: "right" });
  }
  return y + 96;
}

// Top 3 poster, landscape (1200 × 630, Facebook's shared-image shape): club, title and date on a
// dark panel at the left, the podium on the right. Called with ctx = null to measure the height.
function paintTopThree(ctx, data) {
  const width = 1200;
  const height = 630;
  const panel = 430;
  if (!ctx) return height;

  // Left panel
  ctx.fillStyle = POSTER.navy;
  ctx.fillRect(0, 0, panel, height);
  drawPanelDecor(ctx, panel, height);
  ctx.fillStyle = POSTER.green;
  ctx.fillRect(panel, 0, 8, height);
  const x = 52;
  const max = panel - x - 36;
  // Logo, then the club name (big), the title, and when / where.
  let y = 50;
  if (data.logo) {
    drawLogo(ctx, data.logo, x + 50, y + 50, 50);
    y += 100 + 52;
  } else {
    y += 96; // no logo: start a little lower so the panel stays balanced
  }
  y += drawClubNameBlock(ctx, data.clubName.toUpperCase(), x, y, max);
  drawFittedLine(ctx, data.topTitle, x, y + 56, { size: 40, minSize: 24, weight: 800, color: "#fff", max });
  data.topLines.filter(Boolean).forEach((line, index) => {
    drawText(ctx, line, x, y + 108 + index * 30, { size: 21, weight: 500, color: "#cfd8d2", max });
  });
  drawText(ctx, posterTotals(data), x, y + 108 + 3 * 30 + 22, { size: 18, weight: 600, color: "#9fb0a6", max });
  // "Made with OdyZPickle", small, at the bottom of the panel
  drawText(ctx, "Made with", x, 584, { size: 13, weight: 500, color: "#8fa196" });
  ctx.font = posterFont(13, 500);
  let wx = x + ctx.measureText("Made with").width + 6;
  [["Ody", "#dfe7e2"], ["Z", "#a99bff"], ["Pickle", "#dfe7e2"]].forEach(([part, color]) => {
    drawText(ctx, part, wx, 585, { size: 16, weight: 800, color });
    ctx.font = posterFont(16, 800);
    wx += ctx.measureText(part).width;
  });

  // Podium on the right, standing on the same line as the panel's footer
  const left = panel + 8 + 40;
  drawPodium(ctx, data, Math.round((height - PODIUM.landscape.cardHeight) / 2), "landscape", { x: left, width: width - left - 40 });
  return height;
}

// Full results poster: podium, standings and every game. Called with ctx = null to measure the height.
function paintPoster(ctx, data) {
  const { width, pad } = POSTER;
  const inner = width - pad * 2;
  let y = drawPosterHeader(ctx, data, data.fullTitle);
  y += drawPodium(ctx, data, y, "compact") + 48;
  // ---- standings
  const rowHeight = 52;
  const maxRows = 20;
  const shown = data.rows.slice(0, maxRows);
  const extra = data.rows.length - shown.length;
  const standingsHeight = 92 + 44 + shown.length * rowHeight + (extra ? 48 : 0) + 20;
  if (ctx) {
    roundRect(ctx, pad, y, inner, standingsHeight, 26, "#fff", POSTER.line);
    drawText(ctx, "STANDINGS", pad + 32, y + 60, { size: 24, weight: 800, color: POSTER.greenDeep, spacing: 3 });
    const word = data.entryWord;
    drawText(ctx, `${data.rows.length} ${word}${data.rows.length === 1 ? "" : "s"}`, pad + inner - 32, y + 60, { size: 22, weight: 600, color: POSTER.muted, align: "right" });
    const cols = { rank: pad + 56, name: pad + 104, wl: pad + inner - 330, rate: pad + inner - 190, games: pad + inner - 70 };
    const headY = y + 120;
    [["#", cols.rank, "center"], [word.toUpperCase(), cols.name, "left"], ["W–L", cols.wl, "center"], [data.metric.label, cols.rate, "center"], ["GAMES", cols.games, "center"]]
      .forEach(([label, x, align]) => drawText(ctx, label, x, headY, { size: 18, weight: 700, color: POSTER.muted, align, spacing: 2 }));
    shown.forEach((row, index) => {
      const top = headY + 16 + index * rowHeight;
      const mid = top + rowHeight / 2 + 9;
      const place = data.podium.indexOf(row); // 0 gold, 1 silver, 2 bronze, -1 no medal
      if (place >= 0) roundRect(ctx, pad + 20, top + 4, inner - 40, rowHeight - 8, 14, POSTER.medals[place].soft);
      else if (index) {
        ctx.fillStyle = POSTER.line;
        ctx.fillRect(pad + 32, top, inner - 64, 1);
      }
      drawText(ctx, String(row.rank), cols.rank, mid, { size: 24, weight: 800, align: "center" });
      let nameX = cols.name;
      if (place >= 0) {
        drawMedal(ctx, nameX + 14, mid - 9, 15, place + 1);
        nameX += 40;
      }
      drawText(ctx, row.name, nameX, mid, { size: 26, weight: 600, max: cols.wl - nameX - 60 });
      drawText(ctx, `${row.wins}–${row.losses}`, cols.wl, mid, { size: 26, weight: 700, align: "center" });
      drawText(ctx, data.metric.value(row), cols.rate, mid, { size: 24, weight: 500, color: POSTER.muted, align: "center" });
      drawText(ctx, String(row.games), cols.games, mid, { size: 24, weight: 500, color: POSTER.muted, align: "center" });
    });
    if (extra) {
      drawText(ctx, `+ ${extra} more ${data.entryWord}${extra === 1 ? "" : "s"}`, pad + inner / 2, headY + 16 + shown.length * rowHeight + 36,
        { size: 22, weight: 600, color: POSTER.muted, align: "center" });
    }
  }
  y += standingsHeight + 40;

  // ---- game results: a tournament lists its games in play order with scores; an open play goes
  // court by court (two columns).
  if (ctx) drawText(ctx, "GAME RESULTS", pad, y + 30, { size: 24, weight: 800, color: POSTER.greenDeep, spacing: 3 });
  y += 56;
  if (data.gameList) {
    const rowH = 76;
    const cardH = 24 + data.gameList.length * rowH + 12;
    if (ctx) {
      roundRect(ctx, pad, y, inner, cardH, 22, "#fff", POSTER.line);
      data.gameList.forEach((game, index) => {
        const top = y + 24 + index * rowH;
        if (index) {
          ctx.fillStyle = POSTER.line;
          ctx.fillRect(pad + 26, top - 6, inner - 52, 1);
        }
        const stage = [game.stage, game.court].filter(Boolean).join("  ·  ");
        drawText(ctx, stage.toUpperCase(), pad + 28, top + 22, { size: 17, weight: 700, color: "#5d7d93", spacing: 1, max: inner - 56 });
        const base = top + 56;
        ctx.font = posterFont(24, 800);
        const winners = fitText(ctx, game.winners, inner * 0.38);
        drawText(ctx, winners, pad + 28, base, { size: 24, weight: 800, color: POSTER.greenDeep });
        let after = pad + 28 + ctx.measureText(winners).width + 14;
        if (game.score) {
          ctx.font = posterFont(22, 800);
          const w = ctx.measureText(game.score).width + 22;
          roundRect(ctx, after, base - 25, w, 34, 8, "#f1f4ee");
          drawText(ctx, game.score, after + w / 2, base - 1, { size: 22, weight: 800, align: "center" });
          after += w + 14;
        }
        drawText(ctx, `beat ${game.losers}`, after, base, { size: 22, weight: 500, color: POSTER.muted, max: pad + inner - 28 - after });
      });
    }
    y += cardH + 24;
  }
  const gap = 24;
  const columns = data.courts.length > 1 ? 2 : 1;
  const colWidth = (inner - gap * (columns - 1)) / columns;
  const gameRow = 46;
  for (let i = 0; i < data.courts.length; i += columns) {
    const pair = data.courts.slice(i, i + columns);
    const cardHeight2 = 84 + Math.max(...pair.map((court) => court.games.length)) * gameRow + 16;
    if (ctx) {
      pair.forEach((court, column) => {
        const x = pad + column * (colWidth + gap);
        roundRect(ctx, x, y, colWidth, cardHeight2, 22, "#fff", POSTER.line);
        drawText(ctx, court.court.toUpperCase(), x + 26, y + 50, { size: 22, weight: 800, color: "#3f5f78", spacing: 2, max: colWidth - 170 });
        drawText(ctx, `${court.games.length} ${court.games.length === 1 ? "game" : "games"}`, x + colWidth - 26, y + 50,
          { size: 20, weight: 600, color: POSTER.muted, align: "right" });
        court.games.forEach((game, index) => {
          const base = y + 84 + index * gameRow + 30;
          drawText(ctx, `R${game.round}`, x + 26, base, { size: 20, weight: 700, color: "#6c8aa0" });
          ctx.font = posterFont(22, 800);
          const winners = fitText(ctx, game.winners, (colWidth - 110) * 0.55);
          drawText(ctx, winners, x + 78, base, { size: 22, weight: 800, color: POSTER.greenDeep });
          const after = x + 78 + ctx.measureText(winners).width + 10;
          drawText(ctx, `beat ${game.losers}`, after, base, { size: 22, weight: 500, color: POSTER.muted, max: x + colWidth - 26 - after });
        });
      });
    }
    y += cardHeight2 + gap;
  }

  return drawPosterFooter(ctx, data, y + 16);
}

// ---------------------------------------------------------------- medalist spotlight posters
// One poster per medal winner, in OdyZPickle's own look: dark court-green background with a faint
// top-down pickleball court, a large metallic medal with a glow in its colour, the player's name and
// stat tiles. 1200 × 800 layout, saved at 2×.

const METALS = [
  { name: "GOLD", stops: ["#fff3c4", "#f4c542", "#c58b10"], ink: "#5f4100", glow: "244, 197, 66", accent: "#f6cf5a" },
  { name: "SILVER", stops: ["#ffffff", "#cfd6de", "#8b96a2"], ink: "#38414b", glow: "207, 214, 222", accent: "#dfe5ec" },
  { name: "BRONZE", stops: ["#ffdcc2", "#d38c59", "#8c4b22"], ink: "#552a0f", glow: "211, 140, 89", accent: "#e8a477" }
];

// A pickleball court seen from above: outline, net, kitchen (non-volley) lines and centre lines.
function drawCourtLines(ctx, x, y, w, h, color, alpha) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(x, y, w, h);
  const net = x + w / 2;
  const kitchen = w * 0.159; // 7 ft of a 44 ft court
  ctx.beginPath();
  ctx.moveTo(net - kitchen, y);
  ctx.lineTo(net - kitchen, y + h);
  ctx.moveTo(net + kitchen, y);
  ctx.lineTo(net + kitchen, y + h);
  ctx.moveTo(x, y + h / 2);
  ctx.lineTo(net - kitchen, y + h / 2);
  ctx.moveTo(net + kitchen, y + h / 2);
  ctx.lineTo(x + w, y + h / 2);
  ctx.stroke();
  ctx.setLineDash([14, 12]);
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(net, y - 18);
  ctx.lineTo(net, y + h + 18);
  ctx.stroke();
  ctx.restore();
}

// Four-point sparkle.
function drawSparkle(ctx, cx, cy, size, color) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(cx, cy - size);
  ctx.quadraticCurveTo(cx, cy, cx + size, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy + size);
  ctx.quadraticCurveTo(cx, cy, cx - size, cy);
  ctx.quadraticCurveTo(cx, cy, cx, cy - size);
  ctx.fill();
  ctx.restore();
}

// Metallic medal on a two-strap ribbon, with its place number.
function drawMetalMedal(ctx, cx, cy, r, place) {
  const metal = METALS[place];
  // Ribbon straps (behind the disc)
  const strap = (fromX, toX, color) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(fromX - r * 0.28, cy - r * 2.15);
    ctx.lineTo(fromX + r * 0.28, cy - r * 2.15);
    ctx.lineTo(toX + r * 0.3, cy - r * 0.55);
    ctx.lineTo(toX - r * 0.3, cy - r * 0.55);
    ctx.closePath();
    ctx.fill();
  };
  ctx.save();
  strap(cx - r * 0.62, cx + r * 0.12, "#2f5a45");
  strap(cx + r * 0.62, cx - r * 0.12, "#3c6f55");
  ctx.fillStyle = POSTER.green;
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.66, cy - r * 2.15);
  ctx.lineTo(cx - r * 0.54, cy - r * 2.15);
  ctx.lineTo(cx + r * 0.2, cy - r * 0.6);
  ctx.lineTo(cx + r * 0.08, cy - r * 0.6);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // Glow + soft shadow
  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, .35)";
  ctx.shadowBlur = 30;
  ctx.shadowOffsetY = 12;
  const outer = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  outer.addColorStop(0, metal.stops[0]);
  outer.addColorStop(0.45, metal.stops[1]);
  outer.addColorStop(1, metal.stops[2]);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = outer;
  ctx.fill();
  ctx.restore();
  // Inner face, slightly reversed so the rim reads as raised
  const inner = ctx.createLinearGradient(cx + r, cy - r, cx - r, cy + r);
  inner.addColorStop(0, metal.stops[0]);
  inner.addColorStop(0.5, metal.stops[1]);
  inner.addColorStop(1, metal.stops[2]);
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  ctx.fillStyle = inner;
  ctx.fill();
  // Engraved ring of dots (like a ball's holes) around the face
  ctx.fillStyle = "rgba(255, 255, 255, .45)";
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9, r * 0.025, 0, Math.PI * 2);
    ctx.fill();
  }
  // Shine
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
  ctx.clip();
  ctx.fillStyle = "rgba(255, 255, 255, .22)";
  ctx.beginPath();
  ctx.ellipse(cx - r * 0.25, cy - r * 0.45, r * 0.75, r * 0.32, -0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  // Number
  ctx.save();
  ctx.font = posterFont(Math.round(r * 1.05), 800);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "rgba(255, 255, 255, .55)";
  ctx.fillText(String(place + 1), cx + 2, cy + r * 0.06 + 3);
  ctx.fillStyle = metal.ink;
  ctx.fillText(String(place + 1), cx, cy + r * 0.06);
  ctx.restore();
}

// A stat tile: big value, small label. `highlight` draws it in the medal's colour.
function drawStatTile(ctx, x, y, w, h, value, label, highlight) {
  roundRect(ctx, x, y, w, h, 18, highlight ? "rgba(255, 255, 255, .1)" : "rgba(255, 255, 255, .05)", highlight || "rgba(255, 255, 255, .14)");
  drawFittedLine(ctx, value, x + w / 2, y + h * 0.56, { size: 50, minSize: 28, weight: 800, color: highlight || "#fff", align: "center", max: w - 20 });
  drawText(ctx, label, x + w / 2, y + h - 22, { size: 15, weight: 700, color: "#9fb0a6", align: "center", spacing: 2 });
}

// The player's name, left-aligned: one line if it fits, otherwise two (never starting with "&").
// Returns the extra height used by a second line.
function drawNameBlock(ctx, name, x, y, max) {
  const fits = (text, size) => {
    ctx.font = posterFont(size, 800);
    return ctx.measureText(text).width <= max;
  };
  for (let size = 96; size >= 60; size -= 2) {
    if (fits(name, size)) {
      drawText(ctx, name, x, y, { size, weight: 800, color: "#fff" });
      return 0;
    }
  }
  const words = name.split(/\s+/);
  if (words.length > 1) {
    let best = null;
    for (let i = 1; i < words.length; i += 1) {
      if (words[i] === "&") continue;
      const lines = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      ctx.font = posterFont(64, 800);
      const widest = Math.max(...lines.map((line) => ctx.measureText(line).width));
      if (!best || widest < best.widest) best = { lines, widest };
    }
    let size = 64;
    while (size > 40 && !best.lines.every((line) => fits(line, size))) size -= 2;
    drawText(ctx, best.lines[0], x, y - size * 0.95, { size, weight: 800, color: "#fff", max });
    drawText(ctx, best.lines[1], x, y + size * 0.15, { size, weight: 800, color: "#fff", max });
    return Math.round(size * 0.15);
  }
  drawText(ctx, name, x, y, { size: 60, weight: 800, color: "#fff", max });
  return 0;
}

function percentText(row) {
  if (!row.games) return "0%";
  const value = (row.wins / row.games) * 100;
  return `${Number.isInteger(value) ? value : value.toFixed(1)}%`;
}

function paintSpotlight(ctx, data, place) {
  const width = 1200;
  const height = 800;
  if (!ctx) return height;
  const row = data.podium[place];
  const metal = METALS[place];

  // Background: deep court green with a glow in the medal's colour behind the medal
  const bg = ctx.createLinearGradient(0, 0, width, height);
  bg.addColorStop(0, "#13221c");
  bg.addColorStop(1, "#1f3b2f");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);
  drawCourtLines(ctx, 70, 150, width - 140, 520, POSTER.green, 0.07);
  const glow = ctx.createRadialGradient(300, 440, 20, 300, 440, 420);
  glow.addColorStop(0, `rgba(${metal.glow}, .42)`);
  glow.addColorStop(1, `rgba(${metal.glow}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  // Giant outlined place number in the background
  ctx.save();
  ctx.font = posterFont(560, 800);
  ctx.textAlign = "right";
  ctx.lineWidth = 3;
  ctx.strokeStyle = `rgba(${metal.glow}, .16)`;
  ctx.strokeText(String(place + 1), width - 40, 760);
  ctx.restore();

  // Top bar: logo + club name (left), date pill (right)
  let clubX = 60;
  if (data.logo) {
    drawLogo(ctx, data.logo, 92, 74, 32);
    clubX = 140;
  }
  drawFittedLine(ctx, data.clubName.toUpperCase(), clubX, 83, { size: 22, minSize: 14, weight: 800, color: POSTER.green, spacing: 4, max: 620 });
  if (data.spotDate) {
    ctx.font = posterFont(19, 600);
    const pillW = ctx.measureText(data.spotDate).width + 40;
    roundRect(ctx, width - 60 - pillW, 52, pillW, 42, 21, "rgba(255, 255, 255, .07)", "rgba(255, 255, 255, .18)");
    drawText(ctx, data.spotDate, width - 60 - pillW / 2, 79, { size: 19, weight: 600, color: "#dfe7e2", align: "center" });
  }

  // Medal with sparkles
  drawMetalMedal(ctx, 300, 450, 150, place);
  [[118, 300, 16], [470, 290, 12], [495, 575, 18], [130, 610, 10], [440, 670, 8]].forEach(([x, y, s]) => drawSparkle(ctx, x, y, s, metal.accent));
  // Label under the medal
  ctx.font = posterFont(20, 800);
  roundRect(ctx, 300 - 70, 636, 140, 40, 20, metal.accent);
  drawText(ctx, metal.name, 300, 663, { size: 20, weight: 800, color: metal.ink, align: "center", spacing: 4 });

  // Right column: title, name, event, stats, rank
  const x = 580;
  const max = width - 60 - x;
  drawText(ctx, `${metal.name} MEDALIST`, x, 250, { size: 26, weight: 800, color: metal.accent, spacing: 6 });
  if (row) {
    const extra = drawNameBlock(ctx, row.name, x - 4, 352, max);
    drawText(ctx, data.spotEvent, x, 404 + extra, { size: 24, weight: 500, color: "#b9c7bf", max });
    const tileY = 446 + extra;
    const gap = 14;
    const tileW = (max - gap * 3) / 4;
    drawStatTile(ctx, x, tileY, tileW, 128, String(row.wins), row.wins === 1 ? "WIN" : "WINS");
    drawStatTile(ctx, x + (tileW + gap), tileY, tileW, 128, String(row.losses), row.losses === 1 ? "LOSS" : "LOSSES");
    drawStatTile(ctx, x + (tileW + gap) * 2, tileY, tileW, 128, percentText(row), "WIN RATE", metal.accent);
    drawStatTile(ctx, x + (tileW + gap) * 3, tileY, tileW, 128, String(row.games), row.games === 1 ? "GAME" : "GAMES");
    const word = `${data.entryWord}${data.rows.length === 1 ? "" : "s"}`;
    drawText(ctx, `Ranked #${place + 1} of ${data.rows.length} ${word}  ·  ${data.gameCount} ${data.gameCount === 1 ? "game" : "games"} played`,
      x, tileY + 182, { size: 21, weight: 600, color: "#9fb0a6", max });
  }

  // Footer: medal-coloured bar and the OdyZPickle mark
  ctx.fillStyle = metal.accent;
  ctx.fillRect(0, height - 8, width, 8);
  drawText(ctx, "Made with", width - 154, height - 34, { size: 14, weight: 500, color: "#8fa196", align: "right" });
  let wx = width - 148;
  [["Ody", "#dfe7e2"], ["Z", "#a99bff"], ["Pickle", "#dfe7e2"]].forEach(([part, color]) => {
    drawText(ctx, part, wx, height - 33, { size: 17, weight: 800, color });
    ctx.font = posterFont(17, 800);
    wx += ctx.measureText(part).width;
  });
  return height;
}
const POSTER_KINDS = {
  // Landscape 1200 × 630, saved at 2× (2400 × 1260) so it stays sharp on social media.
  top3: { paint: paintTopThree, width: 1200, scale: 2, suffix: "top-3", label: "Top 3 poster" },
  full: { paint: paintPoster, width: POSTER.width, scale: 1, suffix: "results", label: "Results poster" },
  // One medalist each, 1200 × 800 saved at 2×.
  gold: { paint: (ctx, data) => paintSpotlight(ctx, data, 0), width: 1200, scale: 2, suffix: "gold", label: "Gold medalist poster", place: 0 },
  silver: { paint: (ctx, data) => paintSpotlight(ctx, data, 1), width: 1200, scale: 2, suffix: "silver", label: "Silver medalist poster", place: 1 },
  bronze: { paint: (ctx, data) => paintSpotlight(ctx, data, 2), width: 1200, scale: 2, suffix: "bronze", label: "Bronze medalist poster", place: 2 }
};
let posterState = { key: null, kind: "top3" };

function renderPoster(block, kind, logo = null) {
  const data = block.type === "tournament" ? tournamentPosterData(block, logo) : posterData(block, logo);
  const { paint, width, scale } = POSTER_KINDS[kind];
  const height = Math.ceil(paint(null, data));
  const canvas = document.createElement("canvas");
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  ctx.scale(scale, scale);
  ctx.fillStyle = POSTER.paper;
  ctx.fillRect(0, 0, width, height);
  paint(ctx, data);
  return { canvas, data };
}

function posterFileName(data, kind) {
  const slug = (text) => text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const event = data.fileName === "winners" ? "" : `-${slug(data.fileName)}`; // tournaments add their name
  return `${slug(data.clubName) || "club"}${event}-${POSTER_KINDS[kind].suffix}${data.date ? `-${data.date}` : ""}.png`;
}

const POSTER_NOTES = {
  top3: "Gold, Silver and Bronze, with their records.",
  full: "Gold, Silver, Bronze, the full standings and every game.",
  gold: "The Gold medalist: record, games played and win rate.",
  silver: "The Silver medalist: record, games played and win rate.",
  bronze: "The Bronze medalist: record, games played and win rate."
};

// Draws the chosen poster (Top 3, full results, or one medalist) for an open play or tournament.
async function showPoster(key, kind) {
  const block = posterBlocks.get(key);
  if (!block) return;
  // Medalist posters only for medals someone actually won.
  const podium = (block.type === "tournament" ? tournamentPosterData(block, null) : posterData(block, null)).podium;
  const hasPlace = (name) => POSTER_KINDS[name].place === undefined || Boolean(podium[POSTER_KINDS[name].place]);
  if (!hasPlace(kind)) kind = "top3";
  posterState = { key, kind };
  posterEls.kinds.forEach((button) => {
    const active = button.dataset.posterKind === kind;
    button.hidden = !hasPlace(button.dataset.posterKind);
    button.classList.toggle("selected", active);
    button.setAttribute("aria-pressed", String(active));
  });
  const logo = await loadClubLogo();
  if (posterState.key !== key || posterState.kind !== kind) return; // switched again meanwhile
  let { canvas, data } = renderPoster(block, kind, logo);
  const toBlob = (target) => new Promise((resolve) => target.toBlob(resolve, "image/png"));
  let blob;
  try {
    blob = await toBlob(canvas);
  } catch (error) {
    // The logo blocked saving (no CORS permission): draw the poster again without it.
    console.warn("Poster saved without the club logo:", error);
    ({ canvas, data } = renderPoster(block, kind, null));
    blob = await toBlob(canvas);
  }
  if (!blob || posterState.key !== key || posterState.kind !== kind) return; // switched again meanwhile
  if (posterEls.image.src) URL.revokeObjectURL(posterEls.image.src);
  posterFile = { blob, name: posterFileName(data, kind) };
  posterEls.image.src = URL.createObjectURL(blob);
  posterEls.image.alt = `${POSTER_KINDS[kind].label}: ${data.podium.map((row, index) => (row ? `${POSTER.medals[index].label.toLowerCase()} ${row.name}` : "")).filter(Boolean).join(", ")}`;
  posterEls.eyebrow.textContent = block.type === "tournament" ? "TOURNAMENT" : "OPEN PLAY";
  posterEls.note.textContent = POSTER_NOTES[kind];
  const file = new File([blob], posterFile.name, { type: "image/png" });
  posterEls.share.hidden = !(navigator.canShare && navigator.canShare({ files: [file] }));
  if (!posterEls.dialog.open) posterEls.dialog.showModal();
}

posterEls.kinds.forEach((button) => {
  button.addEventListener("click", () => {
    if (posterState.key) showPoster(posterState.key, button.dataset.posterKind);
  });
});
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-poster]");
  if (button) showPoster(button.dataset.poster, posterState.kind);
});

posterEls.close.addEventListener("click", () => posterEls.dialog.close());

posterEls.download.addEventListener("click", () => {
  if (!posterFile) return;
  const link = document.createElement("a");
  link.href = posterEls.image.src;
  link.download = posterFile.name;
  document.body.append(link);
  link.click();
  link.remove();
});

posterEls.share.addEventListener("click", async () => {
  if (!posterFile) return;
  const file = new File([posterFile.blob], posterFile.name, { type: "image/png" });
  try {
    await navigator.share({ files: [file], title: "Open Play Winners" });
  } catch (error) {
    if (error.name !== "AbortError") console.error("Share failed:", error);
  }
});
