# 💰 LIBERTY FINANCE

**Wealth Management System**: track, manage and forecast your entire financial life from one place, on your phone, tablet and computer.

[![Open WebApp](https://img.shields.io/badge/Open_WebApp-Liberty_Finance-brightgreen.svg)](https://libertyfinance.ch/)

[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![HTML5](https://img.shields.io/badge/HTML-5-orange.svg)](https://developer.mozilla.org/en-US/docs/Web/HTML)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES2020+-yellow.svg)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)

Liberty Finance is **Max** (v2): you sign in, and your data is online, on all your devices. This repository is the website, plain static files on GitHub Pages. The data is kept by the [LibertyFinance API](https://github.com/barretobit/LibertyFinanceApi), market data comes from Randata.

## ✨ What it does

- **Profiles**: up to 10 per login, each with its own main currency
- **Dashboard**: net worth, liquid net worth, cash flow and return of a period, each portfolio and investment account, the months and years, surplus and saved, goals and a 12-month forecast; you pick the cards and their order
- **Portfolios**: accounts, transactions, shares, precious metals, homes with their mortgage, cars and other things you own
- **Incomes, expenses, goals and debts** of a profile
- **Wall Street**: indexes, funds, stocks, commodities, crypto and currencies
- **VAULTY**: a game about living and investing in another city, with pretend money, fully apart from your profiles
- **Settings**: looks, text, numbers and layout, saved in your login; export everything as CSV files; delete everything
- **Installs as an app** on a phone or tablet, from the sign in page (Android: **Install app**; iPhone: **Share**, then **Add to Home Screen**)

What changed in each version is in [version.txt](version.txt).

## 🔒 Your data

- Your data is in the database of the LibertyFinance API, not on your device. You need a connection to see it; without one, only the pages open.
- Passwords are stored as hashes. Every request goes over HTTPS.
- The landing page counts its visits with [GoatCounter](https://www.goatcounter.com), without cookies. No other page loads it.
- **Settings, Your data** exports everything in all profiles, or deletes your login with all of it, for good.

## 🗄️ Luc, the first version

Luc (v1) keeps its data in JSON files on your own computer, without an account. It is in [luc/](luc/README.md), shares no file and no data with Max, and gets no new features. No page links to it; it opens at <https://libertyfinance.ch/luc/>.

## 🚀 Working on it

```
node server.js              # the site at http://localhost:8765, with the live API
node tests/run.js           # the tests of Max
node luc/tests/run.js       # the tests of Luc
```

HTML, CSS and JavaScript without a framework, a build step or a package to install. With every release, write the version into `version.txt` and raise `CACHE` in `sw.js`.

## 📁 Repository Layout

```
LibertyFinance/
├── index.html          # landing page: what Liberty Finance is, in short (signed in, or in the installed app: goes to sign-in.html)
├── sign-in.html        # sign in / create account on the LibertyFinance API (signed in: goes to home.html)
├── disclaimer.html     # not advice, no guarantee, liability; creating an account accepts it (raise its date after a change)
├── privacy.html        # privacy policy, and the cookie policy (#cookies); change it when something new is stored or sent to another service
├── terms.html          # terms & conditions; creating an account accepts them (raise their date after a change)
├── home.html           # first page after sign in: greeting, profiles (tap one to open its dashboard), account
├── dashboard.html      # one profile: net worth with its chart, a period, portfolios, investments performance and more, in the order picked in the settings
├── incomes.html        # incomes of one profile, a year at a time
├── expenses.html       # planned expenses of one profile, a year at a time
├── portfolios.html     # portfolios of one profile: the total, a row each, one portfolio's chart, allocation, accounts and holdings; add, change and delete portfolios and accounts
├── goals.html          # savings goals of one profile, funded from its accounts in priority order; add, change, reorder and delete goals
├── debts.html          # debts of one profile: what is owed each way, with totals; add, change and delete debts
├── settings.html       # settings: the look, reading, numbers and dashboard on every device, this profile (name, main currency, custodians), your login (details, password, devices), your data (export, delete)
├── mgmt.html           # management, three tabs. Liberty Finance Status: registered users, active users, the last registrations, errors, wrong passwords and unusual addresses, for administrators. Liberty Finance Statistics: who uses it and from where, on a live map of the world; counts only. Randata Status: nightly ingestion, who uses Randata, price histories, adding assets; opens with Randata's admin key
├── game.html           # VAULTY, the game; its rules are on the LibertyFinance API, apart from the profiles
├── css/app.css         # Max styles (self-contained, mobile first), without a fixed color: they come from the look picked
├── css/landing.css     # the landing page, the disclaimer, the privacy policy and the terms, the only style they load
├── css/sign-in.css    # the sign in page: always the classic look, like Luc
├── css/navigation.css  # the rail at the left or the bar on top, the bar at the bottom of a phone, the search
├── css/settings.css    # the preferences, on the settings page and in the game
├── css/home-buttons.css # the home page's buttons that move: the heartbeat of the profiles, the market of the game
├── css/game.css        # styles of the game, without a fixed color: they come from the look the player picked
├── css/game-settings.css # the settings window of the game
├── fonts/              # Max's two fonts, Oswald and Share Tech Mono (SIL Open Font License)
├── js/api-client.js    # LibertyFinance API client (session key in an Authorization header; auth, profiles, profile data, incomes, expenses, debts, goals, portfolios, accounts and custodians)
├── js/forms.js         # form messages and busy buttons shared by the pages
├── js/landing.js       # landing page: the moving line, the typed questions, Vaulty's city, and the count of visits with GoatCounter, on this page only
├── js/goatcounter.js   # GoatCounter's count.js, a copy of https://gc.zgo.at/count.js (ISC License)
├── js/app.js           # sign in, create account
├── js/home.js          # home page: profiles list, create / edit / delete, sign out
├── js/home-buttons.js  # draws what moves in the home page's buttons
├── js/preferences.js   # how somebody likes Max: look, numbers, menu, dashboard cards; a copy in the browser is put on before the page is drawn. The profiles and the game have the same choices, and each keeps its own
├── js/preferences-sync.js # saves these choices in the login (/style, /game/style) and brings what was picked on another device
├── js/preference-choices.js # draws these choices, each as what it does, for the settings page and the game (a new choice goes here and into preferences.js)
├── js/navigation.js    # the places of Max on every page, the search
├── js/current-profile.js # the profile Max opens, kept on the device
├── js/dashboard.js     # dashboard page: loads a profile's data and draws it (the monthly and yearly cards a slide at a time, the surplus and saved trend and the forecast as line charts)
├── js/dashboard-cards.js # which cards the dashboard has, and where
├── js/wealth-chart.js  # the chart of net worth
├── js/portfolios.js    # portfolios page: the list and one portfolio (list or portfolio on a phone, both on a computer)
├── js/transactions.js  # the rules of an account's transactions: types per account, what the form makes, how they read (no page access, tested)
├── js/assets.js        # the rules of an account's assets: what the forms make, what an asset is worth today (no page access, tested)
├── js/asset-panel.js   # portfolios page: the assets of an account, their forms and history
├── js/asset-picker.js  # the field that picks a stock or fund from Randata's list (search tested)
├── js/quick-update.js  # the dashboard's UPDATE ACCOUNTS card: a line per account, a short form to add a transaction, on to the next account
├── js/goals.js         # goals page: the totals, the goals with their accounts, add / change / reorder / delete
├── js/debts.js         # debts page: the totals, the debts by direction, add / change / delete
├── js/settings-preferences.js # settings page: the cards of the dashboard
├── js/settings.js      # settings page: profile, custodians, login details, password, devices, export and delete everything
├── js/status-report.js # what the status tab makes of the API's answer (/admin/activity): good, needs a look or problem, and why (no page access, tested)
├── js/mgmt.js          # management page: its three tabs
├── js/mgmt-view.js     # what the two status tabs draw the same way
├── js/status.js        # status tab: draws the report, period, refresh
├── js/randata-report.js # the Randata tab's key, its questions and orders to Randata, and the rules (no page access, tested)
├── js/randata.js       # Randata tab: draws the report; runs the ingestion, downloads histories, adds assets; lock
├── js/stats.js         # statistics tab: asks the API (/stats) every minute, draws the figures and charts
├── js/stats-map.js     # the moving map of the statistics tab, on a canvas, with its zoom
├── js/stats-report.js  # what the statistics tab makes of the API's answer (no page access, tested)
├── js/world-map.js     # the outlines of all countries (node tools/make-world-map.mjs)
├── js/export.js        # everything a user has as CSV files in one zip
├── js/year-chart.js    # a year in twelve bars, on the incomes and expenses pages
├── js/money.js         # incomes and expenses pages (one script for both): the year's totals, the list, add / change / delete, copy expenses to the next year
├── js/format.js        # money, percentages and dates as the pages write them
├── js/pull-refresh.js  # pull to refresh for home and dashboard in the installed app (browser tabs have their own)
├── js/valuation.js     # what accounts are worth, net worth, a period's cash flow and return, each investment account's return, each portfolio's value since 1 January, each portfolio's accounts, holdings and allocation, the incomes and expenses of a year, the figures of each of the last months and years, each month's surplus and saved, the 12-month liquid net worth forecast, how far each goal is funded (no page access, tested)
├── js/market.js        # today's exchange rates and metal prices from Randata, kept a few hours on the device
├── js/game*.js         # the game: calls, state, chart, a script per view, and game-settings.js, the window with its settings
├── js/appearance-options.js # for Max and the game: looks, colors, fonts and layouts to pick from (add one here)
├── js/appearance.js    # turns what was picked into CSS variables, readable in every combination (colors.js and wallpapers.js help; tested)
├── js/version.js       # version in the corner of every page, from version.txt
├── js/install.js       # install button / iPhone tip (phones and tablets, sign in page only), service worker registration
├── sw.js               # offline copy of Max's files (raise CACHE when its file list changes)
├── manifest.json       # app name, icons and colors for installing
├── flags/              # the flags of the markets in the game, by country code
├── icons/              # app icons and the browser tab's: neon dollar sign (node tools/make-icons.mjs); social.png, the preview of a shared link: a picture of the landing page, 1200 × 630
├── robots.txt, sitemap.xml # for search engines: the landing page, the sign in page, the disclaimer, the privacy policy and the terms; the pages of the app say noindex
├── llms.txt            # what Liberty Finance is, for AI assistants; keep it true when the app changes
├── version.txt         # Max's changelog; its first line is the version
├── tools/make-icons.mjs # draws the icons
├── tools/make-world-map.mjs # makes js/world-map.js from a public domain map
├── 404.html            # an address without a file: leads old addresses (max/, luc.html) to the new ones
├── tests/              # checks for the money math, the pages and offline use
├── luc/                # Luc (v1), complete with its game, tests and README
├── server.js           # static dev server (local preview only)
└── .nojekyll           # tells GitHub Pages to serve files as is
```

## 📜 License & Disclaimer

This is a **personal finance tool**, not investment, tax or legal advice. 🚫
The full text is the [disclaimer](https://libertyfinance.ch/disclaimer.html).
The app provides a 12-month **forecast based on historical performance only**; past performance does not guarantee future results.

---

Made with 💚 by João Barreto (linkedin.com/in/barretobit). **Stay golden.** ✨
