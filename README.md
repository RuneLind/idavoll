# Idavoll

![Two tank armies fight between a lake and a cliff, with burning wrecks between them](docs/images/battle.jpg)

A real-time strategy game for the browser, in the spirit of Supreme Commander and Beyond All Reason: a metal and energy economy that flows, an army you command from orbit or from one tank's height, and a commander you must not lose. Either side can be played by you, by a scripted AI or by an LLM, and both you and an LLM can have up to three models as generals.

**Play it in the browser: https://runelind.github.io/idavoll/** (you against the script AI, or script against script; LLM players need the server below)

**Watch the film: https://www.youtube.com/watch?v=IQ09fm-ns0k** (a short movie made from the game)

## Run

You need [Bun](https://bun.sh). A match against the script AI needs nothing more; for LLM players and generals, see [below](#llm-players).

```sh
bun install
bun start        # http://localhost:4747
bun run dev      # the same with hot reload
```

To open it from another machine, name the host it is reached by:
`HOST=0.0.0.0 ALLOW_HOST=my-machine.example.ts.net bun start`. Anyone who can reach that address can start LLM matches on your account, fill your disk with recordings, and read those that are there.

`bun run build` writes the page without the server to `dist/`. GitHub Pages gets a new one on every push to `main` (`.github/workflows/pages.yml`).

### As a Mac app

```sh
bun run desktop  # makes desktop/out/Idavoll-darwin-arm64/Idavoll.app
```

Drag it to Applications, and start it with a double-click. It is the same game with its own server inside, so models work through the login of the `claude` command. The app looks for it in `~/.local/bin`, `~/.claude/local`, `~/.bun/bin`, `/opt/homebrew/bin` and `/usr/local/bin`; if yours is elsewhere, as with nvm, put a link to it in one of those. It needs neither a terminal nor Bun. Its recordings are in `~/Library/Application Support/Idavoll/recordings`, and its settings are its own. It can run beside `bun start`, as it uses port 4748. After a change to the game, make it again. The first time, about 120 MB of [Electron](https://www.electronjs.org) is downloaded. The app is made for the Mac that builds it: it is not signed, so another Mac would warn against it.

## The game

On the start screen you choose the map by its number, and how large it is. Large is one and a half times as long on each side as Normal, with more metal spots and longer ways between the bases. The same number gives another land on each size.

"Begin with" says what both sides have when the match starts: only the commander, or a small or a big economy too, already built. The small one is 3 extractors and 4 solar arrays, so that you can begin with a land factory. The big one is 6 extractors, 12 solar arrays and a level 2 land factory, so that you can make heavy units at once. Some of its extractors are far from home, on the nearest metal spots there are.

You start with one commander, the Jarl. It builds extractors on the metal spots, solar arrays for energy, and then factories. A finished land factory or air factory can be upgraded where it stands, and then makes heavier units, a finished extractor can be upgraded to mine twice the metal, a finished radar to reach much further, and a finished bastion to become [a Gungnir](#the-gungnir). The Jarl can be upgraded too: select it and press I. It goes on with its work meanwhile, and has almost twice the hit points when it is done. Builders you send to it help with what it is building, and with the upgrade while it builds nothing. The level 2 land factory also makes a heavy builder, the Sindre. Only a Sindre or an Eir, a giant from the Forge, can start a Forge, and only those two or an upgraded Jarl a bastion or a fusion plant. Another builder from the level 2 land factory, the Andvari, has a gun. Press H and click, and it holds the area around that place: it builds an extractor on every free metal spot, repairs them, puts up new ones for those that are destroyed, and shoots down those of the enemy to take the spot. It stays away from spots that an enemy tower you know of can hit. A factory takes orders while it is still being built, and begins on them once it stands. Everything you build draws metal and energy little by little while it is being built, so running out slows all of it down. Destroy the enemy's Jarl to win. Lose yours and the match is over.

![A base with solar arrays, extractors, two land factories and an air factory, while builders put up more](docs/images/base.jpg)

One zoom goes all the way from a single tank to the whole map, where units turn into symbols. This is the same moment four times:

| | |
|---|---|
| ![Four tanks close up](docs/images/zoom-1.jpg) | ![The fight they are in](docs/images/zoom-2.jpg) |
| ![The land around it, with symbols over the units](docs/images/zoom-3.jpg) | ![The whole map with both bases as symbols](docs/images/zoom-4.jpg) |

| Unit | |
|---|---|
| **Jarl** | the commander: builds, fights, and has a heavy overcharge shot |
| **High Jarl** | the Jarl after its upgrade: 8000 hit points where it had 4200, and it can start a bastion and a fusion plant. Lose it and the match is over, as before |
| **Brokk** | builds, repairs, helps factories and reclaims wrecks for metal. On patrol it repairs and reclaims what is within its reach along the way, as all builders do, but an Eir that patrols with an army only repairs |
| **Ratatosk** | very fast scout that sees far and hardly fights |
| **Ulv** | fast raider that hunts extractors and builders |
| **Huskarl** | battle tank, the front line |
| **Mjolnir** | artillery that outranges every tower but a Gungnir, but is fragile and cannot hit what is close |
| **Skjold** | mobile anti-air |
| **Vor** | radar on wheels that goes with an army. It shows what is around as dots, so that Mjolnirs can shoot at what nobody sees. It has no weapon, and keeps behind those it is sent with |
| **Berserk** | heavy tank, slow and tough, that breaks a line of Huskarls |
| **Ull** | long-range gun that kills Berserks from behind the line, but is fragile and slow to reload |
| **Sindre** | heavy builder that works three times as fast as a Brokk, can start a bastion and a fusion plant, and a Forge, which takes a Sindre or an Eir |
| **Andvari** | builder with a gun that keeps the extractors in an area going. Alone it beats three Ulvs, but loses to a Huskarl or a laser tower |
| **Heimdall** | heavy anti-air that lets an army live under bombers, also with fighters around them: one for every three or four aircraft |
| **Hugin** | fighter, only hits aircraft |
| **Valkyrie** | bomber, only hits the ground |
| **Munin** | heavy fighter that beats Hugins and lasts longer over missile towers |
| **Fafnir** | slow, heavy bomber that breaks buildings but does little to units |
| **Jotun** | an enormous, slow walker that breaks bases |
| **Fenrir** | a smaller, cheaper and faster giant on four legs. One beats Berserks of the same price, but Huskarls with Ulls behind them stop it |
| **Eir** | a giant on six legs with no weapon. It mends whoever is hurt near it by itself, the giants first, also on its way and under fire, and walks behind them when they attack. It builds all that a Sindre can, four times as fast, and [a Muspel](#the-muspel), which nobody else can start. In a few test matches against waves one of them was worth its price beside two to four Jotuns, and a second one was not |
| **Draugr** | a dead warrior with an axe, that nobody can make. It only comes in [waves](#hold-the-line), by the hundred |

![An Eir on six legs behind two Jotuns, mending the tanks in front of them while they shoot](docs/images/eir.jpg)

Land, units and sounds are all made in code. The game has no image, model or sound files.

### The Gungnir

![A Gungnir beside a bastion that is being upgraded to one](docs/images/gungnir.jpg)

Select a finished bastion and press D, and it becomes a Gungnir: one long gun that reaches 430, further than a Mjolnir. It is the only tower that can hit artillery before that can hit the base. The upgrade costs 620 metal and 6,000 energy and takes 50 seconds by itself, or 20 with a Sindre to help, and the bastion goes on shooting meanwhile.

- It sees 260, a little further than a bastion. To hit what is further away, it needs a radar, or units that see the target.
- It fires every fourth second, and cannot hit what is closer than 110. Keep bastions or laser towers around it.
- It hits only the ground.

### The Muspel

![A Muspel firing at a crowd of Draugrs, with an Eir beside it](docs/images/muspel.jpg)

One enormous gun for the end of a match. Only an Eir can start it: select her, press B and then T. It costs 3,600 metal and 36,000 energy, and takes her 48 seconds if you have 75 metal and 750 energy a second for it.

- One shot every five seconds does 3,000 damage to the unit it hits, and less to those around it, down to half of that 80 away. So it is for giants and crowds. To a building it does a third as much.
- It reaches 280, as far as a bastion and less far than a Mjolnir. Ten to twenty Mjolnirs with a Vor beat one. In a larger crowd those behind push the first ones too near, and one shot clears most of it, unless Huskarls go in front. Bombers beat it too. Keep missile towers and a Gungnir beside it.
- One Jotun beats one Muspel, but three Muspels beat two Jotuns, which cost about the same. In a test on 24 maps, two Muspels helped a base with giants in it against waves about as much as fifteen more bastions for the same metal.

## Hold the line

Choose "Hold the line" at the top of the start screen, and there is no enemy base. One side holds its base against waves instead, and the match is over when its commander falls. What counts is how many waves it held: a wave is held when the next one comes and the commander still lives.

![The start screen with "Hold the line" chosen, and the place that the waves come from on the map](docs/images/hold-menu.jpg)

- The first wave comes after three minutes, and then one every minute, also when the last one is not beaten.
- Each wave is worth more metal than the one before: 200 in the first, about 3,000 in the fifth and about 10,000 in the tenth. If you begin with an economy the first ones are bigger: 350 metal in the first with a small one and 1,200 with a big one. That fades out by wave 5.
- Up to wave 9, half the metal of a wave without aircraft is Draugrs. From wave 10 on it is half of what is left after the giants. When you begin with the commander only that is 3 in the first, 35 in the fourth and more than 100 in the eighth. For the same metal they beat laser towers and Ulvs, and lose to Huskarls and bastions. They leave no wrecks.
- At most 1,000 of them are on the map. When there is no room for a whole wave, it has fewer Draugrs and more of the heavier ones. If that is not enough, the cheapest stay away.
- Waves 5, 15, 25 and so on bring aircraft, for almost half their metal. No Draugrs come with them. From wave 10 on all the others bring giants, a few more as time goes: 1 Fenrir in wave 10, the first Jotun in wave 17, and 3 Fenrirs and 1 Jotun in wave 20.
- They come from one direction, or from two or three if you choose that. An orange triangle on the minimap shows where. On open land that is the corner farthest from you, and then the two others.
- A panel below the clock counts down to the next wave and says what it brings, so that you have a minute to build against it. It turns red for the last ten seconds.
- A closed ring of buildings does not keep them out: those who find no way in break one.
- You, the script or an LLM can hold the base, and your generals can help you.

![Two Fenrirs among burning buildings after wave 17 has come, and more than a hundred Draugrs with them](docs/images/hold-wave.jpg)

You also choose where your base lies. Three of the lands are made for this mode, with one way into the base for each direction that waves come from. Cliffs and water stop whoever walks, but no shots and no aircraft. Nine metal spots are behind the line, and the rest are outside, where you have to hold them.

| | Your base lies | |
|---|---|---|
| **Utgard** | in a corner, behind a mountain ridge | Further out is a second ridge with wide gaps, which you can try to hold first |
| **Bifrost** | in a corner, behind water | They come over land bridges |
| **Midgard** | in the middle, inside a ring of mountains | They come from all around, if you choose three directions |
| **Open land** | in a corner of an ordinary map | Nobody planned any ways in, and most of the metal is far away |

![Utgard, Bifrost and Midgard from above: the base in blue, the metal spots in yellow, and an orange triangle for each place that waves come from](docs/images/hold-lands.jpg)

The page keeps your best on each map, for each land, size, start and number of directions, also when you quit before the end. A script that plays at the level "normal" holds about 8 waves with a small economy on open land and about 13 on Utgard, and "hard" about 16 and 18.

## Tech tree

**U** in a match, or the button "Tech tree" there and on the start screen, shows what makes what in three levels, from the Jarl to the giants. Point at something to light up the way to it and read what that costs.

![The tech tree: level 1, 2 and 3 side by side, with the way from the Jarl to the Forge lit up](docs/images/tech-tree.png)

In a match it also has how many of each you have, and what you cannot make yet is pale. The match stands still meanwhile. When you look through the other side's eyes, it is about that side.

## Controls

| Touchpad | |
|---|---|
| Pinch | zoom at the cursor, from one tank to the whole map |
| Two-finger scroll | pan (can be set to zoom under Controls) |
| Space | overview, and back down to the cursor |
| Click, drag | select, box select. Rings show how far the selected units shoot (orange) and how far their radars reach (blue), for up to 40 units |
| Two-finger click | order: move, attack, repair, reclaim |
| Two-finger click and drag | draw the line the group forms up on |
| Shift | add to the selection, queue orders, and see the way the selected units will take |
| Y | always see that way without Shift, on and off: of all your units, or of those you select. It is remembered. "Show all plans" above the minimap does the same |
| F | full screen, on and off |
| Hold Command, and move | change the angle, when you watch or the match is over |

| iPad or another touch screen | |
|---|---|
| Tap your own unit | select it, and twice for all of that type in view |
| Tap anything else | order for the selected units: move, attack, reclaim, build an extractor |
| Drag | pan |
| Two fingers | zoom and pan |
| Hold, then drag | box select, or place a row of buildings |
| Hold a unit in a factory | take one off the queue |

Buttons at the right edge stand in for keys: the next idle builder, the whole army, Queue (as Shift) and Cancel or Deselect. To repair or guard a unit of your own, use the button first, as a tap alone selects it. The layout is made for a tablet. On a phone the panels cover most of the map.

A mouse wheel zooms. All keys are listed under **Controls** in the match, with the zoom speed, the sound volume and mute.

A unit selected alone has its orders listed in the panel, in their turn, such as "Build Solar array in F7". That goes for the units that your generals lead too, and for both sides when you watch. A long list scrolls. An enemy's orders are not listed while you play against it, unless you look through its eyes.

A factory has one place where its new units go: select it and two-finger click there. For a patrol, press **P** or the button "Patrol" and click a point, with Shift for several. New units then go round those points for as long as they live, or back and forth between the factory and the point if there is only one. P again adds more points, and a two-finger click gives the factory a single place to send them again. Units that it has already made keep the orders they have.

## Through the other side's eyes

"See the match as", above the minimap, or **V** shows the match as one side has it: its fog of war, metal and energy, warnings, and all it has on order. Buildings it has planned stand there see-through, with a number for their turn. Select some of its units to see only their orders. With an LLM you can also open the last report it got, word for word.

![A base seen through its own side's eyes: fog around it, and labels on what is planned next](docs/images/one-side.jpg)

It works for the script AI too, and in a match you play yourself, where it spoils the surprise. You cannot give orders until you go back to your own side.

## Watching a match

If no side is yours, you start with both sides in sight and no fog. **O**, or "Fog of war", lays the fog where neither side sees. Through one side's eyes you always have the fog of that side.

Hold **Command** (or **Ctrl**) and move the pointer to see the battle from another angle. Move to the side to go round what is in the middle of the picture, and up to come down to the ground, until you stand there with the tanks. From far away you do not get as low. Scroll meanwhile to get closer. The angle stays when you let go. **N** brings back the usual one, and so does the overview. Whoever plays always has the usual one, until the match is over.

**T**, or "Graphs", shows and hides four graphs of how each side has done since the start: metal and energy per second, what its army is worth, and what it has destroyed. Point at a graph to read the numbers of that moment. After a match you played yourself, you can have both too.

## LLM players

![Opus 5.6 against Sonnet 5.6, with the plans of both and graphs of how they do](docs/images/llm-match.jpg)

*Opus 5.6 (blue) against Sonnet 5.6 (orange), almost six minutes in. On the right is what each of them says and plans.*

Choose "An LLM" for a side, pick a model and how often it gets a report, and optionally tell it how to play. During the match you can write to it and look at its plans. "Stop the clock" pauses the match while it thinks.

The models are Opus 5.6, Sonnet 5.6, Haiku 5.5, Fable 5.2, Opus 5.5 and Opus 5. With reports "as soon as it has answered" a model gives more orders and uses more tokens. If the clock is stopped too, a second of the match goes by between reports.

The model gets a text report of what its side can see, fog of war included, and answers with a plan and orders as JSON. Those orders go through the same `sim.issue()` as mouse clicks, so it has no powers you lack. A bad order is refused, and the next report tells it why.

The server picks the connection:

1. `ANTHROPIC_API_KEY`, if set, uses the Claude API and is billed there.
2. Otherwise the logged-in `claude` command, which counts against that plan's usage. The price shown in the match is what the same tokens would cost on the API.

`LLM_PROVIDER=cli` or `LLM_PROVIDER=api` forces one. The `claude` command is started without `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN`, so it uses its own login even when you have set one. Another provider needs one function in `server/providers.ts`.

### A side that several models lead

An LLM can play a side in three ways:

- **One model alone** does everything. That is the usual way.
- **A model with generals**: choose a model for one, two or all of the three under "Its generals". They are the same three as [your own](#your-generals). The model on top gives them orders in words and can call them off, and it leads itself what has no general. With all three it gives no orders to units at all.
- **Three generals that agree**: choose "Nobody: three generals agree" as the model. Each decides for its own part, sees the plans of the others and asks them for what it needs. Tyr speaks for all of them, to the opponent or, when they [hold the line](#hold-the-line), to whoever watches.

A model with generals gets a report every 10 seconds unless you choose something else, also in a match without a browser. In test matches it gave fewer and better orders at that pace than at a quicker one, for half the price. "How it should play" goes to the one on top, or to all three when there is none. "Stop the clock" waits for all of them, and then their reports go out together.

The card at the right edge has all models of a side: what each is at, its plan, its orders in force, and what they say to each other. Against you it shows only what is said to you, and why a model does not answer, until you tick "Show its plans". The − at the top folds it.

Ten minutes cost about this much at API prices:

| Side | Price |
|---|---|
| Haiku 5.5 with three Haikus, or three Haikus that agree | $0.30 |
| Sonnet 5.6 with three Haikus | $0.75 |
| Opus 5.6 with three Haikus | $1.70 |
| Opus 5.6 alone | $2.20 |
| Three Sonnets that agree | $3 |
| Opus 5.6 with three Sonnets | $5 |

### Matches without a browser

```sh
bun scripts/llm-match.ts --a claude-opus-5-6 --b hard --seed 7 --minutes 15 -v
bun scripts/llm-match.ts --a claude-sonnet-5-6 --b claude-haiku-5-5 --gap 0
bun scripts/llm-match.ts --a claude-opus-5-6 --a-generals claude-haiku-5-5 --gap 10
bun scripts/llm-match.ts --a nobody --a-generals economy=claude-haiku-5-5,scouting=claude-haiku-5-5,war=claude-sonnet-5-6
bun scripts/llm-match.ts --size large
```

`--a-generals` and `--b-generals` take one model for all three generals, or a model for each one you want: `economy` is Njord, `scouting` Bragi and `war` Tyr. With all three the side itself can be `nobody`. `--gap` is the least number of game seconds between reports to the model of a side. Without it that is 5 for a model alone and 10 for one with generals. `--size large` plays on a large map. Without `--minutes` a match stops after 12 minutes, or after 25 on a large map. An answer counts from when it would have come, had the match gone on while the model was thinking, so a slow model pays for its time. At the end there is a line for each model with its turns, orders and price. The other options are at the top of the script.

## Your generals

Up to three Claude models can each lead a part of your side and take orders in plain words, in any language. An LLM that plays a side can [have them too](#a-side-that-several-models-lead). This needs the server and a way to a model, as [LLM players](#llm-players) do, so it is not on the public page. Choose a model for each under "You" before the match. What has no general is yours to lead.

| General | Leads |
| --- | --- |
| Njord, quartermaster | the builders, the extractors, the radars, the bastions, and the Jarl near home |
| Bragi, scout master | the scouts |
| Tyr, marshal | the fighting units and the factories |

Press **Enter** in the match, write "take the metal in the north" or "scout their base", and press Enter again. Click a name to choose whom you write to, or begin with it: "Tyr, hold here" or "Tyr is it safe at F7?". A sentence about a general, such as "Tyr needs two engineers", goes to the one you have chosen. "Here" is where your pointer is, or the middle of the view, and "these" is what you have selected. The match runs at a fifth of its speed while you write, unless you turn that off, and you can also write in a pause. A click on a place in what they say takes you there. When the match ends while you write, its last screen waits until you have left the field.

- An order stands in the list until the general says that it is done, or you call it off with ×. Each general keeps eight, and a ninth pushes out the oldest. A question is over when it has been answered.
- A unit that you give an order yourself is yours: its panel says "Follows you". The upgrade of the Jarl does not count: Njord goes on leading it. Builders and buildings go back to their general after ten seconds with nothing to do, the army and the scouts when you press "Give back".
- The Jarl stays within two sectors of home while Njord leads it. Take it further yourself, and it stays yours.
- They ask each other for what they need, and what is asked of a general you do not have is said to you.
- Each has as many turns as an LLM player. After the last one its units are yours, and an order that comes too late for it is not kept, which the panel says. "Stop the clock" does not wait for them.

The recording has all of it: each report and answer, what you wrote and how each order ended, what they said, and who gave each command.

## Recordings

Every match in the browser and every `scripts/llm-match.ts` match is recorded, in a folder of its own under `recordings/`, such as `2026-12-05_21-14-03_map7_opus-5-6_vs_script-hard`. On a large map the name says `map7-large`, and on a land made for waves `map7-utgard`. There is nothing to turn on. The recordings stay on the machine that runs the server, and are sent nowhere else. If you open the game from another machine, that is still where they end up. Once a match is over, its folder can be deleted.

- `log.jsonl.gz` is for reading: one JSON object per line, each with its tick. The first line has the version of the game, which is the commit, with `-dirty` when anything in the repository had been changed or a file the game is made from was not in git, or "unknown" (packages in `node_modules` are not looked at), the number and the size of the map, and all the numbers of every unit. A recording without a size is from a normal map. `outset` is what the sides began with, `bare`, `economy` or `big`, and without it they had only their commanders. `waves` is there when the first side held its base against waves, with the number of directions they came from and the name of the land, which is an open one without it, and then each `wave` line lists the units that came. Then come all orders and what became of them, the economy of both sides every second, what was built and lost and who did it, and what each side had found out. For an LLM it also has every report and every answer, word for word, with time, tokens and price. A log can hold several models on one side. Then `role` says which of them a line is about, also in the orders they gave. For a person it has what was selected, the camera and the pauses. `gzcat log.jsonl.gz | jq 'select(.e == "answer")'` shows the answers.
- `drawing.bin.gz` is for playing the match back later: where everything was and what it did, twice a second, and every shot. Nothing shows it yet.

To read them in the game, see [below](#reading-a-match-afterwards).

The files are gzipped when the match ends. One that was cut off can be read up to there. `scripts/llm-match.ts` also finishes its recording when you stop it with Ctrl-C or it gives up because one model has failed 13 turns. If it cannot save, the match goes on, and it says at the end whether the recording is whole. If the server is restarted during a match, the recording goes on in the same folder, and if its files are deleted, the page sends them again. The page keeps trying for ten minutes. The small file `.key` is how the server finds the folder again. A match takes a few hundred KB, and the server stops at 50 MB before gzipping. `RECORDINGS=some/folder` puts them somewhere else.

You can save the recording as a file yourself for as long as the server has not confirmed that it has all of it: with "Save recording" when the match ends, or "Save last match" in the menu, until the next match begins. On the public page there is no server, so that is the only way to keep a recording there.

## Reading a match afterwards

"Recordings" in the menu lists all recorded matches: who played, who won, how long it took and what the models cost. An open match has the price of each model. A match that is still being played, or was cut off, can be read as far as it goes. "Open a file" opens an `.idavoll` file, or a `.vigrid` one from before the game changed its name, also on the public page, and "Save as a file" makes one from a recording on the server.

Under the four graphs is the whole match in one line, with a mark for each loss and each refused order. Click on a mark to open that very order or unit: in its turn when Turns is open, and else in Orders or Units. Click beside the marks, or on a graph, to go to that moment. Below are four views:

- **Turns**, for LLM players: the report beside the answer, and what became of each order in it, with why. When the answer came too late to be used, it lists the orders that were never given. It has the time, tokens and price of each turn, the turns that failed, and what the model was told at the start, with its tokens and price in the whole match. You can list only the turns before which something was said to the model. In a recording with several models on a side, each turn says whose it is, who said what to it, and what became of the orders it got in words. The left and right arrow keys go to the turn before and the next.
- **Orders**: those of both sides in one list, whoever gave them, by side, by unit, and refused or not, and where several give orders on a side, also by who gave them. An order from a model leads to its turn, and back.
- **Units**: what was built, upgraded, lost and destroyed of each type, and what it was lost to. Choose a unit to read its story from first to last. What went down with its commander stands apart, as the last screen of a match does not count it as lost.
- **Economy**: how long each side was short of metal or energy, from when, and how slowly it built then; how much metal it gathered, and how long its store was full, so that metal was lost. Graphs show what was in store and the building speed. A table has both sides at the moment you have chosen: what was in store, came in and was wanted, and what they had built, lost and destroyed until then. The left and right arrow keys go five seconds back and on. It is worked out from one number a second, so a total can be some seconds off, up to about ten in a match of ten minutes, and a short spell between two of those numbers is missed: a side can have run short earlier than it says, now and then by minutes, or built more slowly.

Esc goes back. Only the game's own page can read recordings from the server.

## Filming a battle

`bun film/film.ts` makes a film of a minute and a half, with the game's own graphics, and with sound and music that are computed in code. It needs a Mac with an Apple chip, [ffmpeg](https://ffmpeg.org) and the Chromium that Playwright keeps, or another one in `CHROME`. Everything goes into `films/`, which is not in git. Run only one at a time. `--draft` makes the same film, small and quick.

The battle is set up for it: both bases stand, both armies are drawn up, orders are given at fixed times, and nobody runs out of metal or energy. So it goes the same way every time, and a shot can be filmed again until it is right. The game's own rules decide the fighting, but the script helps in some places: some units cannot die before their time, and some explosions are larger than in a match or come later. `film/war.ts` has the armies and their orders, and `film/shots.ts` has the shots: where the camera is, for how long, and how fast time goes.

```sh
bun film/film.ts --look fall     # a few pictures of one shot, to see what a change does
bun film/film.ts fall --join     # films that shot again, and puts the film together with it and the others from before
bun film/sound.ts                # only sound and music, to hear what a change to them does
bun film/film.ts --pictures      # large pictures with the game's name on them, to show the film with
```

## Code

| | |
|---|---|
| `src/sim/` | the game itself, with the waves in `waves.ts` and the lands made for them in `lands.ts`: no browser, no clock, no `Math.random`. The same seed and orders give the same match |
| `src/ai/` | the scripted opponent |
| `src/llm/` | report, brief, reply format and order translation for LLM players and generals |
| `src/record/` | writes a match down, and reads it again. The log is described in `log.ts`, the drawing in `drawing.ts`, and `story.ts` turns a log into turns, orders, units and totals |
| `src/audio/` | the sounds, computed in code; what is heard, how loud and from which side |
| `src/render/` | three.js: terrain, instanced models, strategic icons, particles, camera |
| `src/input/`, `src/ui/` | touchpad, mouse, fingers and keyboard; panels, minimap, graphs, the tech tree and the pages of recorded matches |
| `server/` | serves the page and holds the LLM sessions |
| `desktop/` | the Mac app: a window from Electron around the packed server |
| `film/` | films a battle that is set up for it, and makes its sound and music |

`bun test` and `bun run typecheck` check it. Unit and building numbers are in `src/sim/defs.ts`. After a change to them, run `bun scripts/fights.ts`: armies of equal price fight it out, and it fails if a unit no longer beats what it is meant to beat. After a change to the match itself or to the recorder, run `bun scripts/check-recording.ts`: it plays 20 maps and checks that a recording leaves the match as it was, gives the same match again, and holds all that happened and all that is drawn. `--size large` plays them on large maps, `--outset economy` with a small economy from the start, and `--waves 1` against waves from one corner.
