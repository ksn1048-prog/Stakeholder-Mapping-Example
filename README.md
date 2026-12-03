# Stakeholder sandbox

A shared, interactive stakeholder map for policy engagement work. You can:

- **Map:** drag stakeholders on any two axes (power/interest by default, or anything you add, such as evidence appetite), colour them by any category and compare against an earlier version.
- **By group:** see stakeholders in columns by sector, stance or any other category, and drag between columns to reclassify.
- **List:** the underlying table, which stays in sync with the map. Import from Excel/CSV and export back to Excel, with one sheet per version.
- **Versions:** save dated snapshots and get an automatic analysis of what changed: late additions, stance changes, how well confidence flags predicted movement, and high-power placements with no evidence. That analysis is feedback on the mapping process itself.
- **Workshop:** print colour-coded cards and an A4 wall poster. After the session, photograph the wall and Claude reads the card positions back in as proposed moves.
- **Assistants:** Scout, Selector, Enhancer, Scraper, Updater and Red team. These are the agent-library functions built into the map. They suggest; nothing changes until someone accepts.

Everyone who opens the link sees the same map, and changes appear for others within a few seconds.

The sample project (wind turbine blade recycling) and all its stakeholders are fictional.

## Live workshop board (`/board`)

A second page on the same site. The facilitator creates a board and puts the big-screen view on a projector; people scan the QR code and post sticky notes from their phones without logging in. Then:

1. **Post notes:** notes appear on the big screen live.
2. **Sort into themes:** posting closes and the facilitator drags notes into theme columns.
3. **Vote:** everyone gets dots to spend on the notes that matter most.
4. **Results:** notes ranked by votes, ready to copy or download as a spreadsheet.

Pick an activity when you create a board (you can switch later):
- **Open question:** free sticky notes.
- **Hopes & fears:** each note is a hope or a fear, shown in two columns; tick notes off as addressed when you revisit them.
- **How might we…:** phones build each note as a "How might we…, so that…?" question.
- **Crazy 8s:** eight idea slots per person against a countdown timer.

Any activity can use the shared countdown timer, shown on the big screen and on every phone.

It uses the same database as the sandbox. Without one, it runs in demo mode and only syncs between tabs in one browser. Boards expire 30 days after their last change. Keep the facilitator link (with `k=` in it) private: it lets anyone run the board.

## Deploy on Vercel

1. In Vercel, choose **Add New → Project** and import this GitHub repo. No build settings are needed. Click **Deploy**.
2. **Shared data:** in the project, open **Storage**, create an **Upstash for Redis** database (the free plan is enough) and connect it to this project. Then **redeploy** (Deployments → ⋯ → Redeploy).
   Without this step the site still works, but each browser keeps its own copy. The title band says "Saved in this browser only".
3. **AI assistants (optional):** in **Settings → Environment Variables**, add `ANTHROPIC_API_KEY` with a key from console.anthropic.com, then redeploy. Without a key, the assistants and the photo step show clearly labelled example outputs.

Optional environment variables:

| Variable | Default | What it does |
|---|---|---|
| `AI_DAILY_LIMIT` | `150` | Maximum assistant calls per day across all visitors (needs the Redis database) |
| `ANTHROPIC_MODEL` | `claude-sonnet-5-5` | Model used for the assistants |

## Things to know

- **Anyone with the link can edit.** That's the point for a demo. If someone wipes the map, use **Undo**, restore a version on the Versions tab, or use **Reset to the sample project** at the bottom of the page.
- **Real stakeholder data:** stakeholder maps usually hold personal data and the team's judgements about named people. Check your organisation's data rules before putting real maps in a public deployment or sending them to an AI service.
- **Spreadsheets** are read in the browser. Scores on 1–5 or 1–10 scales are converted to 0–100.

## Files

- `index.html`, `styles.css`, `app.js`: the whole front end (no build step)
- `api/state.js`: shared map storage with conflict detection
- `api/ai.js`: the assistant prompts and the call to Claude (the API key never reaches the browser)
- `api/_redis.js`: a small Upstash REST client
