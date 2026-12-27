// Tournaments: one category per tournament (singles, doubles or mixed), played as a knockout
// bracket or a round robin, ending with a champion. Saved with the rest of the club's board
// (state.tournaments), so it syncs and logs like open play. Loaded after app.js and uses its helpers.

const TOURNAMENT_CATEGORIES = {
  "singles-women": { label: "Women’s Singles", slots: ["Player"] },
  "singles-men": { label: "Men’s Singles", slots: ["Player"] },
  "doubles-men": { label: "Men’s Doubles", slots: ["Player 1", "Player 2"] },
  "doubles-women": { label: "Women’s Doubles", slots: ["Player 1", "Player 2"] },
  "doubles-mixed": { label: "Mixed Doubles", slots: ["Man", "Woman"] }
};
const TOURNAMENT_FORMATS = { knockout: "Knockout", roundrobin: "Round robin" };

const tournamentEls = {
  tabs: document.querySelector("#tournament-tabs"),
  newButton: document.querySelector("#tournament-new"),
  newBlock: document.querySelector("#tournament-new-block"),
  empty: document.querySelector("#tournament-empty"),
  detail: document.querySelector("#tournament-detail"),
  dialog: document.querySelector("#tournament-dialog"),
  form: document.querySelector("#tournament-form"),
  categoryButtons: document.querySelectorAll("[data-category]"),
  formatButtons: document.querySelectorAll("[data-tournament-format]"),
  name: document.querySelector("#tournament-name"),
  date: document.querySelector("#tournament-date"),
  courtCount: document.querySelector("#tournament-courts"),
  courtSteps: document.querySelectorAll("[data-tcourt-step]"),
  courtNames: document.querySelector("#tournament-court-names"),
  advance: document.querySelector("#tournament-advance"),
  advanceField: document.querySelector("#tournament-advance-field"),
  advanceHint: document.querySelector("#tournament-advance-hint"),
  advanceSteps: document.querySelectorAll("[data-advance-dialog-step]"),
  venue: document.querySelector("#tournament-venue"),
  feedback: document.querySelector("#tournament-feedback"),
  playerOptions: document.querySelector("#tournament-player-options"),
  chooseCard: document.querySelector("#choose-tournament"),
  history: document.querySelector("#tournament-history"),
  historyCount: document.querySelector("#tournament-history-count"),
  historyStatus: document.querySelector("#tournament-history-status"),
  historyList: document.querySelector("#tournament-history-list"),
  running: document.querySelector("#running-tournament"),
  runningTitle: document.querySelector("#running-tournament-title"),
  runningDetail: document.querySelector("#running-tournament-detail"),
  runningContinue: document.querySelector("#running-tournament-continue"),
  runningFinish: document.querySelector("#running-tournament-finish"),
  runningDelete: document.querySelector("#running-tournament-delete"),
  pickerHint: document.querySelector("#tournament-hint")
};

let selectedTournamentId = null;
// format here is the form's choice: "knockout", "pools" (round robin per court) or "roundrobin" (everyone).
const tournamentSetup = { category: "singles-men", format: "pools" };
// One message at a time under the part of the page it's about: { where, text, error }.
let tournamentMessage = null;
// The tournament whose courts are being edited (the editor shows under its header).
let editingCourtsId = null;

Object.assign(LOG_ICONS, {
  tournament_created: "🏆",
  tournament_started: "🏆",
  tournament_result: "✓",
  tournament_undo: "↺",
  tournament_reset: "↺",
  tournament_deleted: "×",
  tournament_entry_added: "＋",
  tournament_entry_removed: "−",
  tournament_court: "▭",
  tournament_finished: "🏆"
});

// The tournament log, read back from the club's cloud log (club_events) for the selected tournament.
let tournamentLog = { id: null, rows: [], status: "idle" };

// ---------------------------------------------------------------- data

function tournamentList() {
  if (!Array.isArray(state.tournaments)) state.tournaments = [];
  return state.tournaments;
}

function findTournament(id) {
  return tournamentList().find((item) => item.id === id) || null;
}

function categoryOf(tournament) {
  return TOURNAMENT_CATEGORIES[tournament.category] || TOURNAMENT_CATEGORIES["singles-men"];
}

function isDoublesCategory(tournament) {
  return categoryOf(tournament).slots.length === 2;
}

