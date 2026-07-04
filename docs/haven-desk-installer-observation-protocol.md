# Haven Desk installer observation protocol

A one-page recipe for watching 2-3 non-technical users try the signed macOS installer, unassisted. The goal is to find where a real person gets stuck — not to confirm the installer works (the notarization pipeline already proves that).

## Before you start

- A Mac that has never had this project on it. A guest account or a spare machine both work; do not use your own dev machine (too much pre-installed context: Docker, Ollama, Homebrew, etc.).
- Screen recording on, with the participant's consent, from before they see any instructions to after they see the app running (or give up). QuickTime Player's "New Screen Recording" is enough.
- The signed `HavenDeskSetup.dmg` on a USB stick, or a download link, so the participant can get it onto that machine themselves. Watch how they get it there too — that step is part of the test. The dmg is the only thing they get: the installer app downloads Haven Desk into `~/HavenDesk` by itself.
- A timer, and this document, for the observer. Do not have the participant read this document.

## The task script (read aloud, once, at the start)

> "Here's a laptop and a USB stick with a file called HavenDeskSetup.dmg. Your goal is to install Haven Desk and get it to answer one question — anything you want to ask it. Talk out loud about what you're doing and thinking as you go. I'm here, but I won't help unless you tell me you're stuck and want to stop."

Do not explain what a dmg is, what a signed app is, what Terminal is, or where to put the file. That is exactly what the test is measuring.

## What NOT to do

- Do not help, hint, or narrate what the "right" next step is — even if they hover over the correct thing and hesitate.
- Do not answer clarifying questions with real answers. If they ask "am I supposed to do X?", say "whatever you'd normally do" and stay quiet.
- Do not intervene on the Gatekeeper/Terminal-automation permission prompts unless the participant is completely stuck and asks to stop. Watching whether they read the prompt, dismiss it, or freeze is the point.
- Only step in when the participant explicitly says they want to stop or asks you to take over. Record that moment as the end of the trial, not a pause.
- Do not fix anything on the machine between trials beyond a clean re-image or fresh guest account — a "helped" second run is not a fresh data point.

## Stall checklist (fill in live, during the session)

For each of these, note the timestamp, what they clicked or typed, and what they said out loud (or their visible reaction if silent):

- [ ] Getting the dmg onto the machine and opening it
- [ ] Seeing the mounted volume / finding the app inside it
- [ ] Double-clicking the app for the first time (from the mounted dmg, or after dragging it somewhere)
- [ ] The "wants to control Terminal" permission prompt
- [ ] Terminal opening and showing setup progress
- [ ] The download step (the app fetches Haven Desk into `~/HavenDesk` — note if they think it's frozen)
- [ ] A macOS "developer tools" install dialog, if git isn't on the machine — the setup does not resume by itself after that install finishes, so the participant lands back in a dead Terminal window and has to re-launch the app; watch for this exact shape
- [ ] Ollama / Docker prerequisite installs, if triggered (these take real time — note if the participant thinks it's frozen)
- [ ] The browser opening to the running app
- [ ] Typing a question and getting an answer
- [ ] Any moment they said "I think it's broken" or "I don't know what to do now," even if they kept going

Record the exact wording of anything they say that sounds like frustration, confusion, or a wrong guess about what a control does — these quotes are more useful than a checkmark.

## Timing

Start the timer the moment you finish reading the task script. Stop it at first success (a real answer appears in the app) or at the moment the participant asks to stop. Record both:

- **Time to first success** (or "gave up," with elapsed time)
- **Time to first stall** (the first moment of visible hesitation lasting more than ~10 seconds)

## Results table template

Fill in one row per participant, right after their session (details fade fast):

| Participant | Machine setup | Time to first stall | Where they stalled | Time to first success / gave up | Quotes | Would they do this again unprompted? |
|---|---|---|---|---|---|---|
| P1 | | | | | | |
| P2 | | | | | | |
| P3 | | | | | | |

After 2-3 sessions, look for the same stall point repeating — that is the one to fix first. A single participant's confusion is a data point; two participants stalling at the same step is a finding.
