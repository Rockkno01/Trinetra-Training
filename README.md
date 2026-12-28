# Trinetra Training

VR training for police and defence that scores the decision to fire, not just the shot. It runs in the Meta Quest 3 browser, with nothing to install on the headset and no internet needed during training.

![Street drill](docs/img/street.webp)

This is a prototype for demonstration. It is a simulation only: it does not connect to, aim or control any real weapon. It has not been validated or certified for official training.

## Play it on a Quest 3

You need Node 20.19 or newer on your computer.

```bash
npm install
```

**With a USB cable (simplest for one headset).** Turn on Developer Mode for the headset in the Meta Horizon phone app, install Android platform-tools (`adb`), connect the cable and accept "Allow USB debugging" in the headset. Then run:

```bash
npm run usb
```

The page opens in the headset. Press **Enter VR**.

**Over Wi-Fi (one or many headsets).** Put the computer and headsets on the same router, then run:

```bash
npm run field
```

Open the printed `https://` address in each headset. The certificate is self-signed, so choose Advanced, then Proceed, once per headset. The same window shows the instructor address and PIN.

**Without a headset.** Run `npm run field`, open `https://localhost:8443` on the computer, accept the certificate, and choose **Play on this computer**.

**On the web.** Every change to `main` is published to GitHub Pages at `https://rockkno01.github.io/Trinetra-Training/`, once Pages is switched on: Settings, Pages, Source, **GitHub Actions**. Open the address in the Quest browser. Class sessions still need the field server.

## Drills

| Drill | What it trains |
| --- | --- |
| Range qualification | Twenty timed targets from 10 to 100 m |
| Street judgement | Twelve encounters. Some people are armed, some hold a phone or a tool |
| Compound clearance | Room to room, with hostages to protect |
| Reloads and stoppages | Ten targets with short magazines and four planned stoppages |

Anyone can turn out to be a threat or harmless, so trainees learn to read hands and behaviour, not appearance. Shooting an unarmed person, a colleague or someone who has surrendered fails the run, however good the shooting was. After each run the trainee stands over the scene and watches it back.

## Controls

| Action | Quest 3 | Computer |
| --- | --- | --- |
| Fire | Right trigger | Left mouse |
| Steady with two hands / sights | Left grip | Right mouse |
| Challenge ("Drop the weapon!") | Left trigger | Space |
| Reload | A, or B then a magazine from the belt | R |
| Close the bolt (realistic reloading) | A, or pull the bolt with the left grip | T |
| Change weapon | Right stick click | F |
| Move | Walk, or left stick | W A S D |
| End run or menu | Y | Q |

Left-handed users can swap hands in the menu.

## How bullets behave

Rounds take time to arrive, slow down and drop. Concrete, brick, plaster and earth stop them; wooden crates, drums and sheet metal hide you but do not always stop a round. A carbine round can pass through one person into the next, and that counts against the trainee. A shot is judged by what the person was doing when the trigger was pulled. Rounds that skip off a hard surface are shown and heard but never hurt anyone. The values are in `src/weapons/ballistics.js` and are tuned for training, not measured.

## Physics