function entryNoun(tournament, count) {
  const word = isDoublesCategory(tournament) ? "team" : "player";
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function entryById(tournament, id) {
  return tournament.entries.find((entry) => entry.id === id) || null;
}

function entryName(tournament, id) {
  const entry = entryById(tournament, id);
  return entry ? entry.players.map((player) => player.name).join(" & ") : "";
}

function seedOf(tournament, id) {
  const index = (tournament.seeds || []).indexOf(id);
  return index >= 0 ? index + 1 : null;
}

function newTournamentMatch(round, index, a, b) {
  return { id: makeId(), round, index, a, b, winner: null, scoreA: null, scoreB: null, bye: false };
}

function winnerId(match) {
  return match.winner === "A" ? match.a : match.winner === "B" ? match.b : null;
}

function loserId(match) {
  return match.winner === "A" ? match.b : match.winner === "B" ? match.a : null;
}

// Bracket slots so the top seeds meet as late as possible: 8 → 1 v 8, 4 v 5, 2 v 7, 3 v 6.
function bracketPositions(size) {
  let order = [1, 2];
  while (order.length < size) {
    const sum = order.length * 2 + 1;
    order = order.flatMap((seed) => [seed, sum - seed]);
  }
  return order;
}

// The bracket games: every game in a knockout; in a round robin with pools, the playoff
// between the pool winners (games marked phase "playoff").
function isBracketMatch(tournament, match) {
  return tournament.format === "knockout" || match.phase === "playoff";
}

function bracketOf(tournament) {
  return tournament.matches.filter((match) => isBracketMatch(tournament, match));
}

// Round-robin games (all of them, or one pool's).
function poolGames(tournament, poolIndex = null) {
  return tournament.matches.filter((match) => match.phase !== "playoff"
    && (poolIndex === null || match.pool === poolIndex));
}

function hasPools(tournament) {
  return Array.isArray(tournament.pools) && tournament.pools.length > 1;
}

function formatLabel(tournament) {
  const perCourt = tournament.format === "roundrobin"
    && (tournament.status === "setup" ? tournament.grouping !== "all" : hasPools(tournament));
  return perCourt ? "Round robin per court" : TOURNAMENT_FORMATS[tournament.format];
}

// How many pools a round robin splits into: one per court, at least 2 teams each.
function poolCount(tournament, entryCount = tournament.entries.length) {
  if (tournament.format !== "roundrobin" || tournament.grouping === "all") return 1;
  return Math.max(1, Math.min(courtsOf(tournament).length, Math.floor(entryCount / 2)));
}

function knockoutRounds(tournament) {
  return bracketOf(tournament).reduce((most, match) => Math.max(most, match.round), 0);
}

function knockoutRoundName(round, totalRounds) {
  const fromEnd = totalRounds - round;
  if (fromEnd === 0) return "Final";
  if (fromEnd === 1) return "Semifinals";
  if (fromEnd === 2) return "Quarterfinals";
  return `Round of ${2 ** (fromEnd + 1)}`;
}

// Knockout: bracket size is the next power of two; top seeds get the byes and move straight on.
function buildKnockout(order) {
  const size = 2 ** Math.ceil(Math.log2(order.length));
  const totalRounds = Math.log2(size);
  const positions = bracketPositions(size);
  const matches = [];
  for (let index = 0; index < size / 2; index += 1) {
    const a = order[positions[index * 2] - 1];
    const b = order[positions[index * 2 + 1] - 1];
    matches.push(newTournamentMatch(1, index, a ? a.id : null, b ? b.id : null));
  }
  for (let round = 2; round <= totalRounds; round += 1) {
    for (let index = 0; index < size / 2 ** round; index += 1) matches.push(newTournamentMatch(round, index, null, null));
  }
  return matches;
}

// Round robin (circle method): everyone plays everyone once, one game each per round.
// With an odd number of entries, one sits out each round.
function buildRoundRobin(order) {
  const ids = order.map((entry) => entry.id);
  if (ids.length % 2) ids.push(null);
  const count = ids.length;
  const matches = [];
  let ring = [...ids];
  for (let round = 1; round < count; round += 1) {
    let index = 0;
    for (let slot = 0; slot < count / 2; slot += 1) {
      const a = ring[slot];
      const b = ring[count - 1 - slot];
      if (a && b) matches.push(newTournamentMatch(round, index++, a, b));
    }
    ring = [ring[0], ring[count - 1], ...ring.slice(1, count - 1)];
  }
  return matches;
}

function nextKnockoutMatch(tournament, match) {
  if (match.bronze) return null;
  return bracketOf(tournament).find((item) => !item.bronze
    && item.round === match.round + 1 && item.index === Math.floor(match.index / 2)) || null;
}

// The gold-medal game (the final) and the bronze-medal game (the semifinal losers).
function finalOf(tournament) {
  const rounds = knockoutRounds(tournament);
  return bracketOf(tournament).find((match) => match.round === rounds && !match.bronze) || null;
}

function bronzeOf(tournament) {
  return bracketOf(tournament).find((match) => match.bronze) || null;
}

function isSemifinal(tournament, match) {
  return !match.bronze && isBracketMatch(tournament, match) && match.round === knockoutRounds(tournament) - 1;
}

// Adds the bronze match once a bracket has two real semifinals (a semifinal that's a bye leaves
// only one semifinal loser, who takes bronze without a game).
function addBronzeMatch(tournament) {
  const rounds = knockoutRounds(tournament);
  if (rounds < 2 || bronzeOf(tournament)) return null;
  const semis = bracketOf(tournament).filter((match) => match.round === rounds - 1);
  if (semis.length !== 2 || semis.some((match) => match.bye)) return null;
  const bronze = { ...newTournamentMatch(rounds, 1, null, null), bronze: true };
  if (tournament.format !== "knockout") bronze.phase = "playoff";
  // Semifinals already played (older tournaments): their losers go straight in.
  semis.forEach((semi) => { if (semi.winner) bronze[semi.index % 2 === 0 ? "a" : "b"] = loserId(semi); });
  tournament.matches.push(bronze);
  return bronze;
}

// Puts a decided knockout match's winner (or nobody, after an undo) into the next round's slot,
// and a semifinal's loser into the bronze match.
function feedNextRound(tournament, match) {
  const next = nextKnockoutMatch(tournament, match);
  if (next) {
    if (match.index % 2 === 0) next.a = winnerId(match);
    else next.b = winnerId(match);
  }
  const bronze = isSemifinal(tournament, match) ? bronzeOf(tournament) : null;
  if (bronze) bronze[match.index % 2 === 0 ? "a" : "b"] = match.winner ? loserId(match) : null;
}

// Gold, silver, bronze (entry ids) once the medal games are all played.
function tournamentMedals(tournament) {
  if (!tournament.championId) return null;
  const final = finalOf(tournament);
  if (!final) {
    const table = roundRobinStandings(tournament);
    return { gold: tournament.championId, silver: table[1] ? table[1].id : null, bronze: table[2] ? table[2].id : null };
  }
  const bronzeGame = bronzeOf(tournament);
  let bronze = bronzeGame ? winnerId(bronzeGame) : null;
  if (!bronzeGame) {
    const semis = bracketOf(tournament).filter((match) => isSemifinal(tournament, match) && match.winner && !match.bye);
    if (semis.length === 1) bronze = loserId(semis[0]);
  }
  return { gold: winnerId(final), silver: loserId(final), bronze };
}

// Byes in round 1 win automatically.
function settleByes(tournament) {
  for (const match of bracketOf(tournament)) {
    if (match.round !== 1 || match.winner || (match.a && match.b)) continue;
    if (!match.a && !match.b) continue;
    match.winner = match.a ? "A" : "B";
    match.bye = true;
    feedNextRound(tournament, match);
  }
}

// Wins, then head-to-head (two-way ties), then point difference, then points scored.
// With pools, pass the pool's index to rank just that pool. Playoff games never count here.
function roundRobinStandings(tournament, poolIndex = null) {
  const members = poolIndex === null ? tournament.entries.map((entry) => entry.id)
    : (tournament.pools[poolIndex] || { entryIds: [] }).entryIds;
  const rows = new Map(members.map((id) => [id, {
    id, played: 0, wins: 0, losses: 0, pointsFor: 0, pointsAgainst: 0
  }]));
  const games = poolGames(tournament, poolIndex);
  for (const match of games) {
    if (!match.winner) continue;
    const a = rows.get(match.a);
    const b = rows.get(match.b);
    if (!a || !b) continue;
    a.played += 1;
    b.played += 1;
    (match.winner === "A" ? a : b).wins += 1;
    (match.winner === "A" ? b : a).losses += 1;
    if (Number.isFinite(match.scoreA) && Number.isFinite(match.scoreB)) {
      a.pointsFor += match.scoreA;
      a.pointsAgainst += match.scoreB;
      b.pointsFor += match.scoreB;
      b.pointsAgainst += match.scoreA;
    }
  }
  const table = [...rows.values()].sort((x, y) => y.wins - x.wins
    || (y.pointsFor - y.pointsAgainst) - (x.pointsFor - x.pointsAgainst)
    || y.pointsFor - x.pointsFor
    || entryName(tournament, x.id).localeCompare(entryName(tournament, y.id)));
  // Two entries level on wins: whoever won their game goes higher.
  for (let index = 0; index < table.length - 1; index += 1) {
    const [x, y] = [table[index], table[index + 1]];
    const level = (row) => table.filter((other) => other.wins === row.wins).length;
    if (x.wins !== y.wins || level(x) !== 2) continue;
    const game = games.find((match) => match.winner
      && ((match.a === x.id && match.b === y.id) || (match.a === y.id && match.b === x.id)));
    if (game && winnerId(game) === y.id) [table[index], table[index + 1]] = [y, x];
  }
  return table;
}

function poolName(index) {
  return `Pool ${String.fromCharCode(65 + index)}`;
}

// How many from each pool go to the playoff (older tournaments: just the winner).
function advanceCount(tournament) {
  const value = Number(tournament.advance);
  return Number.isInteger(value) && value >= 1 ? Math.min(value, 4) : 1;
}

// How many reach the playoff, given pool sizes (a pool can't send more than it has).
function playoffSize(sizes, advance) {
  return sizes.reduce((sum, size) => sum + Math.min(size, advance), 0);
}

// "4 → semifinals, then the final"
function playoffShape(count) {
  if (count < 2) return "";
  if (count === 2) return "the gold final";
  const size = 2 ** Math.ceil(Math.log2(count));
  const first = knockoutRoundName(1, Math.log2(size)).toLowerCase();
  const byes = size - count;
  // With 3, one semifinal is a bye: its loser-less side means bronze goes to the other semifinal's loser.
  const medals = count === 3 ? "then the gold final (the semifinal loser takes bronze)" : "then the gold final and the bronze match";
  return `${first}${byes ? ` (top ${byes === 1 ? "seed gets a bye" : `${byes} seeds get byes`})` : ""}, ${medals}`;
}

// Once every pool game is played, the top teams of each pool play off. Seeds: all pool winners
// first (best record first), then all runners-up in the same pool order, and so on — so 2 pools,
// top 2 → A1 vs B2 and B1 vs A2. Teams from the same pool are kept apart in the first round.
// Returns the new playoff games.
// How many play the medal games after a round robin: the top N of each pool, or with one table
// the top 4 (fewer when there are only 3). Two entries need no playoff.
function playoffEntrants(tournament) {
  if (hasPools(tournament)) return playoffSize(tournament.pools.map((pool) => pool.entryIds.length), advanceCount(tournament));
  const count = tournament.entries.length;
  return count >= 3 ? Math.min(4, count) : 0;
}

function createPlayoff(tournament) {
  if (!hasPools(tournament)) {
    // One table: 1 v 4 and 2 v 3 in the semifinals (with 3, the top seed goes straight to the final).
    const seeds = roundRobinStandings(tournament).slice(0, playoffEntrants(tournament)).map((row) => ({ id: row.id }));
    const matches = buildKnockout(seeds).map((match) => ({ ...match, phase: "playoff" }));
    tournament.playoffSeeds = seeds.map((seed) => seed.id);
    tournament.matches.push(...matches);
    settleByes(tournament);
    const bronze = addBronzeMatch(tournament);
    planTournamentCourts(tournament);
    return bronze ? [...matches, bronze] : matches;
  }
  const advance = advanceCount(tournament);
  const tables = tournament.pools.map((pool, index) => roundRobinStandings(tournament, index));
  const rate = (row) => (row.played ? row.wins / row.played : 0);
  const poolOrder = tables.map((table, index) => index).filter((index) => tables[index][0])
    .sort((x, y) => {
      const [a, b] = [tables[x][0], tables[y][0]];
      return rate(b) - rate(a) || (b.pointsFor - b.pointsAgainst) - (a.pointsFor - a.pointsAgainst) || x - y;
    });
  const seeds = [];
  for (let place = 0; place < advance; place += 1) {
    poolOrder.forEach((pool) => { if (tables[pool][place]) seeds.push({ id: tables[pool][place].id, pool }); });
  }
  const matches = buildKnockout(seeds).map((match) => ({ ...match, phase: "playoff" }));
  // Same-pool pairs in the first round: swap opponents with another first-round game.
  const poolOf = new Map(seeds.map((seed) => [seed.id, seed.pool]));
  const opening = matches.filter((match) => match.round === 1 && match.a && match.b);
  for (const game of opening) {
    if (poolOf.get(game.a) !== poolOf.get(game.b)) continue;
    const other = opening.find((item) => item !== game
      && poolOf.get(item.b) !== poolOf.get(game.a) && poolOf.get(item.a) !== poolOf.get(game.b));
    if (other) [game.b, other.b] = [other.b, game.b];
  }
  tournament.playoffSeeds = seeds.map((seed) => seed.id);
  tournament.matches.push(...matches);
  settleByes(tournament);
  const bronze = addBronzeMatch(tournament);
  planTournamentCourts(tournament);
  return bronze ? [...matches, bronze] : matches;
}

// The medal games are done: the final has a result, and the bronze match too (if there is one).
function medalGamesDone(tournament) {
  const final = finalOf(tournament);
  const bronze = bronzeOf(tournament);
  return Boolean(final && final.winner && (!bronze || bronze.winner));
}

// Sets the champion (and Finished) once the medal games — the final (gold/silver) and the
// bronze match — are played. After a round robin, the last game draws the playoff (semifinals,
// final and bronze match) instead of naming a winner. Returns the playoff games drawn just now
// (if any), so the log can say who plays.
function updateTournamentResult(tournament) {
  let champion = null;
  let playoff = [];
  if (tournament.format === "knockout") {
    champion = medalGamesDone(tournament) ? winnerId(finalOf(tournament)) : null;
  } else {
    const games = poolGames(tournament);
    if (games.length && games.every((match) => match.winner)) {
      if (!bracketOf(tournament).length && playoffEntrants(tournament) >= 2) playoff = createPlayoff(tournament);
      if (bracketOf(tournament).length) champion = medalGamesDone(tournament) ? winnerId(finalOf(tournament)) : null;
      else champion = roundRobinStandings(tournament)[0].id; // just 2 entries: their game decides it
    }
  }
  tournament.championId = champion;
  // A played-out tournament stays live until someone presses Finish tournament.
  tournament.status = champion && tournament.status === "done" ? "done" : "live";
  if (tournament.status !== "done") tournament.finishedAt = null;
  const medals = tournamentMedals(tournament);
  tournament.medals = medals ? { ...medals } : null;
  return playoff;
}

// Older tournaments that finished without medal games: a round robin gets its playoff now;
// a knockout gets its bronze match. Returns a log line if anything was added.
function ensureMedalGames(tournament) {
  if (tournament.status === "setup") return "";
  if (tournament.format === "knockout") {
    const bronze = addBronzeMatch(tournament);
    if (!bronze) return "";
    planTournamentCourts(tournament);
    updateTournamentResult(tournament);
    return `${tournament.name}: bronze match added — ${entryName(tournament, bronze.a) || "TBD"} vs ${entryName(tournament, bronze.b) || "TBD"}`;
  }
  const games = poolGames(tournament);
  if (bracketOf(tournament).length || !games.length || !games.every((match) => match.winner)
    || playoffEntrants(tournament) < 2) return "";
  const playoff = updateTournamentResult(tournament);
  return playoff.length ? `${tournament.name}: round robin done — medal games drawn: ${playoffText(tournament, playoff)}` : "";
}

// "Semifinals · Game 1 (Court 1): Ana vs Bea, …" for the log.
function playoffText(tournament, games) {
  return games.filter((game) => game.a && game.b).map((game) =>
    `${matchLabel(tournament, game)}${game.court ? ` (${game.court})` : ""}: ${entryName(tournament, game.a)} vs ${entryName(tournament, game.b)}`).join(", ");
}

function canUndoMatch(tournament, match) {
  if (!match.winner || match.bye) return false;
  if (isBracketMatch(tournament, match)) {
    const next = nextKnockoutMatch(tournament, match);
    const bronze = isSemifinal(tournament, match) ? bronzeOf(tournament) : null;
    return (!next || !next.winner) && (!bronze || !bronze.winner);
  }
  // A pool game can be undone until the playoff has a result.
  return !bracketOf(tournament).some((game) => game.winner && !game.bye);
}

// ---------------------------------------------------------------- actions

function setTournamentMessage(where, text, error = false) {
  tournamentMessage = text ? { where, text, error } : null;
}

// Why a new tournament can't be made ("" when it can): one open play or tournament at a time.
function newTournamentBlock() {
  if (state.session) return "Finish the open play in progress before starting a tournament.";
  const current = activeTournament();
  return current ? `Finish or delete “${current.name}” before making a new tournament.` : "";
}

// Why a tournament still taking entries can't start its games (older data can hold several).
function startTournamentBlock(tournament) {
  if (state.session) return "Finish the open play in progress before starting this tournament.";
  const live = tournamentList().find((item) => item.id !== tournament.id && item.status === "live");
  return live ? `Finish or delete “${live.name}” before starting this one.` : "";
}

function createTournament() {
  const blocked = newTournamentBlock();
  if (blocked) return blocked;
  const category = tournamentSetup.category;
  // The form's "pools" choice is a round robin with one pool per court.
  const format = tournamentSetup.format === "knockout" ? "knockout" : "roundrobin";
  const grouping = tournamentSetup.format === "roundrobin" ? "all" : "courts";
  const date = tournamentEls.date.value;
  if (!TOURNAMENT_CATEGORIES[category]) return "Pick a category.";
  if (!isIsoDate(date)) return "Pick the tournament date.";
  const courtCount = Number(tournamentEls.courtCount.value);
  if (!Number.isInteger(courtCount) || courtCount < 1 || courtCount > 20) return "Courts must be a number from 1 to 20.";
  const courts = tournamentCourtNames(courtCount);
  const label = TOURNAMENT_CATEGORIES[category].label;
  const name = tournamentEls.name.value.trim() || `${label} · ${formatSessionDate(date)}`;
  const tournament = {
    id: makeId(),
    name,
    category,
    format,
    date,
    courts,
    grouping,
    advance: Math.min(4, Math.max(1, Number(tournamentEls.advance.value) || 1)),
    venue: tournamentEls.venue.value.trim(),
    status: "setup",
    seeding: "random",
    entries: [],
    seeds: [],
    matches: [],
    championId: null,
    createdAt: new Date().toISOString(),
    finishedAt: null
  };
  tournamentList().push(tournament);
  selectedTournamentId = tournament.id;
  saveState({
    kind: "tournament_created",
    summary: `Tournament created: ${name} · ${label} · ${formatLabel(tournament)} · ${courts.length} ${courts.length === 1 ? "court" : "courts"} (${courts.join(", ")})`,
    details: { tournamentId: tournament.id, tournament: name, category, format, grouping, date, courts }
  });
  return "";
}

// Court names for a tournament: the club's own courts first (Court 1, Center Court, …), then "Court N".
function tournamentCourtNames(count) {
  const names = clubCourts().map((court) => court.name).slice(0, count);
  const taken = new Set(names.map((name) => name.replace(/\s+/g, "").toLocaleLowerCase()));
  for (let number = 1; names.length < count; number += 1) {
    if (!taken.has(`court${number}`)) names.push(`Court ${number}`);
  }
  return names;
}

// The tournament's courts (older tournaments without any get Court 1 and Court 2).
function courtsOf(tournament) {
  if (!Array.isArray(tournament.courts) || !tournament.courts.length) tournament.courts = tournamentCourtNames(2);
  return tournament.courts;
}

// Games in playing order: pool games before the playoff, earlier rounds first, then pool, then game number.
function playOrder(x, y) {
  const stage = (match) => (match.phase === "playoff" ? 1 : 0);
  // The bronze match is played before the final.
  return stage(x) - stage(y) || x.round - y.round || Number(Boolean(y.bronze)) - Number(Boolean(x.bronze))
    || (x.pool || 0) - (y.pool || 0) || x.index - y.index;
}

// Gives every game (byes aside) a court up front, so each court has its own line of games:
// round 1 → Court 1, Court 2, Court 3; round 2 → Court 1, Court 2, Court 3; …
// Each game goes to the court with the fewest games so far. Courts already set are kept.
// Returns true if anything changed.
function planTournamentCourts(tournament) {
  const courts = courtsOf(tournament);
  // Finished games keep the court they were played on, even if that court was later removed.
  const games = tournament.matches.filter((match) => !match.bye && !match.winner).sort(playOrder);
  const load = new Map(courts.map((court) => [court, 0]));
  games.forEach((match) => { if (load.has(match.court)) load.set(match.court, load.get(match.court) + 1); });
  // The game being played on each court now. A game is only added to a court whose current game
  // comes before it, so it lines up behind that game instead of pushing it off the court.
  const heads = new Map(courts.map((court) => [court, courtQueue(tournament, court).now]));
  const fits = (court, match) => !heads.get(court) || playOrder(heads.get(court), match) < 0;
  let changed = false;
  for (const match of games) {
    if (load.has(match.court)) continue;
    const open = courts.filter((name) => fits(name, match));
    const choices = open.length ? open : courts;
    const court = choices.reduce((best, name) => (load.get(name) < load.get(best) ? name : best), choices[0]);
    match.court = court;
    load.set(court, load.get(court) + 1);
    changed = true;
  }
  return changed;
}

// One court's line of games: the game on court now, what's waiting, and what's finished.
// Each court plays its games strictly in order, so the game on court never changes under you:
// "now" is the court's first unplayed game, once both its sides are known.
function courtQueue(tournament, court) {
  const games = tournament.matches.filter((match) => !match.bye && match.court === court).sort(playOrder);
  const unplayed = games.filter((match) => !match.winner);
  const now = unplayed[0] && unplayed[0].a && unplayed[0].b ? unplayed[0] : null;
  return {
    now,
    next: unplayed.filter((match) => match !== now),
    done: games.filter((match) => match.winner).sort((x, y) => (y.playedAt || "").localeCompare(x.playedAt || ""))
  };
}

// "Court 1 next: Ana vs Bea" for the log, after a result frees a court.
function courtNextText(tournament, court) {
  const { now } = courtQueue(tournament, court);
  return now ? ` · ${court} next: ${entryName(tournament, now.a)} vs ${entryName(tournament, now.b)}` : "";
}

// Adds a player (singles) or team (doubles). Returns an error message, or "".
function addTournamentEntry(tournament, typedNames) {
  const names = typedNames.map((name) => name.trim().replace(/\s+/g, " "));
  const slots = categoryOf(tournament).slots;
  if (names.some((name) => !name)) return slots.length === 1 ? "Type the player’s name." : "Type both players’ names.";
  const key = (name) => name.toLocaleLowerCase();
  if (names.length === 2 && key(names[0]) === key(names[1])) return "A team needs two different players.";
  const taken = new Set(tournament.entries.flatMap((entry) => entry.players.map((player) => key(player.name))));
  const clash = names.find((name) => taken.has(key(name)));
  if (clash) return `${clash} is already in this tournament.`;
  // Link to the club's player when the name matches, so the name is spelled the same everywhere.
  const players = names.map((name) => {
    const known = state.players.find((player) => key(player.name) === key(name));
    return known ? { id: known.id, name: known.name } : { id: null, name };
  });
  tournament.entries.push({ id: makeId(), players });
  const label = players.map((player) => player.name).join(" & ");
  saveState({
    kind: "tournament_entry_added",
    summary: `${tournament.name}: ${label} entered`,
    details: { tournamentId: tournament.id, tournament: tournament.name, players: players.map((player) => player.name) }
  });
  return "";
}

function removeTournamentEntry(tournament, entryId) {
  const label = entryName(tournament, entryId);
  tournament.entries = tournament.entries.filter((entry) => entry.id !== entryId);
  saveState({
    kind: "tournament_entry_removed",
    summary: `${tournament.name}: ${label} removed`,
    details: { tournamentId: tournament.id, tournament: tournament.name, entry: label }
  });
}

function startTournament(tournament) {
  if (tournament.entries.length < 2) {
    setTournamentMessage("start", `Add at least 2 ${isDoublesCategory(tournament) ? "teams" : "players"} to start.`, true);
    return;
  }
  // Teams are shuffled as whole teams — partners always stay together. Round robin always
  // shuffles (everyone plays everyone, so only who meets first and on which court changes);
  // a knockout can keep the entry order as seeds.
  const seeded = tournament.format === "knockout" && tournament.seeding === "order";
  const order = seeded ? [...tournament.entries] : shuffled(tournament.entries);
  tournament.seeds = order.map((entry) => entry.id);
  const courts = courtsOf(tournament);
  const pools = poolCount(tournament);
  tournament.pools = null;
  if (tournament.format === "knockout") {
    tournament.matches = buildKnockout(order);
    settleByes(tournament);
    addBronzeMatch(tournament);
  } else if (pools > 1) {
    // One pool per court: the shuffled teams are dealt out in turn (6 + 5 for 11 teams on 2
    // courts), and each pool plays only its own teams, on its own court.
    tournament.pools = courts.slice(0, pools).map((court) => ({ court, entryIds: [] }));
    order.forEach((entry, index) => tournament.pools[index % pools].entryIds.push(entry.id));
    tournament.matches = tournament.pools.flatMap((pool, poolIndex) =>
      buildRoundRobin(pool.entryIds.map((id) => ({ id })))
        .map((match) => ({ ...match, phase: "pool", pool: poolIndex, court: pool.court })));
  } else {
    tournament.matches = buildRoundRobin(order);
  }
  updateTournamentResult(tournament);
  planTournamentCourts(tournament);
  const lineup = hasPools(tournament)
    ? tournament.pools.map((pool, index) => `${poolName(index)} (${pool.court}): ${pool.entryIds.map((id) => entryName(tournament, id)).join(", ")}`)
    : courts.map((court) => {
      const { now } = courtQueue(tournament, court);
      return now ? `${court}: ${entryName(tournament, now.a)} vs ${entryName(tournament, now.b)}` : "";
    }).filter(Boolean);
  saveState({
    kind: "tournament_started",
    summary: `${tournament.name} started · ${entryNoun(tournament, tournament.entries.length)} · ${formatLabel(tournament)}${lineup.length ? ` · ${lineup.join(" · ")}` : ""}`,
    details: {
      tournamentId: tournament.id, tournament: tournament.name, entries: tournament.entries.length, format: tournament.format,
      pools: hasPools(tournament) ? tournament.pools.map((pool, index) => ({ pool: poolName(index), court: pool.court, entries: pool.entryIds.map((id) => entryName(tournament, id)) })) : null,
      courts: tournament.matches.filter((match) => match.court).map((match) => ({ matchId: match.id, court: match.court }))
    }
  });
}

// Back to adding entries; only before any real game has a result.
function resetTournament(tournament) {
  if (tournament.matches.some((match) => match.winner && !match.bye)) return;
  tournament.status = "setup";
  tournament.matches = [];
  tournament.seeds = [];
  tournament.pools = null;
  tournament.championId = null;
  saveState({ kind: "tournament_reset", summary: `${tournament.name}: draw cleared, back to entries`, details: { tournamentId: tournament.id, tournament: tournament.name } });
}

function readScore(input) {
  if (!input || input.value.trim() === "") return null;
  const value = Number(input.value);
  return Number.isInteger(value) && value >= 0 && value <= 99 ? value : NaN;
}

function recordTournamentResult(tournament, match, side, card) {
  if (!match.a || !match.b || match.winner) return;
  const scoreA = readScore(card.querySelector("[data-score='A']"));
  const scoreB = readScore(card.querySelector("[data-score='B']"));
  if (Number.isNaN(scoreA) || Number.isNaN(scoreB)) {
    setTournamentMessage(match.id, "Scores must be whole numbers from 0 to 99.", true);
    return;
  }
  if ((scoreA === null) !== (scoreB === null)) {
    setTournamentMessage(match.id, "Enter both scores, or leave both empty.", true);
    return;
  }
  if (scoreA !== null && (side === "A" ? scoreA <= scoreB : scoreB <= scoreA)) {
    setTournamentMessage(match.id, "The winner’s score has to be higher.", true);
    return;
  }
  match.winner = side;
  match.scoreA = scoreA;
  match.scoreB = scoreB;
  match.playedAt = new Date().toISOString();
  if (isBracketMatch(tournament, match)) feedNextRound(tournament, match);
  const playoff = updateTournamentResult(tournament);
  const drawn = playoff.length
    ? ` · Round robin done — medal games: ${playoffText(tournament, playoff)}`
    : "";
  const score = scoreA !== null ? ` ${Math.max(scoreA, scoreB)}–${Math.min(scoreA, scoreB)}` : "";
  const court = match.court ? ` (${match.court})` : "";
  const medals = tournament.medals;
  const champion = medals
    ? ` · 🥇 ${entryName(tournament, medals.gold)}${medals.silver ? ` · 🥈 ${entryName(tournament, medals.silver)}` : ""}${medals.bronze ? ` · 🥉 ${entryName(tournament, medals.bronze)}` : ""}` : "";
  const next = !tournament.championId && !playoff.length && match.court ? courtNextText(tournament, match.court) : "";
  saveState({
    kind: "tournament_result",
    summary: `${tournament.name} · ${matchLabel(tournament, match)}${court}: ${entryName(tournament, winnerId(match))} beat ${entryName(tournament, loserId(match))}${score}${champion}${drawn}${next}`,
    details: {
      tournamentId: tournament.id, tournament: tournament.name, matchId: match.id, court: match.court || null,
      winner: entryName(tournament, winnerId(match)), loser: entryName(tournament, loserId(match)), scoreA, scoreB,
      champion: tournament.championId ? entryName(tournament, tournament.championId) : null,
      medals: medals ? {
        gold: entryName(tournament, medals.gold) || null,
        silver: entryName(tournament, medals.silver) || null,
        bronze: entryName(tournament, medals.bronze) || null
      } : null
    }
  });

}

function gamesLeft(tournament) {
  return tournament.matches.filter((match) => !match.bye && !match.winner).length;
}

// Finish tournament: asks first, then saves it to Tournament logs. Resolves true when finished.
async function finishTournament(tournament) {
  if (tournament.status !== "live" || !tournament.championId) return false;
  const medals = tournamentMedals(tournament) || {};
  const line = (icon, id) => (id ? `<li>${icon} ${escapeHtml(entryName(tournament, id))}</li>` : "");
  const ok = await confirmDialog({
    eyebrow: "FINISH TOURNAMENT",
    title: tournament.name,
    bodyHtml: `<ul class="confirm-points">${line("🥇", medals.gold)}${line("🥈", medals.silver)}${line("🥉", medals.bronze)}
      <li>This tournament is saved to Tournament logs. You can then start a new one.</li></ul>`,
    confirmLabel: "Finish and save"
  });
  // Check again: something may have changed while the question was open.
  if (!ok || !canEdit() || tournament.status !== "live" || !tournament.championId) return false;
  tournament.status = "done";
  tournament.finishedAt = new Date().toISOString();
  editingCourtsId = null;
  logTournamentFinished(tournament);
  return true;
}

// One log entry with the whole tournament in it: medals, everyone's totals and every game.
function logTournamentFinished(tournament) {
  const medals = tournamentMedals(tournament) || {};
  const medalText = [["🥇", medals.gold], ["🥈", medals.silver], ["🥉", medals.bronze]]
    .filter(([, id]) => id).map(([icon, id]) => `${icon} ${entryName(tournament, id)}`).join(" · ");
  const games = tournament.matches.filter((match) => match.winner && !match.bye).sort(playOrder);
  saveState({
    kind: "tournament_finished",
    summary: `${tournament.name} finished · ${categoryOf(tournament).label} · ${formatLabel(tournament)} · ${games.length} games · ${medalText}`,
    details: {
      tournamentId: tournament.id, tournament: tournament.name, category: tournament.category,
      format: formatLabel(tournament), date: tournament.date, venue: tournament.venue, courts: courtsOf(tournament),
      medals: {
        gold: entryName(tournament, medals.gold) || null,
        silver: entryName(tournament, medals.silver) || null,
        bronze: entryName(tournament, medals.bronze) || null
      },
      results: tournament.entries.map((entry) => ({ name: entryName(tournament, entry.id), ...tournamentTotals(tournament, entry.id) })),
      games: games.map((match) => ({
        game: matchLabel(tournament, match), court: match.court || null,
        winner: entryName(tournament, winnerId(match)), loser: entryName(tournament, loserId(match)),
        winnerScore: match.winner === "A" ? match.scoreA : match.scoreB,
        loserScore: match.winner === "A" ? match.scoreB : match.scoreA,
        playedAt: match.playedAt || null
      }))
    }
  });
}

// Saves an edited court list. rows: [{ from: old name or null for a new court, name }].
// Renames carry over to every game on that court. If courts were added or removed while the
// tournament is running, the waiting games are shared out again; the game on court now and
// finished games stay put. Returns an error message, or "".
function updateTournamentCourts(tournament, rows) {
  const names = rows.map((row) => row.name.trim().replace(/\s+/g, " "));
  if (!names.length) return "Keep at least one court.";
  if (names.length > 20) return "Up to 20 courts.";
  if (names.some((name) => !name)) return "Give every court a name.";
  if (names.some((name) => name.length > 20)) return "Court names can be up to 20 letters.";
  const key = (name) => name.replace(/\s+/g, "").toLocaleLowerCase();
  const dupe = names.find((name, index) => names.findIndex((other) => key(other) === key(name)) !== index);
  if (dupe) return `${dupe} is listed twice.`;

  const before = courtsOf(tournament);
  const renames = new Map(rows.flatMap((row, index) => (row.from ? [[row.from, names[index]]] : [])));
  const removed = before.filter((court) => !renames.has(court));
  const busy = removed.find((court) => courtQueue(tournament, court).now);
  if (tournament.status === "live" && busy) {
    return `A game is being played on ${busy}. Record its result first, then remove the court.`;
  }
  const added = rows.filter((row) => !row.from).length;
  const renamed = [...renames].filter(([from, to]) => from !== to);
  if (!removed.length && !added && !renamed.length && before.join("|") === names.join("|")) return "";

  // Which game is on each court right now (worked out before anything moves).
  const nowGames = new Set(before.map((court) => courtQueue(tournament, court).now).filter(Boolean));
  for (const match of tournament.matches) {
    if (!match.court) continue;
    if (renames.has(match.court)) match.court = renames.get(match.court);
    else if (!match.winner) match.court = null;
  }
  (tournament.pools || []).forEach((pool) => { if (renames.has(pool.court)) pool.court = renames.get(pool.court); });
  tournament.courts = names;
  if (tournament.status !== "setup" && (added || removed.length)) {
    for (const match of tournament.matches) {
      if (!match.winner && !match.bye && !nowGames.has(match)) match.court = null;
    }
  }
  if (tournament.status !== "setup") planTournamentCourts(tournament);

  const changes = [
    ...renamed.map(([from, to]) => `${from} renamed ${to}`),
    added ? `${added} added` : "",
    removed.length ? `${removed.join(", ")} removed` : ""
  ].filter(Boolean).join("; ");
  saveState({
    kind: "tournament_court",
    summary: `${tournament.name}: courts are now ${names.join(", ")}${changes ? ` (${changes})` : ""}`,
    details: { tournamentId: tournament.id, tournament: tournament.name, courts: names, before, removed, renamed }
  });
  return "";
}

// Moves a game to another of the tournament's courts (it joins that court's line in round order).
function setTournamentCourt(tournament, match, court) {
  if (!courtsOf(tournament).includes(court) || match.court === court || match.winner) return;
  const from = match.court;
  match.court = court;
  saveState({
    kind: "tournament_court",
    summary: `${tournament.name} · ${matchLabel(tournament, match)} moved ${from ? `from ${from} ` : ""}to ${court}: ${entryName(tournament, match.a) || "TBD"} vs ${entryName(tournament, match.b) || "TBD"}`,
    details: { tournamentId: tournament.id, tournament: tournament.name, matchId: match.id, court, from: from || null }
  });
}

function undoTournamentResult(tournament, match) {
  if (!canUndoMatch(tournament, match)) return;
  const summary = `${tournament.name} · ${matchLabel(tournament, match)}: result undone (${entryName(tournament, match.a)} vs ${entryName(tournament, match.b)})`;
  match.winner = null;
  match.scoreA = null;
  match.scoreB = null;
  match.playedAt = null;
  if (isBracketMatch(tournament, match)) {
    feedNextRound(tournament, match);
  } else if (bracketOf(tournament).length) {
    // A pool game reopened: the playoff (not started yet) is drawn again once the pools finish.
    tournament.matches = tournament.matches.filter((game) => !isBracketMatch(tournament, game));
  }
  updateTournamentResult(tournament);
  saveState({ kind: "tournament_undo", summary, details: { tournamentId: tournament.id, tournament: tournament.name, matchId: match.id } });
}

async function deleteTournament(tournament) {
  const played = tournament.matches.filter((match) => match.winner && !match.bye).length;
  const ok = await confirmDialog({
    eyebrow: "DELETE TOURNAMENT",
    title: tournament.name,
    bodyHtml: `<p>This removes the tournament, its ${escapeHtml(entryNoun(tournament, tournament.entries.length))}${played ? ` and ${played} recorded ${played === 1 ? "result" : "results"}` : ""}. It can’t be undone.</p>`,
    confirmLabel: "Delete tournament"
  });
  if (!ok || !canEdit()) return;
  state.tournaments = tournamentList().filter((item) => item.id !== tournament.id);
  if (selectedTournamentId === tournament.id) selectedTournamentId = null;
  saveState({ kind: "tournament_deleted", summary: `Tournament deleted: ${tournament.name}`, details: { tournamentId: tournament.id, tournament: tournament.name } });
  render();
}

// ---------------------------------------------------------------- rendering

function matchStage(tournament, match) {
  if (match.bronze) return "🥉 Bronze match";
  if (isBracketMatch(tournament, match)) {
    const name = knockoutRoundName(match.round, knockoutRounds(tournament));
    return name === "Final" ? "🥇 Gold final" : name;
  }
  return Number.isInteger(match.pool) && hasPools(tournament)
    ? `${poolName(match.pool)} · Round ${match.round}`
    : `Round ${match.round}`;
}

// "Semifinals · Game 2" (the final and bronze match are single games, so no number).
function matchLabel(tournament, match) {
  const stage = matchStage(tournament, match);
  return match.bronze || stage === "🥇 Gold final" ? stage : `${stage} · Game ${match.index + 1}`;
}

function statusLabel(tournament) {
  return tournament.status === "done" ? "Finished" : tournament.status !== "live" ? "Taking entries" : tournament.championId ? "Ready to finish" : "Live";
}

// Mode picker card: a one-line summary of the club's tournaments.
function tournamentPickerHint() {
  const list = tournamentList();
  const live = list.filter((item) => item.status !== "done").length;
  const done = list.length - live;
  tournamentEls.pickerHint.textContent = list.length
    ? [live ? `${live} in progress` : "", done ? `${done} finished` : ""].filter(Boolean).join(" · ")
    : "";
  // Same as open play: an unfinished tournament shows above the choices, ready to continue,
  // and the card is locked until it (or the running open play) is finished.
  const current = activeTournament();
  const locked = Boolean(state.session || current);
  tournamentEls.chooseCard.disabled = locked;
  tournamentEls.chooseCard.classList.toggle("is-locked", locked);
  if (locked) {
    tournamentEls.pickerHint.textContent = current
      ? "Finish the tournament in progress to start a new one." : newTournamentBlock();
  }
  tournamentEls.running.hidden = !current || readOnly;
  if (!current) return;
  const games = current.matches.filter((match) => !match.bye);
  const played = games.filter((match) => match.winner).length;
  tournamentEls.runningFinish.hidden = current.status !== "live" || !current.championId;
  tournamentEls.runningTitle.textContent = current.name;
  tournamentEls.runningDetail.textContent = [
    current.date ? formatSessionDate(current.date) : "",
    current.venue,
    categoryOf(current).label,
    formatLabel(current),
    entryNoun(current, current.entries.length),
    `${courtsOf(current).length} ${courtsOf(current).length === 1 ? "court" : "courts"}`,
    current.status === "setup" ? "taking entries" : current.championId ? "all games played, ready to finish" : `${played} of ${games.length} games played`,
    live > 1 ? `${live - 1} more in progress` : ""
  ].filter(Boolean).join(" · ");
}

function renderTournaments() {
  const list = [...tournamentList()].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
  if (!findTournament(selectedTournamentId)) {
    const pick = list.find((item) => item.status !== "done") || list[0];
    selectedTournamentId = pick ? pick.id : null;
  }
  const newBlocked = newTournamentBlock();
  tournamentEls.newButton.hidden = readOnly;
  tournamentEls.newButton.disabled = Boolean(newBlocked);
  tournamentEls.newBlock.hidden = readOnly || !newBlocked;
  tournamentEls.newBlock.textContent = newBlocked;
  // Tabs are for tournaments still going; finished ones are listed in Tournament logs below.
  tournamentEls.tabs.innerHTML = list.filter((item) => item.status !== "done").map((item) => {
    const selected = item.id === selectedTournamentId;
    return `<button class="filter-chip tournament-tab${selected ? " selected" : ""}" type="button" role="tab" aria-selected="${selected}"
      data-tournament-select="${escapeHtml(item.id)}">
      <span class="tournament-tab-dot status-${escapeHtml(item.status)}" aria-hidden="true"></span>${escapeHtml(item.name)}
    </button>`;
  }).join("");
  tournamentEls.empty.hidden = list.length > 0;
  const tournament = findTournament(selectedTournamentId);
  // Tournaments started before courts were planned up front: give their games courts now.
  if (tournament && tournament.status !== "setup" && planTournamentCourts(tournament) && !readOnly) saveState();
  // Tournaments that finished before there were medal games: add the semifinals / bronze match.
  if (tournament && !readOnly) {
    const added = ensureMedalGames(tournament);
    if (added) {
      saveState({ kind: "tournament_started", summary: added, details: { tournamentId: tournament.id, tournament: tournament.name, medalGames: true } });
      tournamentPickerHint();
    }
  }
  tournamentEls.detail.innerHTML = tournament ? renderTournamentDetail(tournament) : "";
  tournamentEls.playerOptions.innerHTML = [...state.players]
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((player) => `<option value="${escapeHtml(player.name)}"></option>`).join("");
  renderTournamentHistory();
  if (tournament && tournamentLog.id !== tournament.id) loadTournamentLog();
}

// ---------------------------------------------------------------- tournament logs (finished)

// Which finished tournaments Supabase's club_tournaments table already holds.
let tournamentSaves = { status: "idle", ids: new Set() };

async function loadTournamentSaves() {
  if (!db || !club) return;
  const { data, error } = await db.from("pickle_club_tournaments").select("tournament_id")
    .eq("club_id", club.id).eq("status", "done").is("removed_at", null);
  if (error) {
    const missing = error.code === "PGRST205" || error.code === "42P01";
    if (!missing) console.error("Tournament table check failed:", error);
    tournamentSaves = { status: missing ? "missing" : "error", ids: new Set() };
  } else {
    tournamentSaves = { status: "ready", ids: new Set(data.map((row) => row.tournament_id)) };
  }
  renderTournamentHistory();
}

function renderTournamentHistory() {
  const when = (item) => item.finishedAt || item.createdAt || "";
  const finished = tournamentList().filter((item) => item.status === "done").sort((a, b) => when(b).localeCompare(when(a)));
  tournamentEls.history.hidden = finished.length === 0;
  tournamentEls.historyCount.textContent = finished.length;
  tournamentEls.historyStatus.textContent = tournamentSaves.status === "missing"
    ? "The Supabase tournament tables aren’t set up yet — run supabase/12_tournaments.sql."
    : tournamentSaves.status === "error" ? "Couldn’t check Supabase just now." : "";
  tournamentEls.historyList.innerHTML = finished.map((item) => {
    const medals = tournamentMedals(item) || {};
    const games = item.matches.filter((match) => match.winner && !match.bye).length;
    const medal = (icon, label, id) => (id ? `<span title="${label}"><span aria-label="${label}">${icon}</span> ${escapeHtml(entryName(item, id))}</span>` : "");
    const meta = [
      item.date ? formatSessionDate(item.date) : "", item.venue, categoryOf(item).label, formatLabel(item),
      entryNoun(item, item.entries.length), `${games} ${games === 1 ? "game" : "games"}`
    ].filter(Boolean).map(escapeHtml).join(" · ");
    const saved = tournamentSaves.status !== "ready" ? ""
      : tournamentSaves.ids.has(item.id) ? `<span class="tournament-saved">✓ Saved</span>` : `<span class="tournament-unsaved">Not in Supabase yet</span>`;
    const open = item.id === selectedTournamentId;
    return `<li class="tournament-history-row${open ? " is-open" : ""}">
      <div class="tournament-history-copy">
        <strong>${escapeHtml(item.name)} ${saved}</strong>
        <small>${meta}</small>
        <span class="tournament-history-medals">${medal("🥇", "Gold", medals.gold)}${medal("🥈", "Silver", medals.silver)}${medal("🥉", "Bronze", medals.bronze)}</span>
      </div>
      <button class="link-button" type="button" data-history-open="${escapeHtml(item.id)}"${open ? ' aria-current="true"' : ""}>${open ? "Showing above" : "View →"}</button>
    </li>`;
  }).join("");
}

// ---------------------------------------------------------------- tournament log (from Supabase)

async function loadTournamentLog() {
  loadTournamentSaves();
  const id = selectedTournamentId;
  if (!id) return;
  if (tournamentLog.id !== id) tournamentLog = { id, rows: [], status: "loading" };
  if (!db || !club) {
    tournamentLog = { id, rows: [], status: "offline" };
    paintTournamentLog();
    return;
  }
  const { data, error } = await db
    .from("pickle_club_events")
    .select("id, created_at, actor_email, kind, summary")
    .eq("club_id", club.id)
    .like("kind", "tournament%")
    .eq("details->>tournamentId", id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(200);
  if (selectedTournamentId !== id) return;
  if (error) {
    const missing = error.code === "PGRST205" || error.code === "42P01";
    if (!missing) console.error("Tournament log load failed:", error);
    tournamentLog = { id, rows: [], status: missing ? "missing" : "error" };
  } else {
    tournamentLog = { id, rows: data, status: "ready" };
  }
  paintTournamentLog();
}

function tournamentLogHtml() {
  const { rows, status } = tournamentLog;
  if (status === "loading" || status === "idle") return `<p class="history-empty">Loading the log…</p>`;
  if (status === "offline") return `<p class="history-empty">The log is kept in the cloud. This device isn’t connected to it.</p>`;
  if (status === "missing") return `<p class="history-empty">The cloud log isn’t set up yet (run supabase/05_game_log.sql).</p>`;
  if (status === "error") return `<p class="history-empty">Couldn’t load the log. Check your connection and refresh.</p>`;
  if (!rows.length) return `<p class="history-empty">Nothing logged yet. Each change shows here once it’s saved to the cloud.</p>`;
  let lastDay = "";
  return `<ul class="log-list">${rows.map((event) => {
    const day = formatLogDay(event.created_at);
    const heading = day !== lastDay ? `<li class="log-day">${escapeHtml(day)}</li>` : "";
    lastDay = day;
    return `${heading}<li class="log-row log-${escapeHtml(event.kind)}">
      <span class="log-icon" aria-hidden="true">${LOG_ICONS[event.kind] || "•"}</span>
      <span class="log-text">
        <span class="log-summary">${escapeHtml(event.summary)}</span>
        <small>${formatLogTime(event.created_at)}${event.actor_email ? ` · ${escapeHtml(event.actor_email)}` : ""}</small>
      </span>
    </li>`;
  }).join("")}</ul>`;
}

// Refreshes just the log box, so scores being typed elsewhere on the page aren't cleared.
function paintTournamentLog() {
  const box = tournamentEls.detail.querySelector("#tournament-log");
  if (box && tournamentLog.id === selectedTournamentId) box.innerHTML = tournamentLogHtml();
}

function messageHtml(where) {
  if (!tournamentMessage || tournamentMessage.where !== where) return "";
  return `<p class="form-feedback${tournamentMessage.error ? " error" : ""}" aria-live="polite">${escapeHtml(tournamentMessage.text)}</p>`;
}

function renderTournamentDetail(tournament) {
  const category = categoryOf(tournament);
  const courts = courtsOf(tournament);
  const editCourts = readOnly || tournament.status === "done" ? ""
    : ` <button class="link-button tournament-edit-courts" type="button" data-courts-edit>Edit</button>`;
  const meta = [
    tournament.date ? formatSessionDate(tournament.date) : "",
    tournament.venue,
    entryNoun(tournament, tournament.entries.length)
  ].filter(Boolean).map(escapeHtml).concat(
    `<span class="tournament-courts">${courts.length === 1 ? "Court" : "Courts"}: ${escapeHtml(courts.join(", "))}${editCourts}</span>`
  ).join(" · ");
  const body = tournament.status === "setup" ? renderTournamentSetup(tournament)
    : tournament.format === "knockout" ? renderKnockout(tournament) : renderRoundRobin(tournament);
  return `<article class="panel tournament-panel">
    <header class="tournament-head">
      <div>
        <p class="eyebrow">${escapeHtml(category.label.toUpperCase())} · ${escapeHtml(formatLabel(tournament).toUpperCase())}</p>
        <h2>${escapeHtml(tournament.name)}</h2>
        <p class="tournament-meta">${meta}</p>
      </div>
      <div class="tournament-head-actions">
        <span class="tournament-status status-${escapeHtml(tournament.status)}">${statusLabel(tournament)}</span>
        ${readOnly ? "" : `<button class="link-button danger" type="button" data-tournament-delete>Delete</button>`}
      </div>
    </header>
    ${editingCourtsId === tournament.id ? renderCourtsEditor(tournament) : ""}
    ${renderChampion(tournament)}
    ${renderFinishBar(tournament)}
    ${body}
    <section class="tournament-section tournament-log">
      <div class="tournament-section-head">
        <h3>Tournament log</h3>
        <p>Every entry, court and result — saved to your club’s cloud log.</p>
      </div>
      <div id="tournament-log">${tournamentLog.id === tournament.id ? tournamentLogHtml() : `<p class="history-empty">Loading the log…</p>`}</div>
    </section>
  </article>`;
}

function courtEditRow(from, name) {
  return `<div class="courts-edit-row">
    <span class="courts-edit-icon" aria-hidden="true">▭</span>
    <input class="field-input" type="text" maxlength="20" autocomplete="off" value="${escapeHtml(name)}"
      data-court-from="${escapeHtml(from || "")}" aria-label="Court name">
    <button class="link-button danger" type="button" data-court-remove>Remove</button>
  </div>`;
}

// Edit the tournament's courts: rename, add or remove. Nothing is saved until "Save courts".
function renderCourtsEditor(tournament) {
  const live = tournament.status === "live";
  return `<form class="courts-editor" data-courts-form novalidate>
    <div class="tournament-section-head">
      <h3>Courts</h3>
      <p>${live ? "Rename a court, or add and remove courts — the waiting games are shared out again. Games on court now and finished games stay where they are."
        : "Rename a court, or add and remove courts. Games are shared out across them when the tournament starts."}</p>
    </div>
    <div class="courts-edit-list">${courtsOf(tournament).map((court) => courtEditRow(court, court)).join("")}</div>
    <button class="link-button courts-add" type="button" data-court-add>＋ Add court</button>
    ${messageHtml("courts")}
    <div class="courts-edit-actions">
      <button class="link-button" type="button" data-courts-cancel>Cancel</button>
      <button class="button button-primary" type="submit">Save courts</button>
    </div>
  </form>`;
}

// One entry's totals over the whole tournament: round robin, knockout and medal games (byes don't
// count). Points only add up games where a score was typed.
function tournamentTotals(tournament, id) {
  const totals = { wins: 0, losses: 0, scored: 0, pointsFor: 0, pointsAgainst: 0 };
  for (const match of tournament.matches) {
    if (!match.winner || match.bye || (match.a !== id && match.b !== id)) continue;
    if (winnerId(match) === id) totals.wins += 1;
    else totals.losses += 1;
    if (!Number.isFinite(match.scoreA) || !Number.isFinite(match.scoreB)) continue;
    totals.scored += 1;
    totals.pointsFor += match.a === id ? match.scoreA : match.scoreB;
    totals.pointsAgainst += match.a === id ? match.scoreB : match.scoreA;
  }
  return totals;
}

// Finish tournament button: usable once every game, medal games included, has a result.
function renderFinishBar(tournament) {
  if (readOnly || tournament.status !== "live") return "";
  const ready = Boolean(tournament.championId);
  const text = ready ? "All games are done. Check the results, then finish to save this tournament."
    : bracketOf(tournament).length ? `${gamesLeft(tournament)} ${gamesLeft(tournament) === 1 ? "game" : "games"} left before you can finish.`
      : "Play all the games, then the medal games, before you can finish.";
  return `<div class="finish-bar${ready ? " is-ready" : ""}">
    <span>${text}</span>
    <button class="button button-primary" type="button" data-tournament-finish${ready ? "" : " disabled"}>Finish tournament</button>
  </div>`;
}

function podiumTotals(tournament, id) {
  const { wins, losses, scored, pointsFor, pointsAgainst } = tournamentTotals(tournament, id);
  const games = wins + losses;
  const note = !scored ? "No scores entered" : scored < games ? `Scores from ${scored} of ${games} games` : "";
  return `<span class="podium-totals">
      <span><b>${wins}</b> Won</span>
      <span><b>${losses}</b> Lost</span>
      ${scored ? `<span title="Points scored – points against"><b>${pointsFor}–${pointsAgainst}</b> Score</span>` : ""}
    </span>
    ${note ? `<span class="podium-note">${note}</span>` : ""}`;
}

// The podium once the medal games are played: gold, silver, bronze.
function renderChampion(tournament) {
  if (tournament.status === "setup" || !tournament.championId) return "";
  const medals = tournamentMedals(tournament) || { gold: tournament.championId };
  const step = (place, icon, label, id) => (id ? `<div class="podium-step podium-${place}">
      <span class="podium-medal" aria-hidden="true">${icon}</span>
      <span class="podium-label">${label}</span>
      <strong>${escapeHtml(entryName(tournament, id))}</strong>
      ${podiumTotals(tournament, id)}
    </div>` : "");
  return `<div class="podium" aria-label="Medals">
    ${step("gold", "🥇", "GOLD", medals.gold)}
    ${step("silver", "🥈", "SILVER", medals.silver)}
    ${step("bronze", "🥉", "BRONZE", medals.bronze)}
  </div>`;
}

function renderTournamentSetup(tournament) {
  const slots = categoryOf(tournament).slots;
  const doubles = slots.length === 2;
  const count = tournament.entries.length;
  const plan = (() => {
    if (count < 2) return `Add at least 2 ${doubles ? "teams" : "players"} to draw the ${tournament.format === "knockout" ? "bracket" : "schedule"}.`;
    if (tournament.format === "knockout") {
      const size = 2 ** Math.ceil(Math.log2(count));
      const byes = size - count;
      return `${count} → bracket of ${size}${byes ? ` · ${byes} top ${byes === 1 ? "seed gets a bye" : "seeds get a bye"} in round 1` : ""} · ${count - 1} games to the gold final${count >= 4 ? ", plus a bronze match for the semifinal losers" : ""}.`;
    }
    if (tournament.format === "roundrobin" && poolCount(tournament, count) <= 1) {
      const rounds = count % 2 ? count : count - 1;
      const top = count >= 3 ? Math.min(4, count) : 0;
      return `${count} → ${count * (count - 1) / 2} games over ${rounds} rounds${count % 2 ? " · one sits out each round" : ""}.${top ? ` Then the top ${top} play ${playoffShape(top)}.` : ""}`;
    }
    const pools = poolCount(tournament, count);
    if (pools > 1) {
      const sizes = Array.from({ length: pools }, (_, index) => Math.floor(count / pools) + (index < count % pools ? 1 : 0));
      const games = sizes.reduce((sum, size) => sum + size * (size - 1) / 2, 0);
      const courts = courtsOf(tournament);
      const advance = advanceCount(tournament);
      const qualifiers = playoffSize(sizes, advance);
      return `${count} → a round robin on each court: ${sizes.map((size, index) => `${courts[index]}: ${size} ${doubles ? "teams" : "players"} → ${size * (size - 1) / 2} games`).join(" · ")} (${games} in all). Each court plays only its own ${doubles ? "teams" : "players"}; then the top ${advance} of each court (${qualifiers}) play ${playoffShape(qualifiers)}.`;
    }
    const rounds = count % 2 ? count : count - 1;
    return `${count} → ${count * (count - 1) / 2} games over ${rounds} rounds${count % 2 ? " · one sits out each round" : ""}. Most wins is champion.`;
  })();
  const groupOption = (value, label, hint) => `<button class="format-option${(tournament.grouping || "courts") === value ? " selected" : ""}" type="button"
    data-grouping="${value}" aria-pressed="${(tournament.grouping || "courts") === value}"${readOnly ? " disabled" : ""}>${label} <small>${hint}</small></button>`;
  const usesPools = poolCount(tournament, count) > 1;
  const groupingToggle = tournament.format === "roundrobin" && courtsOf(tournament).length > 1 ? `<div class="field">
        <span class="field-label" id="grouping-label">Matchups</span>
        <div class="format-toggle" role="group" aria-labelledby="grouping-label">
          ${groupOption("courts", "Pool per court", "play only your court’s teams")}
          ${groupOption("all", "Everyone", "plays everyone")}
        </div>
      </div>
      ${usesPools ? `<div class="field">
        <span class="field-label">Advance to playoff <small class="optional">per court</small></span>
        <div class="stepper advance-stepper">
          <button type="button" class="stepper-button" data-advance-step="-1" aria-label="Fewer advance"${readOnly || advanceCount(tournament) <= 1 ? " disabled" : ""}>−</button>
          <span class="field-input stepper-input advance-value">Top ${advanceCount(tournament)}</span>
          <button type="button" class="stepper-button" data-advance-step="1" aria-label="More advance"${readOnly || advanceCount(tournament) >= 4 ? " disabled" : ""}>＋</button>
        </div>
      </div>` : ""}` : "";
  const addForm = readOnly ? "" : `
    <form class="entry-form${doubles ? " is-doubles" : ""}" data-entry-form novalidate>
      ${slots.map((slot, index) => `<label class="field">
        <span class="field-label">${escapeHtml(slot)}</span>
        <input class="field-input" type="text" name="player${index}" list="tournament-player-options" maxlength="40" autocomplete="off"
          placeholder="${index === 0 ? "Pick from the club or type a name" : "Partner"}">
      </label>`).join("")}
      <button class="button button-dark" type="submit">Add ${doubles ? "team" : "player"}</button>
    </form>
    ${messageHtml("entry")}`;
  const entries = tournament.entries.map((entry, index) => `<li class="entry-row">
      <span class="entry-number">${index + 1}</span>
      <span class="entry-name">${entry.players.map((player, slot) => `${escapeHtml(player.name)}${tournament.category === "doubles-mixed" ? ` <small>${escapeHtml(slots[slot])}</small>` : ""}`).join(" <span class=\"entry-amp\">&amp;</span> ")}</span>
      ${readOnly ? "" : `<button class="link-button danger" type="button" data-entry-remove="${escapeHtml(entry.id)}" aria-label="Remove ${escapeHtml(entry.players.map((player) => player.name).join(" and "))}">Remove</button>`}
    </li>`).join("");
  const what = doubles ? "Teams" : "Players";
  const drawNote = tournament.format === "knockout" && tournament.seeding === "order"
    ? `${what} are placed in the bracket in the order above${doubles ? " — partners stay together" : ""}.`
    : `On start, ${what.toLowerCase()} are shuffled into random matchups across the courts${doubles ? " — partners stay together" : ""}.`;
  const seedOption = (value, label, hint) => `<button class="format-option${tournament.seeding === value ? " selected" : ""}" type="button"
    data-seeding="${value}" aria-pressed="${tournament.seeding === value}"${readOnly ? " disabled" : ""}>${label} <small>${hint}</small></button>`;
  return `<section class="tournament-section">
    <div class="tournament-section-head">
      <h3>${doubles ? "Teams" : "Players"} <span class="roster-count">${count}</span></h3>
      <p>${tournament.category === "doubles-mixed" ? "Each team is one man and one woman. " : ""}Pick names from your club, or type anyone new.</p>
    </div>
    ${addForm}
    ${count ? `<ol class="entry-list">${entries}</ol>` : `<p class="history-empty">No ${doubles ? "teams" : "players"} yet.</p>`}
    <div class="tournament-start">
      ${tournament.format === "knockout" ? `<div class="field">
        <span class="field-label" id="seeding-label">Draw</span>
        <div class="format-toggle" role="group" aria-labelledby="seeding-label">
          ${seedOption("random", "Random draw", "shuffle the teams")}
          ${seedOption("order", "Seeded", "#1 is the top seed")}
        </div>
      </div>` : ""}
      ${groupingToggle}
      <p class="pick-hint">${escapeHtml(plan)}<br>${escapeHtml(drawNote)}</p>
      ${readOnly ? "" : `<button class="button button-primary" type="button" data-tournament-start${count < 2 ? " disabled" : ""}>Start tournament →</button>`}
      ${messageHtml("start")}
    </div>
  </section>`;
}

// interactive: score boxes and Won buttons (only on the game being played on a court).
function renderSide(tournament, match, side, interactive) {
  const id = side === "A" ? match.a : match.b;
  const won = match.winner === side;
  const ready = interactive && match.a && match.b && !match.winner && !readOnly;
  const score = side === "A" ? match.scoreA : match.scoreB;
  // Seed numbers only mean something in a knockout.
  const seed = id && tournament.format === "knockout" ? seedOf(tournament, id) : null;
  const name = id ? escapeHtml(entryName(tournament, id))
    : `<span class="tm-tbd">${match.round === 1 ? "Bye" : "To be decided"}</span>`;
  return `<div class="tm-side${won ? " is-winner" : ""}${match.winner && !won ? " is-loser" : ""}">
    ${seed ? `<span class="tm-seed" title="Seed ${seed}">${seed}</span>` : `<span class="tm-seed tm-seed-empty"></span>`}
    <span class="tm-name">${name}</span>
    ${ready ? `<input class="tm-score" type="number" min="0" max="99" inputmode="numeric" data-score="${side}" aria-label="Score for ${escapeHtml(entryName(tournament, id))}" placeholder="–">
      <button class="tm-win" type="button" data-match-win="${side}">Won</button>`
      : match.winner && Number.isFinite(score) ? `<span class="tm-final-score">${score}</span>`
        : won ? `<span class="tm-check" aria-label="Winner">✓</span>` : ""}
  </div>`;
}

// "Move to" court picker for a game that hasn't been played.
function courtPicker(tournament, match) {
  if (readOnly || match.winner || courtsOf(tournament).length < 2) return "";
  return `<select class="tm-move" data-match-court aria-label="Move ${escapeHtml(matchLabel(tournament, match))} to another court">
    ${courtsOf(tournament).map((court) => `<option value="${escapeHtml(court)}"${court === match.court ? " selected" : ""}>${escapeHtml(court)}</option>`).join("")}
  </select>`;
}

// A full game card. interactive = the game on court now (scores + Won); otherwise read-only.
function renderTournamentMatch(tournament, match, label, interactive = false) {
  const status = `${match.bye ? "is-bye" : match.winner ? "is-decided" : match.a && match.b ? "is-ready" : "is-waiting"}${match.bronze ? " is-bronze" : ""}`;
  const undo = !readOnly && canUndoMatch(tournament, match)
    ? `<button class="link-button tm-undo" type="button" data-match-undo>Undo</button>` : "";
  const end = match.bye ? "Bye — moves on"
    : interactive ? courtPicker(tournament, match)
      : match.court ? `<span class="tm-court-tag">${escapeHtml(match.court)}</span>` : "";
  return `<div class="tm-match ${status}${interactive ? " is-now" : ""}" data-match="${escapeHtml(match.id)}">
    <div class="tm-match-top"><span>${escapeHtml(label)}</span><span class="tm-top-end">${end}${interactive ? "" : undo}</span></div>
    ${renderSide(tournament, match, "A", interactive)}
    ${renderSide(tournament, match, "B", interactive)}
    ${messageHtml(match.id)}
  </div>`;
}

// One line in a court's list: an upcoming game (with Move) or a finished one (with Undo).
function renderCourtRow(tournament, match) {
  const name = (id) => (id ? escapeHtml(entryName(tournament, id)) : `<span class="tm-tbd">TBD</span>`);
  let names;
  if (match.winner) {
    const score = Number.isFinite(match.scoreA) && Number.isFinite(match.scoreB)
      ? ` <span class="tm-row-score">${Math.max(match.scoreA, match.scoreB)}–${Math.min(match.scoreA, match.scoreB)}</span>` : "";
    names = `<b>${name(winnerId(match))}</b>${score} <em>def.</em> ${name(loserId(match))}`;
  } else {
    names = `${name(match.a)} <em>vs</em> ${name(match.b)}`;
  }
  const action = match.winner
    ? (!readOnly && canUndoMatch(tournament, match) ? `<button class="link-button tm-undo" type="button" data-match-undo>Undo</button>` : "")
    : courtPicker(tournament, match);
  return `<li class="tm-row${match.winner ? " is-done" : ""}" data-match="${escapeHtml(match.id)}">
    <span class="tm-row-label">${escapeHtml(matchLabel(tournament, match))}</span>
    <span class="tm-row-names">${names}</span>
    ${action ? `<span class="tm-row-action">${action}</span>` : ""}
  </li>`;
}

// The games, one column per court: Court 1 | Court 2 | Court 3.
function renderCourtBoard(tournament) {
  const courts = courtsOf(tournament);
  const queues = new Map(courts.map((court) => [court, courtQueue(tournament, court)]));
  // A team due on two courts at once: the later game waits for the earlier one.
  const busyNote = (court, match) => {
    for (const [other, queue] of queues) {
      const game = queue.now;
      if (other === court || !game || playOrder(game, match) >= 0) continue;
      const shared = [match.a, match.b].find((id) => id === game.a || id === game.b);
      if (shared) return `${entryName(tournament, shared)} ${isDoublesCategory(tournament) ? "are" : "is"} still playing on ${other}.`;
    }
    return "";
  };
  const columns = courts.map((court) => {
    const { now, next, done } = queues.get(court);
    const total = next.length + done.length + (now ? 1 : 0);
    const waitingOn = !now && next[0] ? next[0] : null;
    const note = now ? busyNote(court, now) : "";
    const nowHtml = now ? `${renderTournamentMatch(tournament, now, matchLabel(tournament, now), true)}
        ${note ? `<p class="court-note">⏳ ${escapeHtml(note)}</p>` : ""}`
      : waitingOn ? `<div class="court-idle">Next: ${escapeHtml(matchLabel(tournament, waitingOn))} — waiting for earlier results</div>`
        : `<div class="court-idle">${total ? "All games on this court are done" : "No games on this court"}</div>`;
    return `<section class="court-col">
      <header class="court-col-head">
        <span class="court-col-name"><span aria-hidden="true">▭</span> ${escapeHtml(court)}${
          (tournament.pools || []).map((pool, index) => (pool.court === court && hasPools(tournament)
            ? ` <span class="court-pool-tag">${escapeHtml(poolName(index))}</span>` : "")).join("")}</span>
        <span class="court-col-count">${done.length} / ${total} played</span>
      </header>
      <p class="court-col-label">${now ? "NOW PLAYING" : "COURT"}</p>
      ${nowHtml}
      ${next.length ? `<p class="court-col-label">UP NEXT · ${next.length}</p>
        <ol class="tm-rows">${next.slice(0, 3).map((match) => renderCourtRow(tournament, match)).join("")}</ol>
        ${next.length > 3 ? `<details class="tm-more"><summary>Show ${next.length - 3} more</summary>
          <ol class="tm-rows">${next.slice(3).map((match) => renderCourtRow(tournament, match)).join("")}</ol></details>` : ""}` : ""}
      ${done.length ? `<p class="court-col-label">FINISHED · ${done.length}</p>
        <ol class="tm-rows">${done.map((match) => renderCourtRow(tournament, match)).join("")}</ol>` : ""}
    </section>`;
  }).join("");
  return `<section class="tournament-section">
    <div class="tournament-section-head"><h3>Courts</h3>
      <p>Type the score if you like, then tap <strong>Won</strong>. The next game on that court comes up by itself.</p></div>
    <div class="court-board" style="--courts: ${courts.length}">${columns}</div>
    ${renderResetLink(tournament)}
  </section>`;
}

function renderResetLink(tournament) {
  if (readOnly || tournament.matches.some((match) => match.winner && !match.bye)) return "";
  return `<p class="tournament-reset">Wrong entries? <button class="link-button" type="button" data-tournament-reset>Clear the draw and go back to entries</button></p>`;
}

// The bracket overview, one column per round. The last column holds the gold final and the
// bronze match (semifinal losers).
function renderBracket(tournament) {
  const bracket = bracketOf(tournament);
  const totalRounds = knockoutRounds(tournament);
  const columns = [];
  for (let round = 1; round <= totalRounds; round += 1) {
    const matches = bracket.filter((match) => match.round === round).sort((a, b) => a.index - b.index);
    // A first round that's only byes isn't worth a column.
    if (round === 1 && matches.every((match) => match.bye) && totalRounds > 1) continue;
    const title = round === totalRounds ? "Medal games" : knockoutRoundName(round, totalRounds);
    columns.push(`<section class="bracket-round">
      <h3>${escapeHtml(title)}</h3>
      <div class="bracket-matches">${matches.map((match) => renderTournamentMatch(tournament, match,
        match.bronze ? "🥉 Bronze match" : round === totalRounds ? "🥇 Gold final" : `Game ${match.index + 1}`)).join("")}</div>
    </section>`);
  }
  return `<div class="bracket" style="--rounds: ${columns.length}">${columns.join("")}</div>`;
}

// Knockout: the courts, then the whole bracket as an overview.
function renderKnockout(tournament) {
  return `${renderCourtBoard(tournament)}
    <section class="tournament-section">
      <div class="tournament-section-head"><h3>Bracket</h3><p>Winners move on. The final decides gold and silver; the semifinal losers play for bronze.</p></div>
      ${renderBracket(tournament)}
    </section>`;
}

// highlightTop: how many at the top go through to the playoff (marked).
function standingsTable(tournament, table, { label, highlightTop = 0 } = {}) {
  return `<div class="rr-table" role="table" aria-label="${escapeHtml(label || "Standings")}">
    <div class="rr-row rr-head" role="row">
      <span role="columnheader">#</span><span role="columnheader">${isDoublesCategory(tournament) ? "TEAM" : "PLAYER"}</span>
      <span role="columnheader" class="num">P</span><span role="columnheader" class="num">W</span>
      <span role="columnheader" class="num">L</span><span role="columnheader" class="num" title="Point difference">+/−</span>
    </div>
    ${table.map((row, index) => {
      const diff = row.pointsFor - row.pointsAgainst;
      const champion = tournament.championId === row.id;
      const through = !champion && index < highlightTop;
      return `<div class="rr-row${champion ? " is-champion" : ""}${through ? " is-qualified" : ""}" role="row"
        ${through ? 'title="Goes to the playoff"' : ""}>
        <span role="cell" class="rr-rank">${index + 1}</span>
        <span role="cell" class="rr-name">${escapeHtml(entryName(tournament, row.id))}</span>
        <span role="cell" class="num">${row.played}</span>
        <span role="cell" class="num"><b>${row.wins}</b></span>
        <span role="cell" class="num">${row.losses}</span>
        <span role="cell" class="num">${diff > 0 ? `+${diff}` : diff}</span>
      </div>`;
    }).join("")}
  </div>`;
}

function renderRoundRobin(tournament) {
  if (!hasPools(tournament)) {
    const rrGames = poolGames(tournament);
    const played = rrGames.filter((match) => match.winner).length;
    // Drawn as everyone-plays-everyone, but it could be pools per court (and nothing's played yet).
    const count = tournament.entries.length;
    const pools = poolCount({ ...tournament, grouping: "courts" });
    const sizes = Array.from({ length: pools }, (_, index) => Math.floor(count / pools) + (index < count % pools ? 1 : 0));
    const poolGamesTotal = sizes.reduce((sum, size) => sum + size * (size - 1) / 2, 0);
    const offer = !readOnly && tournament.status === "live" && pools > 1 && played === 0 && tournament.grouping !== "all"
      ? `<div class="pool-offer">
          <div>
            <strong>This draw has all ${count} ${isDoublesCategory(tournament) ? "teams" : "players"} playing each other — ${tournament.matches.length} games.</strong>
            <span>Switch to a round robin on each court: ${sizes.map((size, index) => `${escapeHtml(courtsOf(tournament)[index])}: ${size} ${isDoublesCategory(tournament) ? "teams" : "players"} → ${size * (size - 1) / 2} games`).join(" · ")}
              (${poolGamesTotal} in all). Each court plays only its own ${isDoublesCategory(tournament) ? "teams" : "players"}, then the top ${advanceCount(tournament)} of each court (${playoffSize(sizes, advanceCount(tournament))}) play ${playoffShape(playoffSize(sizes, advanceCount(tournament)))}.</span>
          </div>
          <button class="button button-primary" type="button" data-switch-pools>Switch to pools →</button>
        </div>` : "";
    const toPlayoff = playoffEntrants(tournament);
    const medalGames = bracketOf(tournament).length ? `<section class="tournament-section">
        <div class="tournament-section-head"><h3>Medal games</h3><p>The top ${toPlayoff} play the semifinals; the winners play for gold and silver, the losers for bronze.</p></div>
        ${renderBracket(tournament)}
      </section>` : "";
    return `${offer}${renderCourtBoard(tournament)}
      <section class="tournament-section rr-standings">
        <div class="tournament-section-head"><h3>Standings</h3><p>${played} of ${rrGames.length} games played · ranked by wins, then head-to-head, then point difference.${toPlayoff ? ` The top ${toPlayoff} go to the medal games.` : ""}</p></div>
        ${standingsTable(tournament, roundRobinStandings(tournament), { highlightTop: toPlayoff })}
      </section>
      ${medalGames}`;
  }
  // Pools: one table per pool (the leader goes to the playoff), then the playoff bracket.
  const poolsDone = poolGames(tournament).every((match) => match.winner);
  const tables = tournament.pools.map((pool, index) => {
    const games = poolGames(tournament, index);
    const played = games.filter((match) => match.winner).length;
    return `<section class="pool-standings">
      <h4>${escapeHtml(poolName(index))} <small>· ${escapeHtml(pool.court)} · ${played} of ${games.length} played</small></h4>
      ${standingsTable(tournament, roundRobinStandings(tournament, index), { label: poolName(index), highlightTop: advanceCount(tournament) })}
    </section>`;
  }).join("");
  const bracket = bracketOf(tournament);
  const playoff = bracket.length ? `<section class="tournament-section">
      <div class="tournament-section-head"><h3>Medal games</h3><p>The top ${advanceCount(tournament)} of each pool play for gold, silver and bronze.</p></div>
      ${renderBracket(tournament)}
    </section>` : "";
  const advance = advanceCount(tournament);
  const qualifiers = playoffSize(tournament.pools.map((pool) => pool.entryIds.length), advance);
  const advanceControl = !readOnly && !bracket.length ? `<div class="pool-advance">
      <span class="field-label">Advance to playoff</span>
      <div class="stepper advance-stepper">
        <button type="button" class="stepper-button" data-advance-step="-1" aria-label="Fewer advance"${advance <= 1 ? " disabled" : ""}>−</button>
        <span class="field-input stepper-input advance-value">Top ${advance}</span>
        <button type="button" class="stepper-button" data-advance-step="1" aria-label="More advance"${advance >= 4 ? " disabled" : ""}>＋</button>
      </div>
      <span class="pick-hint">${qualifiers} in the playoff: ${escapeHtml(playoffShape(qualifiers))}.</span>
    </div>` : "";
  return `${renderCourtBoard(tournament)}
    <section class="tournament-section">
      ${advanceControl}
      <div class="tournament-section-head"><h3>Pools</h3>
        <p>${poolsDone ? `Pools finished — the top ${advanceCount(tournament)} of each pool are in the playoff.` : `Each pool plays only its own ${isDoublesCategory(tournament) ? "teams" : "players"}. The top ${advanceCount(tournament)} of each pool (highlighted) go to the playoff.`} Ranked by wins, then head-to-head, then point difference.</p></div>
      <div class="pool-grid">${tables}</div>
    </section>
    ${playoff}`;
}

// ---------------------------------------------------------------- new tournament dialog

function setTournamentCategory(category) {
  tournamentSetup.category = category;
  tournamentEls.categoryButtons.forEach((button) => {
    const selected = button.dataset.category === category;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-checked", String(selected));
  });
}

function setTournamentFormat(format) {
  tournamentSetup.format = format;
  tournamentEls.formatButtons.forEach((button) => {
    const selected = button.dataset.tournamentFormat === format;
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  updateAdvanceHint();
}

// Under the Courts stepper: which courts that means, and that games go onto them automatically.
function updateTournamentCourtNames() {
  const count = Number(tournamentEls.courtCount.value);
  tournamentEls.courtNames.textContent = Number.isInteger(count) && count >= 1 && count <= 20
    ? `${tournamentCourtNames(count).join(", ")} · games are shared out across the courts; you can move any game.`
    : "Courts must be a number from 1 to 20.";
  updateAdvanceHint();
}

// "Advance to playoff" only applies to a round robin split into a pool per court (2+ courts).
function updateAdvanceHint() {
  const courts = Number(tournamentEls.courtCount.value);
  const show = tournamentSetup.format === "pools" && Number.isInteger(courts) && courts > 1;
  tournamentEls.advanceField.hidden = !show;
  if (!show) return;
  const advance = Math.min(4, Math.max(1, Number(tournamentEls.advance.value) || 1));
  const total = advance * courts;
  tournamentEls.advanceHint.textContent = `Top ${advance} of each court → ${total} in the playoff: ${playoffShape(total)}.`;
}

function openTournamentDialog() {
  if (!canEdit() || newTournamentBlock()) return;
  setTournamentCategory(tournamentSetup.category);
  setTournamentFormat(tournamentSetup.format);
  tournamentEls.name.value = "";
  tournamentEls.venue.value = (state.session && state.session.venue) || "";
  tournamentEls.date.value = window.Ody.todayIso();
  tournamentEls.courtCount.value = Math.min(20, Math.max(1, clubCourts().length || 2));
  tournamentEls.advance.value = 2;
  updateTournamentCourtNames();
  tournamentEls.feedback.textContent = "";
  tournamentEls.feedback.classList.remove("error");
  tournamentEls.dialog.showModal();
  tournamentEls.categoryButtons[0].focus();
}

// ---------------------------------------------------------------- events

tournamentEls.chooseCard.addEventListener("click", () => {
  if (location.hash !== "#tournaments") location.hash = "#tournaments";
  else goToView("tournaments");
});
tournamentEls.runningContinue.addEventListener("click", () => {
  const current = activeTournament();
  if (current) selectedTournamentId = current.id;
  if (location.hash !== "#tournaments") location.hash = "#tournaments";
  else goToView("tournaments");
});
tournamentEls.runningFinish.addEventListener("click", async () => {
  const current = activeTournament();
  if (!current || !canEdit() || !(await finishTournament(current))) return;
  render();
  showModePicker();
});
tournamentEls.runningDelete.addEventListener("click", async () => {
  const current = activeTournament();
  if (!current || !canEdit()) return;
  await deleteTournament(current);
  showModePicker();
});
tournamentEls.newButton.addEventListener("click", openTournamentDialog);
tournamentEls.courtSteps.forEach((button) => button.addEventListener("click", () => {
  const current = Number(tournamentEls.courtCount.value) || 1;
  tournamentEls.courtCount.value = Math.min(20, Math.max(1, current + Number(button.dataset.tcourtStep)));
  updateTournamentCourtNames();
}));
tournamentEls.courtCount.addEventListener("input", updateTournamentCourtNames);
tournamentEls.advanceSteps.forEach((button) => button.addEventListener("click", () => {
  const current = Number(tournamentEls.advance.value) || 1;
  tournamentEls.advance.value = Math.min(4, Math.max(1, current + Number(button.dataset.advanceDialogStep)));
  updateAdvanceHint();
}));
tournamentEls.advance.addEventListener("input", updateAdvanceHint);
tournamentEls.categoryButtons.forEach((button) => button.addEventListener("click", () => setTournamentCategory(button.dataset.category)));
tournamentEls.formatButtons.forEach((button) => button.addEventListener("click", () => setTournamentFormat(button.dataset.tournamentFormat)));
tournamentEls.dialog.querySelectorAll("[data-tournament-close]").forEach((button) => button.addEventListener("click", () => tournamentEls.dialog.close()));
tournamentEls.form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!canEdit()) return;
  const problem = createTournament();
  if (problem) {
    tournamentEls.feedback.textContent = problem;
    tournamentEls.feedback.classList.add("error");
    return;
  }
  tournamentEls.dialog.close();
  tournamentMessage = null;
  render();
});

tournamentEls.historyList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-history-open]");
  if (!button) return;
  selectedTournamentId = button.dataset.historyOpen;
  tournamentMessage = null;
  editingCourtsId = null;
  tournamentLog = { id: null, rows: [], status: "idle" };
  render();
  tournamentEls.detail.scrollIntoView({ block: "start", behavior: "smooth" });
});

