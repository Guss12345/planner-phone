# Personal Planner on iPhone

A web app you add to your iPhone's home screen. It opens full screen like an app and works with the
same OneDrive files as the PC planner (OneDrive\PersonalPlanner), so the phone and the PC always show the same
data. It's free: no App Store, no Apple developer account.

What it does:
- **Today**: today's events and public holidays, what's left of today's plan, today's calories, and the next 30 days.
- **Calendar**: month view; tap a day to see it; add, edit or delete events (types, all-day and multi-day, yearly repeats, the PC bell).
- **Food**: each day's meals with totals against your goals; add from your saved foods (most-used first), or something new; remove an item. Also Recipes (search, read, send ingredients to the list) and the Shopping list (add, tick, clear).
- **Plans**: any day's running order: add, edit or remove blocks, apply a template, clear a day.
- **More**: Finances (budget per category, spent, left to assign, add a spend), Spiritual (journal, gratitude, prayer, dreams, the life review), Health (energy, symptoms, water and activity, alcohol, meds due today, records), Travel (trips, itinerary and packing ticks), Projects (boards, add a task, move it), Recipes, Shopping list and Alarms (set alarms the PC rings).

It follows the phone's light or dark setting and text size. Pull down on any page to reload from OneDrive. Health (about 1 MB) is only downloaded when you open it.

Saving is safe: if the PC changed the same file a moment earlier, the phone re-reads it and applies your change on top,
so nothing is overwritten. The PC app picks up the phone's changes within a few seconds of OneDrive syncing.

## One-time setup (about 5 minutes)

### 1. Register the app with Microsoft (free)
This lets the app sign in to your OneDrive. Only you can do this step.

1. Go to https://entra.microsoft.com and sign in with the Microsoft account your OneDrive uses
   (if it asks, create the free directory it offers).
2. **Applications > App registrations > New registration**.
   - Name: `Personal Planner`
   - Supported account types: **Personal Microsoft accounts only**
   - Redirect URI: platform **Single-page application (SPA)**, URL: the app's web address (see step 2), ending in `/`
3. Click **Register**, then copy the **Application (client) ID**.
4. **API permissions**: check `Microsoft Graph > User.Read` is there, then **Add a permission > Microsoft Graph >
   Delegated > Files.ReadWrite > Add**.

Put the client ID in `config.js` (`clientId: "..."`).

### 2. Host it (free)
The app is just these files; any free static host works. It must be served over https at a fixed address,
and that address must match the redirect URI from step 1.

### 3. Add it to your iPhone
1. Open the address in **Safari**.
2. Tap **Sign in** and sign in with the same Microsoft account. Allow access to your files.
3. Tap the **Share** button, then **Add to Home Screen**.

## Notes
- You need internet to save. Without it, the app shows the last copy it loaded.
- Alarms and the TV pop-ups still come from the PC planner, which needs to be running.
- Microsoft's sign-in library (`lib/msal-browser.min.js`, v4.30.0, MIT licence) is included so the app doesn't depend on another site.
