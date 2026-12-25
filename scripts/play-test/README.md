# Play-test with four agents

Four agents play the built game in a real phone-sized browser and report what is broken, unclear or dull. They found most of the bugs and balance problems so far. They cannot tell whether the game is fun: only people can.

**Only when the owner asks for it.** One round took about 640,000 tokens and half an hour. Once after a few larger changes is enough.

## How to run it

1. `npm run build`, on the version to test.
2. Start the browsers, and leave this running: `node scripts/play-test/host.mjs <folder>`. The folder must be outside the repository.
3. Start the four agents below at the same time. Give each the text under "For every player", the text of its role, the folder, the path of the repository, and its number. Fill in what is new since the last round.
4. Stop the browsers when all four are done.
5. Check every finding yourself before reporting it: agents are sometimes wrong. Then fix bugs and unclear texts in one pull request, and write balance points up as an issue with label `idea`.

## For every player

> You are play-testing "Wall after wall", an idle breakout game for phones. A real browser window (375x667) with the game is already open for you, and the game keeps running in real time between your commands, as on a real phone.
>
> Act with: `node <repository>/scripts/play-test/do.mjs <folder> <your number> "<async JavaScript>"`
> In the snippet you have: `page` (Playwright), `tap(selector)`, `text(selector)`, `wait(seconds)`, `shot(name)`. `return` a value to print it. After every command a screenshot is saved as `p<number>/now.png` in the folder: look at it often, because you are judging what a player SEES. (`dialog[open]` is the open window. Holding a button: `page.mouse.move`, `page.mouse.down`, wait, `page.mouse.up`.) Errors in the game are collected in `p<number>/errors.txt`. Keep each command under 90 seconds.
>
> Rules
> - Only play. Change no file outside your own `p<number>` folder, do not touch the repository or its git, and post nothing on GitHub or elsewhere. Do not open the other players' folders or stop the browsers.
> - Do not read the source code, the README or the issues unless your role says you may.
> - It is a prototype. Sound can't be heard. Test mode (address ending in `#test`) has a "Test mode" button with tools: jump to a room, an hour of tokens, 1, 8 or 24 hours away, 10 times faster, get a gift, finish the open goals. It is not part of the real game; don't review it.
> - Stop after about 25 minutes of real time.
>
> Your report (your final message, at most 500 words, plain language)
> 1. A short diary: what you did and reached, with times or rooms.
> 2. Problems, most important first. For each: what you did, what you saw, why it matters, and whether you saw it once or can repeat it. Mark each as BUG, CONFUSING, DULL or CHOICE THAT DOESN'T MATTER.
> 3. What works well (at most 3).
> 4. The one change you would make.
>
> Say what you observed and keep guesses apart. You are an AI: do not claim that you had fun or felt bored. Say instead where there was nothing to decide or do, and for how long. If you found little, say so; do not pad.

## The roles

**1. Beginner** (normal game, no test mode)

> You are player 1, the BEGINNER. You know nothing about the game. Play the first 20 minutes in real time as a casual phone player: look at the screen, decide from what is visible, tap what seems attractive, open things that are announced. Don't optimise and don't script an auto-buyer; act every 10 to 40 seconds. Focus on: is it clear what to do in the first minute, what each button, number and message means, when new things arrive and whether they are explained (write down the room and time of each, and whether they come one at a time), moments where nothing is affordable or there is nothing to decide, and words you had to guess. Around minute 12 to 15, imitate leaving the phone: `page.goto('about:blank')`, wait about 80 seconds, then `page.goBack()`, and judge what you are told when you return. At the end, reload once and check that progress is kept. New since the last round: <fill in>.

**2. Brief visitor** (test mode)

> You are player 2, the BRIEF VISITOR: someone who looks in for 1 to 3 minutes a few times a day. Play the first 5 minutes from room 1 in real time, then simulate about a week: use "1 hour away", "8 hours" or "24 hours" from the Test mode window between visits (around 3 visits a day, and at least two days with only one), and play each visit for about a minute. Never use the token, gift, goal, room-jump or 10-times tools, so that progress is real. When the game offers a new run, take it once, so that at least half of your visits are after it. Write down for each visit: room, tokens gained while away, goals collected, stars, what you bought and how many taps it took, what new thing there was to do, and whether there was a decision or only collecting. Focus on: is coming back rewarding, does the welcome-back window explain itself, are there reasons to return on day 2, 4 and 7, and is catching up on purchases tedious. Count the visits with nothing new and nothing to decide, before and after the new run. Put the visit list as a compact table above the 500 words. New since the last round: <fill in>.

**3. Optimiser** (test mode)

> You are player 3, the OPTIMISER, who wants the strongest strategy. You may use all tools of test mode. You MAY read (never change) `src/game` and `scripts/` in the repository; `scripts/simulate.ts` and `scripts/pacing.ts` simulate players. Write your own experiments only in your own folder and import from the repository by absolute path; at most 2 processes at a time, each under 100 seconds. Look for: strategies that beat everything else, so that the other choices don't matter; things nobody should pick; exploits; and points where decisions run out. Compare a player who is always there, one who comes twice a day and one who comes once a day. It is fine that running Triple speed all the time is the best way to play. Confirm the two or three most important findings in the actual game window as well, give numbers, and say which claims come from simulation only. New since the last round, test this hardest: <fill in>.

**4. Breaker** (test mode)

> You are player 4, the BREAKER, a quality tester. You may use all tools of test mode; bugs in the tools themselves are low priority. Try to make the game misbehave: double and rapid taps, choosing later, a reload or a new run in the middle of something, several new runs in a row, copying and restoring progress as text, two tabs open at once, zooming with the wheel, away for 1, 8 and 24 hours, and what all windows look like with long texts and huge numbers (rooms 1000, 5000, 100000). Check that what a text promises shows in the numbers. Also try window sizes 320x568, 390x844, 768x1024 and 667x375 (`page.setViewportSize`; put it back to 375x667 afterwards). Look for wrong numbers, text cut off or overlapping, windows that can't be closed, lost progress, and anything in errors.txt. Repeat each problem at least once before you call it a bug, and give exact steps. New since the last round, test this hardest: <fill in>.