tournamentEls.tabs.addEventListener("click", (event) => {
  const tab = event.target.closest("[data-tournament-select]");
  if (!tab) return;
  selectedTournamentId = tab.dataset.tournamentSelect;
  tournamentMessage = null;
  tournamentLog = { id: null, rows: [], status: "idle" };
  render();
});

// Courts editor: saving the list.
tournamentEls.detail.addEventListener("submit", (event) => {
  const form = event.target.closest("[data-courts-form]");
  if (!form) return;
  event.preventDefault();
  const tournament = findTournament(selectedTournamentId);
  if (!tournament || !canEdit()) return;
  const inputs = [...form.querySelectorAll("[data-court-from]")];
  const rows = inputs.map((input) => ({ from: input.dataset.courtFrom || null, name: input.value }));
  const problem = updateTournamentCourts(tournament, rows);
  if (problem) {
    setTournamentMessage("courts", problem, true);
    render();
    // Keep what was typed so it can be fixed.
    const again = tournamentEls.detail.querySelector("[data-courts-form] .courts-edit-list");
    if (again) again.innerHTML = rows.map((row) => courtEditRow(row.from, row.name)).join("");
    return;
  }
  editingCourtsId = null;
  tournamentMessage = null;
  render();
});

// Courts editor: adding and removing rows happens on the page until Save.
tournamentEls.detail.addEventListener("click", (event) => {
  const button = event.target.closest("[data-courts-edit], [data-courts-cancel], [data-court-add], [data-court-remove]");
  if (!button) return;
  event.stopPropagation();
  if (button.matches("[data-courts-edit], [data-courts-cancel]")) {
    if (button.matches("[data-courts-edit]") && !canEdit()) return;
    editingCourtsId = button.matches("[data-courts-edit]") ? selectedTournamentId : null;
    tournamentMessage = null;
    render();
    if (editingCourtsId) tournamentEls.detail.querySelector("[data-courts-form] input").focus();
    return;
  }
  const list = button.closest("[data-courts-form]").querySelector(".courts-edit-list");
  if (button.matches("[data-court-remove]")) {
    if (list.children.length > 1) button.closest(".courts-edit-row").remove();
    return;
  }
  if (list.children.length >= 20) return;
  const used = new Set([...list.querySelectorAll("input")].map((input) => input.value.replace(/\s+/g, "").toLocaleLowerCase()));
  let number = 1;
  while (used.has(`court${number}`)) number += 1;
  list.insertAdjacentHTML("beforeend", courtEditRow(null, `Court ${number}`));
  list.lastElementChild.querySelector("input").select();
}, true);

