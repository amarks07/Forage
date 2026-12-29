# forage

One shopping list for the whole household. It runs inside [Haus Marks](https://github.com/amarks07/GlassHouseApp).
The list itself is Home Assistant's `todo.shopping_list`, so phones, wall displays and voice assistants all see the
same items. nibble, the recipes app, can add a recipe's ingredients to it.

`forage/` is the whole app: plain HTML, CSS and JavaScript, with no build step.

**It needs a Haus Marks version with `GlassHouse.subscribeTodo`**
([pull request 28](https://github.com/amarks07/GlassHouseApp/pull/28), newer than 2.3.3). On an older version the
app says that Haus Marks needs an update.

## Set up the list

1. **Home Assistant:** Settings → Devices & services → Add integration → **Shopping list**.
2. Copy the `forage/` folder to `/config/www/glass-apps/forage/`. If `www` is new, restart
   Home Assistant once.
3. **Haus Marks:** Settings → Apps → Add an app → From a link:
   `http://<your Home Assistant>:8123/local/glass-apps/forage/glasshouse-app.json`
4. Use it as a tab, or as a dashboard tile (edit a dashboard → Add widget → App widget).

## Let recipes add to it

[nibble](https://github.com/amarks07/nibble), the recipes app, runs on claude.ai, so it reaches Home Assistant through a Claude connector.

1. Expose the list: Settings → Voice assistants → Expose → **Shopping list**.
2. Add the **Model Context Protocol Server** integration. Home Assistant must be reachable from the internet over https.
3. In Claude: Settings → Connectors → Add custom connector. Name it exactly **Home Assistant**. For the URL, use
   `https://<your public address>/api/mcp/assist`. That address offers only what is exposed to voice assistants.
4. In a recipe, choose **Add to shopping list**. Claude may ask you to allow it.

See [Home Assistant's guide](https://www.home-assistant.io/integrations/mcp_server/) for steps 2 and 3.

## Work on it

`npm install`, `npx playwright install chromium`, then `npm test`. The test plays the part of Haus Marks and Home Assistant.
`glasshouse-sdk.js` is a copy of `public/glasshouse-sdk.js` in the Haus Marks repo; update it from there.
