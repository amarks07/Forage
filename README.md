# forage

One shopping list for the whole household. forage runs on your own Home Assistant machine and uses Home Assistant's
Shopping list, so every phone and wall display shows the same items and voice assistants can add to it.

## Install

You need Home Assistant OS, because forage is a Home Assistant app (these used to be called add-ons).

[![Add this repository to Home Assistant](https://my.home-assistant.io/badges/supervisor_add_addon_repository.svg)](https://my.home-assistant.io/redirect/supervisor_add_addon_repository/?repository_url=https%3A%2F%2Fgithub.com%2Famarks07%2Fforage)

1. Press the button above. Or in Home Assistant, open Settings → Apps → Install app, then the menu → Repositories, and add
   `https://github.com/amarks07/forage`.
2. Find **forage** in the list and press **Install**, then **Start**. Turn on **Show in sidebar**.
3. Open forage. If Home Assistant doesn't have its Shopping list yet, press **Set it up for me**.

In [Haus Marks](https://github.com/amarks07/GlassHouseApp), pin it under Settings → Apps → Home Assistant panels.

To use another to-do list, change `list` on forage's Configuration tab.

## Update

Turn on **Auto update** in forage's Info tab, or press Update when Home Assistant offers it. Home Assistant only offers an
update when `version` in `forage/config.yaml` goes up, so raise it with every change.

## How it works

`forage/server.mjs` serves the page in `forage/www/` and follows the list over Home Assistant's WebSocket. It has no
dependencies. It only answers Home Assistant's own proxy, which checks that people are signed in, and it only touches the
one list it's set to.

## Test

`npm install`, `npx playwright install chromium`, then `npm test`. Home Assistant is a stand-in.