tournamentEls.detail.addEventListener("submit", (event) => {
  const form = event.target.closest("[data-entry-form]");
  if (!form) return;
  event.preventDefault();
  const tournament = findTournament(selectedTournamentId);
  if (!tournament || tournament.status !== "setup" || !canEdit()) return;
  const names = [...form.querySelectorAll("input")].map((input) => input.value);
  const problem = addTournamentEntry(tournament, names);
  setTournamentMessage("entry", problem || `${names.map((name) => name.trim()).join(" & ")} added.`, Boolean(problem));
  render();
  // Keep typing: focus the first box again (or keep the names if something was wrong).
  const nextForm = tournamentEls.detail.querySelector("[data-entry-form]");
  if (nextForm) {
    if (problem) nextForm.querySelectorAll("input").forEach((input, index) => { input.value = names[index]; });
    nextForm.querySelector("input").focus();
  }
});

// Moving a game to another court: it joins that court's line in round order.
tournamentEls.detail.addEventListener("change", (event) => {
  const select = event.target.closest("[data-match-court]");
  if (!select) return;
  const tournament = findTournament(selectedTournamentId);
  const card = select.closest("[data-match]");
  const match = tournament && card && tournament.matches.find((item) => item.id === card.dataset.match);
  if (!match || match.winner || !canEdit()) return;
  setTournamentCourt(tournament, match, select.value);
  render();
});

