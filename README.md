# Wall after wall (working title)

A rough prototype of an endless idle breakout game for phones. Balls bounce around a room and break its walls. Behind every wall is a tougher one. Walls pay tokens while they wear down and when they break, and tokens buy power, extra balls, speed, payout and a one-minute speed boost. Every 25th level of payout doubles it. Once speed and extra balls are at their maximum, two others take their place: harder hits while the speed boost runs, and more tokens for time away. Up to 8 hours away from the game are counted when you return. New kinds of balls unlock along the way: heavy balls, collectors, and splitters, which become two for a few seconds when a wall breaks. Milestone rooms give points for a small talent tree. You keep two setups, one for playing and one for when the game is closed, each with its own mix of balls and its own talents, and all your points count in both. At the end of each branch, a team talent lets a few balls of one kind help another. After room 200, each kind of ball gets levels of its own, with a jump at every 25th, and a second kind catches up cheaply. After room 100, some stretches of rooms have steel walls, which only heavy balls hurt fully, unless you buy a steel breaker for that stretch, or one for two stretches with a star. Clearing a stretch for the first time gives a star, a rare token that buys a head start: a steel breaker, tokens, a golden rush in which all walls of 50 rooms are golden, a vault, one tough room with a prize that is larger if you clear it in time, a longer time away, one more boost for this run or another choice of boost, other goals or a fourth goal that gives double. Stars also buy looks, trails for the balls and colours for the room, which stay but change no rules. After room 150, one wall in every 10 rooms is golden and pays 10 times as much. About once an hour of play, a gift appears in the room, and sometimes one is waiting after time away. Heavy balls bring more of them for the rooms they clear while you are away, and collectors bring the most tokens. After room 300 walls get tougher faster than you do, and you can start a new run. The game says when rooms have become slow and it is worth it: back to room 1, with a permanent bonus on all tokens earned and on how hard all balls hit, and four goals for that run with a star for the last. After the first one you can start over whenever you want, once you cleared 300 rooms in the run, but a run that ends before your old record gives only a third of the keystones and no bigger bonus. Each of those four also lets you choose one of two boosts that last for the run, and later every 100 rooms past the old record do. Three small goals are always open: each gives 1% more tokens for good, and later ones give tokens. Other goals bought with a star give double. The sounds are calculated in code, so there are no recordings; the menu turns them off. Every new run also gives keystones for how far it got, which buy lasting help in the workshop: stars are for help right now, keystones for every run.

Play: https://tangerinenektarine.github.io/breakout-idea/ (once GitHub Pages serves the `docs` folder of `main`)

Progress is stored only in the browser you play in. The menu can copy it as text and restore it, also on another device.

Add `#test` to the address for test mode: jump to a room, get tokens, skip hours or speed up time. It has its own save and never touches the real one.

## Working on it

Needs Node 22.18 or newer.

```
npm install
npm test         # rules, saving, time away, pacing
npm run test:screen  # plays the built game in a phone-sized browser; run the build first
npm run pacing   # table of how fast a simple player progresses over a week, and with new runs (takes a few minutes; add `-- pace`, `-- mixes`, `-- talents` or `-- runs` for one part)
npm run simulate -- game 2 normal twice 96  # compares ways to play; its first lines explain what it can do
npm run build    # writes the whole game to docs/index.html
```

- `src/game/` holds the rules, with no drawing. All tuning numbers are in `balance.ts`; every token gained or spent goes through `tokens.ts`.
- `src/game/kinds.ts` holds the kinds of balls.
- `src/game/news.ts` says which "New:" button is in the room.
- `src/game/guide.ts` says when it is time for a new run.
- `src/game/runs.ts` holds New run, and `src/game/perks.ts` the boosts that last for one run.
- `src/game/workshop.ts` holds the keystones that every new run gives, and the workshop to spend them in.
- `src/game/golden.ts` says which walls are golden.
- `src/game/goals.ts` holds the goals. Their names are in saved games, so add new ones rather than change them.
- `src/game/cheats.ts` holds the test mode shortcuts. Remove test mode before any app store release.
- `src/ui/` holds the drawing, buttons and page. `main.ts` starts and runs the game, `session.ts` holds the game being played, `hud.ts` draws the numbers and shop, and each window has its own file.
- GitHub runs all tests on every pull request, and checks that `docs/index.html` matches the code. The screen tests need a browser: `npx playwright install chromium`. After changing a window, also run them with a wide font: `WIDE=1 npm run test:screen`.
- `scripts/play-test/` explains how four agents play-test the game.
- `docs/index.html` is generated. Commit it after a build.
