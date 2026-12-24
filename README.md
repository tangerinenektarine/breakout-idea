# Wall after wall (working title)

A rough prototype of an endless idle breakout game for phones. Balls bounce around a room and break its walls. Behind every wall is a tougher one. Broken walls pay tokens, and tokens buy power, extra balls, speed, payout and a one-minute speed boost. Up to 8 hours away from the game are counted when you return.

Play: https://tangerinenektarine.github.io/breakout-idea/ (once GitHub Pages serves the `docs` folder of `main`)

Progress is stored only in the browser you play in. The menu can copy it as text and restore it, also on another device.

Add `#test` to the address for test mode: jump to a room, get tokens, skip hours or speed up time. It has its own save and never touches the real one.

## Working on it

Needs Node 22.18 or newer.

```
npm install
npm test         # rules, saving, time away, pacing
npm run pacing   # table of how fast a simple player progresses over a week
npm run build    # writes the whole game to docs/index.html
```

- `src/game/` holds the rules, with no drawing. All tuning numbers are in `balance.ts`; every token gained or spent goes through `tokens.ts`.
- `src/game/kinds.ts` holds the kinds of balls.
- `src/game/cheats.ts` holds the test mode shortcuts. Remove test mode before any app store release.
- `src/ui/` holds the drawing, buttons and page.
- `docs/index.html` is generated. Commit it after a build.
