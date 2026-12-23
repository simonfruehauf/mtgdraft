# MTG Draft Simulator

Draft Magic cards against bots, open a sealed pool, or host a peer-to-peer draft.
The app runs in the browser using React, TypeScript and Vite. Card data and images
come from Scryfall. Booster contents and bot decisions are approximations.

## Local development

Use Node.js 22.12 or newer and npm.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite, including the /mtgdraft/ path.
An internet connection is needed for card data and online play.

## Multiplayer

Choose multiplayer, create a room and share the room ID. Guests choose
multiplayer and join with that ID. Use the same app version on every device.
The host generates packs and runs the draft. Keep the host tab open.

A guest who disconnects leaves the lobby or, after the draft starts, gives
their seat to a bot for the rest of the draft. If the host disconnects,
guests can view their confirmed picks. Refreshing the page loses live session
state. There is no host migration or automatic rejoin.

## Checks and deployment

- `npm test` runs the draft regression tests with tsx and Node's test runner.
- `npm run lint` checks the source with ESLint.
- `npm run build` type-checks and builds the site into dist/.
- `npm run preview` serves the production build locally.

The GitHub Pages workflow builds and deploys pushes to main. The Vite base
path is /mtgdraft/.

## Pack sources and controls

- Single set uses the set's booster options.
- Chaos draft opens one pack per sidebar row. Click a set again to add
  another copy. Drag rows or use the arrows to reorder packs. Remove a
  single row with ×. Mix all cards gives each row its own weight instead. Weights apply across all seats and rounds combined.
  Mixed draws allow replacement and use no rarity quotas. Enable the
  booster-only filter to exclude non-booster printings.
- Custom cube accepts plain text, one card per line, such as
  `4 Lightning Bolt` or `2 Counterspell (MH2) 267`. Names and printing
  identifiers go to Scryfall. The list is kept in session storage.
  Shuffle uses the listed quantities. Rarity slots deal exact counts per
  pack. Enabling repeats samples with replacement.
- Settings saves reveal speed and rarity labels locally. Space finishes an
  automatic reveal or flips one card in manual mode. The vertical slider
  resizes cards. Click the size number to restore the default.
- Click Mana curve or Colors to show a chart, and click again to hide it.
  Lands are excluded and multicolor cards count once for each color.

## Tabletop Simulator

Download TTS exports a saved object. On Windows, put the JSON in
`Documents/My Games/Tabletop Simulator/Saves/Saved Objects` and open
Objects → Saved Objects. Images load from Scryfall. Double-faced cards use
the front image and a shared card back, with a reverse image link in the
description when available.
