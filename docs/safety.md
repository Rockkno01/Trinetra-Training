# Safety rules for a session

These apply to every session, including demos. One person is named as supervisor and does not wear a headset.

## Before

- No real firearm, ammunition, blade or energy device in the training area, for anyone, including the supervisor. Someone in a headset cannot tell what is real around them.
- Work under cover: a hall, tent or shade net. Meta says [under a minute of direct sunlight can permanently damage the lenses](https://www.meta.com/help/quest/254305933104071/), and advises against outdoor use.
- Mark numbered bays with the ground plan in the instructor console. The default is a 4 m bay with a 2 m gap. Clear the floor and draw the headset boundary inside the bay.
- One supervisor for every 8 bays is our starting assumption, not an official ratio. Follow local policy if it is stricter.
- Ask each person whether they are ill, tired, or have a history of seizures, and offer to sit out. Nobody has to give a reason.
- Tell trainees they will see people being shot at, without blood. Some will have lived through real incidents. Let anyone stop at any time.
- Clean the face pad and controllers between people.

## What the software enforces in the headset

| Situation | What happens |
| --- | --- |
| New wearer, or headset off for 20 seconds | The five-point briefing must be accepted again |
| Within 40 cm of the edge of the drawn floor | Warning on screen, sound and vibration |
| Headset lifted or system menu open | The drill freezes, then resumes after 3 seconds |
| 30 minutes of wear | No new drill until a break; ten minutes off clears it |
| Trainee presses "I feel unwell" | Training stops and the instructor sees the bay number. No start reaches that headset until the instructor clears it |
| Instructor presses "Cease fire" | Every run ends, including any still counting down |

The Quest's own boundary stays on and is the main protection. The edge warning here is an addition, not a replacement. Computer mode skips the briefing, because the player can see the room.

Two of these rest on the trainee's word: "I have had my break", and "I feel normal again" when no instructor is connected. The supervisor should check both.

## After

- Anyone dizzy sits down, and does not drive or handle a weapon until they feel normal.
- Keep at least 30 minutes between a headset session and any live-fire work. This is our own cautious figure.

## Limits of the training

Controllers do not have the weight, recoil or trigger of a firearm. Do not use a score here to authorise anyone to carry or use a weapon.

## Trainee data

Results stay on the field computer, in `.field/sessions.jsonl`. Voice commands only measure loudness inside the headset; no audio is recorded or sent. Use service numbers instead of names where you can, and delete results you no longer need.