Physics is by [Jolt](https://github.com/jrouwe/joltphysics), through its WebAssembly build [JoltPhysics.js](https://github.com/jrouwe/JoltPhysics.js) (`jolt-physics` on npm). `src/core/physics.js` sets it up; everything that falls, rolls or gets knocked over shares one world, so bodies, weapons and loose things push each other.

Casings, magazines and dropped weapons tumble and settle on whatever is under them. Tins, bottles, boxes and fruit fall over, roll or break when hit, and go back to their places for each run. People go down as jointed bodies (`src/subjects/ragdoll.js`): how they fall depends on where and from which side they were hit, and they come to rest on the real floor and against real walls. A hit knocks dust and threads out of the clothing and leaves a hole. There is no blood. Loose things are listed with `z.prop` in `src/world/layout.js`.

## Sound

Sounds are made in code when the game starts, except footsteps, which are recordings in `public/sounds`: [Fantozzi's footsteps](https://opengameart.org/content/fantozzis-footsteps-grasssand-stone) (CC0). `src/audio/steps.js` picks hard ground or earth, softens the sound, and times each foot by walking, running and crouching. The order to drop the weapon is a caption; the trainee is the one who shouts it.

## Recoil

Each shot makes the weapon jump, and leaves the muzzle a little higher than before. The hold brings it down again, so long bursts climb unless the trainee pulls down, fires fewer rounds or holds the weapon better:

| Hold | Carbine | Sidearm |
| --- | --- | --- |
| Worst | One hand | One hand |
| Better | Both hands, or the stock in the shoulder | Both hands |
| Best | Both hands and the stock in the shoulder | Both hands, arms out |

Crouching helps too. On a computer, the right mouse button gives the best hold and moving the mouse down takes the climb off. **Recoil** in the menu sets it to Light, Normal or Strong. The values are in `src/weapons/recoil.js`; they are tuned for training, not measured.

## Reloading

Choose it in the menu, or in the instructor console for a whole class.

- **Simple** (the default): A, or R on a computer, does everything. Spare magazines never run out.
- **Realistic**: B drops the magazine. Take a fresh one from the belt, seat it, and press A or pull the bolt if the bolt is back or the chamber is empty. Every magazine keeps its own rounds, spares are limited, and a dropped magazine can be picked up again.
- **Realistic, with jams**: about one round in thirty also causes a stoppage. A misfire or a stuck case clears by pulling the bolt. A double feed clears only with the magazine out.

At Recruit level the caption says what is wrong with the weapon. Reload and clearing times appear in the results. They affect the score only in the Reloads and stoppages drill, which always uses realistic reloading.

## Safety

The headset shows a briefing before anyone can train, warns at the edge of the floor, freezes when the headset comes off, and calls a break after 30 minutes. Read [docs/safety.md](docs/safety.md) before running a session. Do not use the headsets in direct sun.

## Check it

```bash
npm test
```

```bash
npm run build && npm run test:e2e
```

```bash
npm run test:load
```

The end-to-end tests need Playwright and use an emulated Quest 3. To use an installed browser instead of Playwright's own, set `BROWSER_CHANNEL` (for example `msedge`). `npm run test:load` simulates a class of headsets against the field server.

## Changing the scenery

Lighting is baked, so it costs the headset almost nothing. After editing `src/world/layout.js` or `src/world/mesher.js`, run:

```bash
npm run bake
```

Textures ship as KTX2, which stays compressed in the headset's memory. After changing a source texture or a person, convert it with `tools/build-ktx2.mjs` (its header says how).

## More

- [Safety rules for a session](docs/safety.md)
- [Startup case: what is proven, what is not, and the next steps](docs/startup-case.md)

People models and their movements are from the Microsoft Rocketbox library (MIT, see `public/models/LICENSE-rocketbox.md`). People move by the distance recorded in each clip (`src/subjects/motion.js`), so there are no walking speeds to tune; `node tools/build-humans.mjs <rocketbox checkout> clips` rebuilds the clips. Surfaces and the sky are photo scans from [Poly Haven](https://polyhaven.com) (CC0). Physics is by Jolt Physics, copyright Jorrit Rouwe (MIT, see `public/LICENSE-jolt.md`). Weapons, buildings and sounds are generated by code in this repository.

Five of the public (`man_e` to `man_h` and `woman_c`) wear gear made for this project in Blender: vests, backpacks, a face scarf, caps and glasses, cut to fit each body by `tools/build-gear.py`. `node tools/build-people.mjs <rocketbox checkout> <work folder>` makes them again, then run `tools/build-ktx2.mjs` on `<work folder>/out`. Everyone in `PUBLIC` can be given any role, armed or harmless, so clothing never tells a trainee who is a threat.