tournamentEls.detail.addEventListener("click", (event) => {
  const tournament = findTournament(selectedTournamentId);
  if (!tournament) return;
  const target = event.target.closest("button");
  if (!target || target.disabled) return;
  if (target.matches("[data-tournament-delete]")) {
    if (canEdit()) deleteTournament(tournament);
    return;
  }
  if (target.matches("[data-tournament-finish]")) {
    if (canEdit()) finishTournament(tournament).then((finished) => { if (finished) render(); });
    return;
  }
  if (!canEdit()) return;
  tournamentMessage = null;
  if (target.matches("[data-entry-remove]") && tournament.status === "setup") {
    removeTournamentEntry(tournament, target.dataset.entryRemove);
  } else if (target.matches("[data-seeding]") && tournament.status === "setup") {
    tournament.seeding = target.dataset.seeding;
    saveState();
  } else if (target.matches("[data-switch-pools]") && tournament.status === "live"
    && !tournament.matches.some((match) => match.winner && !match.bye)) {
    // Redraw a not-yet-played round robin as one pool per court (teams reshuffled, partners kept).
    tournament.grouping = "courts";
    tournament.status = "setup";
    tournament.matches = [];
    tournament.pools = null;
    startTournament(tournament);
  } else if (target.matches("[data-advance-step]")
    && (tournament.status === "setup" || (hasPools(tournament) && !bracketOf(tournament).length))) {
    tournament.advance = Math.min(4, Math.max(1, advanceCount(tournament) + Number(target.dataset.advanceStep)));
    saveState();
  } else if (target.matches("[data-grouping]") && tournament.status === "setup") {
    tournament.grouping = target.dataset.grouping;
    saveState();
  } else if (target.matches("[data-tournament-start]") && tournament.status === "setup") {
    const blocked = startTournamentBlock(tournament);
    if (blocked) setTournamentMessage("start", blocked, true);
    else startTournament(tournament);
  } else if (target.matches("[data-tournament-reset]")) {
    resetTournament(tournament);
  } else if (target.matches("[data-match-win], [data-match-undo]")) {
    const card = target.closest("[data-match]");
    const match = card && tournament.matches.find((item) => item.id === card.dataset.match);
    if (!match) return;
    if (target.matches("[data-match-win]")) {
      const typed = [...card.querySelectorAll("[data-score]")].map((input) => [input.dataset.score, input.value]);
      recordTournamentResult(tournament, match, target.dataset.matchWin, card);
      render();
      // Result not accepted: keep the scores that were typed so they can be fixed.
      const again = !match.winner && tournamentEls.detail.querySelector(`[data-match="${CSS.escape(match.id)}"]`);
      if (again) typed.forEach(([side, value]) => { again.querySelector(`[data-score="${side}"]`).value = value; });
      return;
    }
    undoTournamentResult(tournament, match);
  } else {
    return;
  }
  render();
});

