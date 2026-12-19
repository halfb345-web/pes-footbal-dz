# كرة القدم DZ — Web game spec (shared contract)

Original game (no Konami assets/names/logos). Top-down 5v5 arcade football, plain ES modules, NO build step,
NO external libraries, no network. Runs on a phone browser (touch) and desktop (keyboard). UI text in Algerian Darija (Arabic script, RTL).
All files live in `docs/` (GitHub Pages serves /docs). Each agent writes ONLY its own files.

## Files and owners
| File | Owner |
|---|---|
| `js/engine.js`, `test/engine.test.mjs` | ENGINE agent |
| `js/ai.js`, `test/ai.test.mjs` | AI agent |
| `js/audio.js`, `js/tournament.js`, `test/tournament.test.mjs` | META agent (sound + league) |
| `index.html`, `css/style.css`, `js/main.js`, `js/render.js`, `js/input.js`, `js/ui.js` | UI agent |

## Coordinates
Pitch W=1050, H=680 (units). Origin top-left, x right, y down. Goals on the short sides:
goal mouth for team 0 (home) is at x=0 (they DEFEND left, ATTACK right toward x=W); team 1 defends x=W, attacks left.
Goal mouth spans y in [H/2-70, H/2+70] (goalW=140), depth 30 behind the line. Player radius 14, ball radius 7.

## Engine API (`js/engine.js`)
```js
export const W = 1050, H = 680, GOAL_W = 140;
export class Match {
  constructor({ teams, duration = 120 })   // teams: [{name,color,color2,rating}, {...}], rating 0..1 (AI strength), color = '#rrggbb'
  // state (read by everyone):
  W; H; goalW; time;            // time = elapsed game seconds; duration = total game seconds (2 halves, swap NOT needed)
  score;                         // [n0, n1]
  phase;                         // 'kickoff' | 'play' | 'goal' | 'end'
  phaseT;                        // seconds spent in current phase
  lastScorer;                    // team index or null
  ball;                          // { x, y, vx, vy, owner }  owner = null | { team, i }
  teams;                         // [{ name,color,color2,rating, players:[P x5], controlled }]  controlled = index of human-controlled player (or -1)
  // P = { x, y, vx, vy, angle, role, homeX, homeY, stamina(0..1), kickCooldown, team, i }
  //   i=0 is goalkeeper (role 'GK'), 1..4 = 'DEF','DEF','MID','ATT'   (formation 1-2-1-1 mirrored for team 1)
  //   homeX/homeY = base position for a neutral ball, already mirrored for the team
  events;                        // array of events from the LAST step() call: {type:'goal',team}|{type:'kick',power}|{type:'post'}|{type:'whistle'}|{type:'end'}|{type:'tackle'}
  setCommand(team, i, cmd)       // cmd = { dx, dy, sprint, pass, shoot }  (see below). Missing command => player stands still.
  step(dt)                       // advance dt seconds (call with dt<=1/30; engine sub-steps internally)
  nearestToBall(team)            // index of the player of `team` closest to the ball (excluding GK unless it is the closest by a wide margin)
  switchPlayer(team)             // sets teams[team].controlled = nearestToBall(team)
}
```
### Command
`cmd = { dx, dy, sprint:boolean, pass:boolean, shoot:number }`
- dx,dy in [-1,1] desired move direction (length clipped to 1). `sprint` = faster but drains stamina.
- `pass:true` this frame => if the player owns the ball, pass to the teammate best aligned with (dx,dy) (or facing if dx=dy=0); if not owner => try tackle/steal when within reach.
- `shoot` = power 0..1 fired THIS frame (0 = none). Direction = (dx,dy) if non-zero else facing. If not owner, ignored.
### Rules to implement
Kickoff: all players go to `homeX/homeY` (team that conceded kicks off), `phase='kickoff'` lasts 1.2s then 'play'. Ball dribbling: the player who touches the ball
(within radius, kickCooldown<=0) owns it; ball sticks slightly in front of owner. Tackle steals with probability ~ based on angle/speed.
Out of bounds: ball leaves the touchlines/goal-lines (outside goal mouth) => ball bounces back softly (arcade: invisible walls, no throw-ins). Goal: ball center crosses goal line within mouth => score, `phase='goal'` 2.5s, then 'kickoff'.
Posts: hitting the goal-mouth edge emits 'post' and bounces. GK: when controlled by `ai` it dives/blocks (AI agent), engine only provides physics + a `grab` when ball slow and within 20 units of GK.
End: when `time>=duration` and phase is 'play' => `phase='end'`, event 'end'. Deterministic when given `Math.random` replaced by seeded RNG: Match accepts `seed` (default Date.now()) and ALL randomness uses it.

## AI API (`js/ai.js`)
```js
export function aiCommand(match, team, i, dt) // -> cmd for player i of team, uses match state only. Difficulty from match.teams[team].rating (0 weak..1 strong).
```
Roles: GK stays on goal line tracking ball y; DEF holds line and marks; MID supports; ATT presses/finishes. Player with ball: dribble toward goal, pass when pressured or teammate better placed, shoot when in range with decent angle.
Non-controlled players of the human team ALSO use aiCommand (the human only drives `teams[t].controlled`). Must run <0.3 ms per call.

## Audio API (`js/audio.js`) — WebAudio synth only, no files
```js
export const audio = { unlock(), play(name), setMuted(b), muted }   // names: 'kick','pass','post','goal','whistle','end','tackle','crowd' (looping ambience start/stop via play('crowd')/play('crowdStop'))
```
`unlock()` must be called from a user gesture. Everything must silently no-op if AudioContext is missing (node tests).

## Tournament API (`js/tournament.js`) — pure logic, no DOM except localStorage guarded by try/catch
```js
export const TEAMS = [ {id, name, color, color2, rating} x8 ]   // original Algerian-flavoured club names in Arabic (cities: وهران، قسنطينة، عنابة، سطيف، تلمسان، بجاية، البليدة، غرداية) NO real club names/logos
export class League {
  static load() / static fresh(userTeamId)   // 8 teams, single round robin (7 rounds)
  fixtures; round; table() // sorted rows {id,name,p,w,d,l,gf,ga,gd,pts}
  nextUserMatch()          // {home,away,round} or null when finished
  report(userScore0, userScore1)  // records the user match, simulates the other 3 matches of the round, advances, saves
  save(); champion()       // champion() => team id or null until finished
}
```

## Rendering / UI (`index.html`, `js/main.js`, ...)
Screens: main menu (لعب سريع / بطولة / لاعبين 2 على نفس الجهاز / الإعدادات), team pick, match, result, league table. Canvas fills the screen, landscape on phones.
Touch: left virtual joystick (move), right buttons: تمرير (pass/tackle), تسديد (hold = power bar, release = shoot), ركض (sprint), تبديل (switch player).
Keyboard P1: WASD move, Space sprint, J pass, K shoot(hold), L switch. P2 (local 2-player): arrows, Shift sprint, 1 pass, 2 shoot, 3 switch.
`main.js` fixed-step loop: for every player => `match.setCommand(team,i, human or aiCommand)`, `match.step(dt)`, play sounds from `match.events`, render.
Camera: whole pitch scaled to fit, letterboxed. Draw: striped grass, lines, goals with nets, shadows, player circles with number + team colours + facing nose, ball, controlled-player ring, HUD (score, clock, power bar), goal banner "قووول!".
Must hold 60fps on a mid-range phone: no per-frame allocations in hot paths, one canvas, no images.

## Quality bar
Every owner adds a headless node test (`node test/<x>.test.mjs`, plain asserts, exit non-zero on failure). Code is ES modules, no deps. Comments short.
