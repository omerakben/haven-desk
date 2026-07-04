# Haven Desk early-access setup package

This folder contains pilot-friendly launchers for handpicked early-access users.

## Hosted one-line setup

After the GitHub Pages site is published from `omerakben/haven-desk`, approved macOS pilots can run:

```bash
curl -fsSL https://omerakben.github.io/haven-desk/install.sh | bash
```

Approved Windows pilots can run this in PowerShell:

```powershell
irm https://omerakben.github.io/haven-desk/install.ps1 | iex
```

These commands download or update the repo into `~/HavenDesk`, run the same setup/start scripts,
and open `http://localhost:4141`.

## macOS

Double-click:

```text
Haven Desk Setup.command
```

If macOS blocks the file because it was downloaded from the internet, right-click it, choose Open, and confirm. If the file is not executable, run this once in Terminal from the repo root:

```bash
chmod +x "release/early-access/Haven Desk Setup.command"
```

### Signed installer (macOS)

A signed, notarized `HavenDeskSetup.dmg` (built by `release/macos/build-dmg.sh`) is the smoother path once a release exists: it opens with a normal double-click, no right-click-to-open dance, because it is signed with a Developer ID certificate and notarized by Apple. The dmg needs nothing but itself. Double-click `Haven Desk Setup.app` (straight from the mounted dmg, or after dragging it anywhere, such as Applications) and it downloads Haven Desk into `~/HavenDesk` — the same bootstrap as the hosted one-liner above — then runs setup in a visible Terminal window. If the app instead sits inside a repo checkout (this folder, next to `Haven Desk Setup.command`), it uses that checkout directly. The first launch shows a one-time "wants to control Terminal" permission prompt; that is expected.

The dmg is not distributed yet (no release has been cut), so `Haven Desk Setup.command` above remains the way to run setup today. The `.command` file also stays as the contributor path going forward — it needs no certificate and no build step.

## Windows

Double-click:

```text
Haven Desk Setup.cmd
```

The command wrapper runs `HavenDeskSetup.ps1` with a one-time execution-policy bypass for this script only.

## What the launcher does

1. Runs the existing Haven Desk setup command.
2. Starts the local stack.
3. Opens `http://localhost:4141`.

It does not create an online account, send email, process payments, or upload business data. It only starts the local app.