// ---------------------------------------------------------------- Game History · Tournaments tab

// Each finished tournament (within the Game History dates): medals, a standings table with points,
// and every game with its score. Returns how many tournaments are shown (for the tab's count).
function renderTournamentHistoryTab() {
  const els = {
    summary: document.querySelector("#history-t-summary"),
    list: document.querySelector("#history-t-list"),
    empty: document.querySelector("#history-t-empty")
  };
  if (!els.list) return 0;
  const when = (item) => item.finishedAt || item.createdAt || "";
  const all = tournamentList().filter((item) => item.status === "done");
  const shown = all.filter((item) => inHistoryRange(item.date || (item.finishedAt || "").slice(0, 10)))
    .sort((a, b) => when(b).localeCompare(when(a)));
  const played = (item) => item.matches.filter((match) => match.winner && !match.bye);
  const totalGames = shown.reduce((sum, item) => sum + played(item).length, 0);
  const rangeLabel = historyRangeLabel();

  els.summary.textContent = shown.length
    ? `${shown.length} ${shown.length === 1 ? "tournament" : "tournaments"} · ${totalGames} ${totalGames === 1 ? "game" : "games"}${rangeLabel ? ` · ${rangeLabel}` : ""}`
    : "";
  els.empty.hidden = shown.length > 0;
  els.empty.textContent = all.length && rangeLabel
    ? `No tournaments ${historyRange.from === historyRange.to ? "on" : "for"} ${rangeLabel}. Try another date, or All dates.`
    : "No finished tournaments yet. A tournament shows up here once it’s finished.";
  els.list.innerHTML = shown.map((item) => tournamentHistoryCard(item, played(item))).join("");
  return shown.length;
}

