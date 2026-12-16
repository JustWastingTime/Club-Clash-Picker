# Club Clash Picker

A roster coordinator for umamusume club clash tournaments. Lay out your team's lanes and
slots, have everyone claim the uma they're running, and share the whole board as a single
link. No sign-in — it's a static site on GitHub Pages, with optional live editing through a
free Supabase project.

## What it does

- **Lane/slot grid.** Default layout is the common Sprint / Mile / Medium / Long / Dirt
  split with 3 players each, but lanes can be renamed, added, removed, and resized for
  9-, 12-, or any-player formats.
- **Unique-uma locking.** When a player locks in a pick, that uma is greyed out for
  everyone else. Alternate outfits count as the same character by default, since that's
  the usual tournament rule — switch to per-outfit or turn locking off entirely.
- **"I may run this" picks.** Add several umas to one slot to signal you haven't decided.
  Tentative picks never block anyone; if two players list the same uma as a maybe, both
  slots flag it as contested so you can sort it out.
- **Multiple teams.** Add a Team 2 (up to four teams) below the first board. Each team
  follows the same unique-uma rule, but uniques are counted per team, so Team 2 can run the
  same umas as Team 1.
- **Multi-round tourneys.** Add rounds (Round 1, Round 2, ...) as tabs above the board. Each
  round has its own line-up and picks, so players can move groups and pick a different uma
  each round. A new round copies the last round's groups and players with no picks, and each
  card shows what that player ran last round. **All rounds** lists every player's picks
  across the whole tourney. Turn on **Lock umas between rounds** (Settings) for formats where
  an uma a team used once is gone for the rest of the tourney.
- **Tourney formats.** Settings → Start from a format sets up the board for Bunny (1 round,
  5 categories × 3), ULC (3 rounds, 5 × 3), Unstable (1 round, 3 categories × 5) or Nuzlocke
  (3 rounds, 5 × 3, umas locked between rounds).
- **Drag to swap.** Grab a card by its number to swap that player (picks and note
  included) with any other slot, across groups and teams. Works with touch too.
- **Player notes.** Each slot has an optional note for this clash; notes travel in share links.
- **Club roster.** A list of everyone in the club, kept on this device between clashes:
  which categories they like, the umas they run, and notes. Names autocomplete on the
  board, slots show the player's preferences, and their umas are listed first in the picker.
  Share it live with other officers, or export/import it as JSON.
- **Live uma list.** Characters are read from the TazunaBot catalog at runtime, so new
  releases show up without any change to this site.
- **Share links.** The entire board is compressed into the URL, so sharing is copy-paste.
- **Live boards (optional).** Turn a board into a live room and several officers can edit it
  at once, with changes showing up for everyone straight away. The club roster can be shared
  live the same way. Needs a free Supabase project; see [Live sync](#live-sync).

## Sharing model

Clicking **Copy share link** encodes the board into the URL hash. Anyone opening that link
sees the board exactly as it was; their own edits stay local until they share a link back.
It's a snapshot, not a live document — the person maintaining the board is usually the one
re-sharing after updates.

When live sync is set up, **Share link → Start live board** gives a live link instead
(`#room=<id>`). Everyone who opens it edits the same board, and the club roster is shared
along with it: each live board remembers its club roster room, so anyone who opens the board
is connected to the same roster (the first time, they can add their own list to it). Snapshot links keep working
alongside it, and every device still keeps its own copy, so the board survives going
offline: edits made offline are sent when the connection comes back.

## Live sync

Live sync uses a Supabase project (the free plan is plenty for a club). It is optional: if
the build has no Supabase settings, the live buttons don't appear.

1. In Supabase, create a new project (any name and region; keep the database password
   somewhere safe, the app doesn't need it).
2. Open **SQL Editor → New query**, paste all of [`supabase/setup.sql`](supabase/setup.sql),
   and click **Run**. It creates the tables, access rules and functions, and turns on
   realtime for edits. It's safe to run again.
3. From **Project Settings**, copy the **Project URL** (Data API section) and the
   **Publishable key** (API Keys section; the legacy `anon` `public` key works too). Both are
   meant to be public, they end up in the site's JavaScript.
4. In GitHub, **Settings → Secrets and variables → Actions → New repository secret**, add
   `SUPABASE_URL` and `SUPABASE_ANON_KEY` with those values, then re-run the deploy workflow
   (or push to `main`).

For local development, copy `.env.example` to `.env.local` and fill in the same two values.

**How it works.** Each live board or club roster is a room. Every edit is appended to the
room's log with the next sequence number, and every open copy applies the edits in that
order, so all copies end up identical; your own edits show instantly and are confirmed when
they come back. A snapshot of the room is saved every 25 edits so newcomers load quickly.
Code is in `src/sync/live/`.

**Access.** There is no sign-in: anyone with a room's link can view and edit it. Room ids are
random UUIDs, so links can't be guessed, but treat a live link like the board itself. Edits
can only be appended through the database functions; nobody can delete a room's history
from the site.

**Free plan note.** Supabase pauses free projects after a week with no activity. The site
keeps working locally while paused; restore the project from the Supabase dashboard to bring
live sync back.

## Development

```bash
npm install
npm run dev
```

`npm run build` produces `dist/`. The GitHub Pages base path is set from the repo name by
the deploy workflow; for a custom domain, set `BASE_PATH=/` when building.

`npm run sync-catalog` refreshes `public/character.json`, the offline fallback used only
when the live catalog can't be fetched.

## Deployment

Push to `main` and the workflow in `.github/workflows/deploy.yml` builds and publishes to
GitHub Pages. Enable Pages for the repo with source set to **GitHub Actions** first.

## Data source

Character data comes from
[TazunaDiscordBot's `character.json`](https://raw.githubusercontent.com/JustWastingTime/TazunaDiscordBot/heads/main/assets/character.json).
Portraits are hotlinked from GameTora.
