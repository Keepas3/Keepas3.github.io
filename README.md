# My Hub

A personal home page, served at https://keepas3.github.io/. Sports is its first section; the
"Home ▾" menu in the top bar lists where it can go (the menu's groups are `MENU_GROUPS` in
`hub.js`), and the moon or sun button beside it switches between light and dark.

- **My teams.** Follow a team or two from each sport ("Pick teams"). Each gets a card with its
  record and standing, power rank and ratings, its rating through the season, the next game with
  the forecast win chance (or the live score once it starts), the last five results and the top
  of its injury report, with a link to the team's page on its sport's site. The choice is saved
  in the browser (`localStorage`), so it stays on that device and isn't sent anywhere.
- **Share.** "Share" gives a link such as `https://keepas3.github.io/?teams=nba-BOS,nfl-SEA`
  (copy it, or send it from a phone's share menu). Opening it in another browser follows the same
  teams there; if that browser already follows other teams, it asks whether to use the link's
  teams, add them, or keep its own. The link holds only the team list, and the page drops it from
  the address bar once read.
- **Today.** Every sport's games today with the forecast, live scores from ESPN while they're on,
  and your teams' games starred.
- **Menu and theme.** "Home ▾" in the top bar opens each sport's forecaster. The moon
  or sun button beside it switches between light and dark (it follows the system until you
  pick the other, and the choice is saved in this browser).
- **Around the leagues.** A card per forecaster: the top five power ratings, how the locked
  forecasts have done this season, links into the site, and its archive of past seasons.

Each forecaster stays its own repository, pipeline and site:

| Sport | Site | Repository |
|---|---|---|
| NBA | https://keepas3.github.io/NBA-Predictor/ | `Keepas3/NBA-Predictor` |
| NFL | https://keepas3.github.io/NFL-Predictor/ | `Keepas3/NFL-Predictor` |
| MLB | https://keepas3.github.io/MLB-Predictor/ | `Keepas3/MLB-Predictor` |

This page has no build step and no data of its own. `hub.js` reads the JSON each forecaster
publishes, so every forecaster must keep publishing these files in the same shape:

| File | Used for |
|---|---|
| `data/meta.json` | season, last update, the team list for the picker |
| `data/teams/{ABBR}.json` | a followed team's card (rank, rating, history, schedule, injuries) |
| `data/standings.json` | record and place (division or conference tables) |
| `data/ratings.json` | the top five |
| `data/track-record.json` | this season's graded forecasts |
| `data/days/{date}.json` | today's games |
| `data/seasons/index.json` | the archive menu |

GitHub Pages allows those reads from any page. Live scores come from ESPN's public scoreboard,
as on the forecasters.

## Adding a sport

1. Add it to `SPORTS` in `hub.js` (set `url` once its site is live; `espn` is its ESPN API path,
   such as `baseball/mlb`).
2. Add it to `SPORTS` in each forecaster's `web/src/sports.ts`, the sport switcher in their top bars.

## Testing locally

```powershell
python -m http.server 5176 --bind 127.0.0.1
```

Then open http://localhost:5176. To point a sport at a local dev server instead of its live
site, add it to the address: `http://localhost:5176/?nfl=http://localhost:5174/`.

## Publishing

1. Create a **public** repository named exactly `Keepas3.github.io`.
2. Push this folder to it.
3. *Settings → Pages → Build and deployment → Source: Deploy from a branch*, branch `main`, folder `/ (root)`.