// Standings from a tournament's played games: medal winners first (gold, silver, bronze), then most
// wins, best win rate and point difference. Points count only games with scores entered.
function tournamentStandingRows(tournament, games) {
  const medals = tournamentMedals(tournament) || tournament.medals || {};
  const place = new Map([[medals.gold, 0], [medals.silver, 1], [medals.bronze, 2]].filter(([id]) => id));
  const table = new Map(tournament.entries.map((entry) => [entry.id, { id: entry.id, name: entryName(tournament, entry.id), wins: 0, losses: 0, pf: 0, pa: 0, scored: false }]));
  games.forEach((match) => {
    const win = table.get(winnerId(match));
    const lose = table.get(loserId(match));
    if (win) win.wins += 1;
    if (lose) lose.losses += 1;
    if (Number.isInteger(match.scoreA) && Number.isInteger(match.scoreB)) {
      [[table.get(match.a), match.scoreA, match.scoreB], [table.get(match.b), match.scoreB, match.scoreA]].forEach(([row, own, other]) => {
        if (!row) return;
        row.pf += own;
        row.pa += other;
        row.scored = true;
      });
    }
  });
  const rate = (row) => (row.wins + row.losses ? row.wins / (row.wins + row.losses) : -1);
  return [...table.values()].sort((a, b) => {
    const pa = place.has(a.id) ? place.get(a.id) : 9;
    const pb = place.has(b.id) ? place.get(b.id) : 9;
    return pa - pb || b.wins - a.wins || rate(b) - rate(a) || (b.pf - b.pa) - (a.pf - a.pa) || a.name.localeCompare(b.name);
  });
}

function tournamentHistoryCard(tournament, games) {
  const medals = tournamentMedals(tournament) || tournament.medals || {};
  const place = new Map([[medals.gold, 0], [medals.silver, 1], [medals.bronze, 2]].filter(([id]) => id));
  const medalInfo = [["🥇", "Gold"], ["🥈", "Silver"], ["🥉", "Bronze"]];

  const rows = tournamentStandingRows(tournament, games);
  const anyScores = rows.some((row) => row.scored);
  const standings = `<article class="court-history standings-card">
    <header class="court-history-head">
      <span class="history-court">STANDINGS</span>
      <span class="court-history-count">${escapeHtml(entryNoun(tournament, rows.length))}</span>
    </header>
    <div class="standings-line standings-head" aria-hidden="true">
      <span>#</span><span>${isDoublesCategory(tournament) ? "TEAM" : "PLAYER"}</span><span class="standings-num">W–L</span><span class="standings-num">${anyScores ? "PTS +/−" : "WIN %"}</span><span class="standings-num">GAMES</span>
    </div>
    <ol class="standings-list" aria-label="Tournament standings">${rows.map((row, index) => {
      const medal = place.has(row.id) ? medalInfo[place.get(row.id)] : null;
      const diff = row.pf - row.pa;
      const rateText = row.wins + row.losses ? `${Math.round((row.wins / (row.wins + row.losses)) * 100)}%` : "—";
      return `<li class="standings-line${medal ? ` top medal-${medal[1].toLowerCase()}` : ""}">
        <span class="standings-rank">${index + 1}</span>
        <span class="standings-name">${medal ? `<span class="medal" aria-hidden="true">${medal[0]}</span>` : ""}<span class="standings-player">${escapeHtml(row.name)}</span>${medal ? `<span class="medal-tag">${medal[1]}</span>` : ""}</span>
        <span class="standings-num"><b>${row.wins}</b>–${row.losses}</span>
        <span class="standings-num">${anyScores ? (row.scored ? `${diff > 0 ? "+" : ""}${diff}` : "—") : rateText}</span>
        <span class="standings-num">${row.wins + row.losses}</span>
      </li>`;
    }).join("")}</ol>
  </article>`;

  // Every game in play order, with its score.
  const ordered = [...games].sort(playOrder);
  const gameRows = ordered.map((match) => {
    const nameA = entryName(tournament, match.a) || "TBD";
    const nameB = entryName(tournament, match.b) || "TBD";
    const hasScore = Number.isInteger(match.scoreA) && Number.isInteger(match.scoreB);
    const side = (name, won) => `<span class="${won ? "t-game-winner" : "t-game-loser"}">${won ? "🏆 " : ""}${escapeHtml(name)}</span>`;
    const meta = [match.court, match.playedAt ? formatLogTime(match.playedAt) : ""].filter(Boolean).map(escapeHtml).join(" · ");
    return `<li class="t-game-row">
      <span class="t-game-stage">${escapeHtml(matchLabel(tournament, match))}${meta ? ` <span class="t-game-meta">· ${meta}</span>` : ""}</span>
      <span class="t-game-result">
        ${side(nameA, match.winner === "A")}
        <span class="t-game-score">${hasScore ? `${match.scoreA}–${match.scoreB}` : "def."}</span>
        ${side(nameB, match.winner === "B")}
      </span>
    </li>`;
  }).join("");
  const gamesCard = `<article class="court-history t-games-card">
    <header class="court-history-head">
      <span class="history-court">GAMES</span>
      <span class="court-history-count">${games.length} ${games.length === 1 ? "game" : "games"}</span>
    </header>
    <ol class="court-history-list">${gameRows}</ol>
  </article>`;

  const podium = [medals.gold, medals.silver, medals.bronze].map((id, index) => (id
    ? `<span class="t-podium-item medal-${medalInfo[index][1].toLowerCase()}"><span aria-hidden="true">${medalInfo[index][0]}</span> <span class="medal-tag">${medalInfo[index][1]}</span> ${escapeHtml(entryName(tournament, id))}</span>`
    : "")).join("");
  const meta = [tournament.date ? formatSessionDate(tournament.date) : "", tournament.venue, categoryOf(tournament).label, formatLabel(tournament)]
    .filter(Boolean).map(escapeHtml).join(" · ");
  const courts = courtsOf(tournament).length;
  // Winners posters (poster.js): Top 3 and full results, like an open play's.
  const posterKey = `t:${tournament.id}`;
  posterBlocks.set(posterKey, { type: "tournament", tournament, games });
  return `<article class="panel history-day">
    <header class="history-day-head">
      <div>
        <p class="eyebrow">TOURNAMENT</p>
        <h2>${escapeHtml(tournament.name)}</h2>
        <p class="history-block-detail">${meta}${tournament.finishedAt ? ` · finished ${escapeHtml(formatClock(tournament.finishedAt))}` : ""}</p>
      </div>
      <div class="history-day-stats">
        <span><b>${games.length}</b> ${games.length === 1 ? "game" : "games"}</span>
        <span><b>${tournament.entries.length}</b> ${isDoublesCategory(tournament) ? (tournament.entries.length === 1 ? "team" : "teams") : (tournament.entries.length === 1 ? "player" : "players")}</span>
        <span><b>${courts}</b> ${courts === 1 ? "court" : "courts"}</span>
      </div>
    </header>
    <div class="t-podium-row">
      ${podium ? `<div class="t-podium">${podium}</div>` : "<span></span>"}
      <button class="button button-dark poster-button" type="button" data-poster="${escapeHtml(posterKey)}">🏆 Tournament poster</button>
    </div>
    <div class="history-list t-history-list">${standings}${gamesCard}</div>
  </article>`;
}
