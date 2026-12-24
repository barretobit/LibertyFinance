# 💰 LIBERTY FINANCE

**Wealth Management System**: Track, manage and forecast your entire financial life from one place, with a slick retro inspired dark UI. 🎮

[![Open WebApp](https://img.shields.io/badge/Open_WebApp-Liberty_Finance-brightgreen.svg)](https://barretobit.github.io/LibertyFinance/)

[![License](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![HTML5](https://img.shields.io/badge/HTML-5-orange.svg)](https://developer.mozilla.org/en-US/docs/Web/HTML)
[![JavaScript](https://img.shields.io/badge/JavaScript-ES2020+-yellow.svg)](https://developer.mozilla.org/en-US/docs/Web/JavaScript)
[![Bootstrap Version](https://img.shields.io/badge/Bootstrap-5.3.0+-blueviolet.svg)](https://getbootstrap.com/)

Liberty Finance is a **personal wealth management application** that runs **entirely in your browser**. No install, no `.exe`, no server: a pure static web app that reads and writes your data as **plain JSON files in a folder you choose**. Works on **Windows, macOS and Linux**, in Chrome, Edge, Firefox and Safari.

Current version: **v1.20** · Themed "Liberty City Network" 🌆

## 🔀 Two Apps: Luc and Max

The landing page (`index.html`) lets you choose which Liberty Finance to open. The two apps share no files and no data: a change in one never touches the other.

| App              | Where            | Data                                                   | Made for                  |
| ---------------- | ---------------- | ------------------------------------------------------ | ------------------------- |
| 🖥️ **Luc** (v1)  | `luc.html`, root | Local JSON files, no account, works offline            | Desktop · Vaulty game     |
| 📱 **Max** (v2)  | `max/`           | Online: sign in, data on the LibertyFinance API        | Phone, tablet and desktop · installable as an app |

Everything below this section describes **Luc**. Max is new: today it signs you in, opens on a home page with your profiles (create, rename, change the main currency, delete), shows a dashboard for each profile (net worth, liquid net worth, a period's cash flow and return, each portfolio with a chart since 1 January, each investment account's gain, a card of the months (12 at most) and one of the years (5 at most) since incomes and expenses are registered, with a month or a year at a time to swipe through, in the order you pick), keeps each profile's incomes and planned expenses a year at a time (add, change, delete, copy a year's expenses to the next), shows each portfolio with its chart, allocation, accounts and the shares they hold, adds, changes and deletes portfolios, accounts, their transactions and their assets (a home, a car: values and mortgages by date, sales), and installs on your phone or tablet from its sign in page (Android: **INSTALL APP**; iPhone: **Share → Add to Home Screen**); computers get no install offer.

## ✨ Features

### 🖥️ MultiProfile Management

- Create and manage **multiple independent data profiles** (e.g. personal, business, family) 🗂️
- Every profile lives in its own JSON file; switch between them freely
- One click **export** to a JSON backup file and **import**/restore from any backup 📦
- Automatic **data backups** created every time you open a profile 🔄

### 📊 Dashboard

- **Net Worth**: the total value of everything you own, in your main currency 💵
- **Liquid Net Worth**: net worth excluding long term/non liquid holdings 🧊
- **Investment Performance**: computed over **YTD, 1Y, 2Y, 3Y and MAX** timeframes 📈
- **Performance Over Time** chart with selectable date ranges 📉
- **Portfolio Allocation** breakdown across your portfolios 🥧
- **Earning Performance**: one card per month over the last 12 months, in a carousel 📊
- **Yearly Performance**: the same card per year (last 5), with changes against the previous year and two returns: market (TWR) and yours (MWR) 🗓️
  - Both cards share four groups: **Cash Flow** (income, expenses, surplus = income − expenses, surplus rate = surplus ÷ income), **Saving** (saved = deposits and metal buys minus withdrawals and metal sells; surplus saved = saved ÷ surplus), **Investing** (gain and return) and **Wealth** (net worth and liquid net worth with their change)
- **Goals overview** with live waterfall allocation across funding accounts 🎯
- **Forecast**: a 12 month projection based on historical monthly ROI, with pessimistic / neutral / optimistic scenarios (average monthly return, minus / plus one standard deviation) 🔮
- **Recent Transactions** feed for quick review 🧾

### 🗂️ Portfolios & Accounts

- Organize accounts into **portfolios** (e.g. Retirement, Growth, Emergency)
- Five account types: **Cash**, **Investment**, **Retirement Fund**, **Tangible Asset**, **Precious Metal** 🏦
- Per account **currency**, **custodian**, **starting value & date**
- Manage your **custodians** (banks, brokers, vaults) on a dedicated page 🏦
- Granular toggles: include in **performance chart**, **net worth** and **liquid net worth** ⚙️
- Track **deposits, withdrawals and valuations** with a full **transaction history** (including running balance) 🧮
- **Copy** a deposit or withdrawal to a new date: same amount, sign and notes, only the date to pick 📋
- **Realized & unrealized P&L** and **cost basis** per account

### 🥇 Precious Metals

- Gold, Silver, Platinum and Palladium, tracked in **grams** ⚖️
- Buy / Sell metal with **price per gram**, auto calculated totals
- **Average cost basis** accounting across buys and sells
- Quantity, current price and unrealized P&L shown per metal account
- **Market prices** from the Randata cache (gold, silver, platinum and palladium futures in USD/oz, converted to your account's currency per gram), so metal accounts stay valued offline 📈
- **Month-end values, recorded for you**: for every month that has ended, the app records the grams held on its last day × that day's market price (marked MONTH-END VALUE, AUTO). Net worth, the performance charts and monthly returns follow the metal price without a valuation typed in by hand. The entries are kept in line with your buys, sells and the latest prices, and a day with a valuation entered by hand is left alone 🗓️

### 💎 Tangible Assets

- Track valuables like cars, watches or furniture 🛋️
- **Straight line depreciation** per year (negative % = appreciation)
- **Ownership %** for shared assets: value, cost and P&L count only your share
- Sell assets and track **realized P&L**

### 🏠 Real Estate

- Properties with their **mortgage** and your **ownership %**: the account shows the full property value, the mortgage and your share (equity)
- **Property valuations**: record the market value on any date (VALUE action); from that date on the property is valued from it, and any depreciation continues from there
- **Mortgage balances**: record the mortgage still owed on any date (MORTGAGE action), e.g. after a repayment; past months keep the balance they had
- Before the first valuation or balance, the purchase price and the mortgage at purchase are used
- Repayments are capital you put in, not a gain: the P&L stays the change in the property's value

### 💵 Incomes & Expenses

- **Incomes**: source, amount, currency and date, with **average monthly** and **total net income** per year
- **Expenses**: monthly or yearly, per year breakdown with **annual cost** calculations 🧾
- **Copy to year**: replicate a full year's expense list to another year in one click, then adjust what changed 📋

### 🧾 Debts

- Track what you **owe** and what is **owed to you** 🪙
- Description, person, direction, amount, date and notes

### 🎯 Goals

- Set **target values** with **priority ordering** (drag reordering via Up/Down)
- Allocate funding from specific accounts with **contribution percentages**
- **Waterfall funding engine**: available balance is claimed by goals in priority order automatically ⛲
- Live progress bars with "SHORT BY / EXCEED BY / TARGET REACHED" status

### 📈 Wall Street (Market Overview)

- One **period** (1W to 10Y, YTD) and one **currency** drive the whole page; the currency opens in your local one (CHF in Switzerland, EUR in Europe, USD in the Americas…) until you pick another
- **Pulse strip**: the main benchmarks at a glance, with the VIX shown as a fear gauge
- **Screener** with one tab per asset class (**Indexes**, **ETFs**, **Stocks**, **Commodities**, **Crypto**, **FX**): search, sort by any column, filter stocks by listing region, metal prices per oz, g or kg
- **Focus panel** for the selected asset: line or **candlestick + volume** chart, period high/low, max drawdown, volatility, 52-week range and returns over every horizon
- **Compare** up to 4 assets on one % change chart, with a one-click benchmark
- **Movers**, **market breadth** per asset class and a **stock heatmap** by listing region
- Every asset class is synced into its own local `Resources/` cache file (Randata API) and kept fully **offline afterwards**

### 💱 Exchange Rates

- Every rate comes from the **Randata FX history** in `Resources/fx.json`: ten years of daily closes, kept offline, nothing to type in 🔄
- Fully **date based**: each amount converts at the close of its own day, so historical values convert correctly 🗓️
- Currency conversion for all amounts into your **main currency** (CHF/EUR/USD/GBP/JPY)
- The dashboard warns when a currency in use has **no rate at all** (those amounts would otherwise count 1:1)
- New market data redraws the open page with the new rates and metal prices

---

## 🏗️ Architecture

> A simple, layered design: **static frontend + plain file storage**. No database, no server, no external services required.

```
┌───────────────────────────────────────────────────────────────┐
│                     LIBERTY FINANCE (WEB)                     │
│                    served by GitHub Pages / static host       │
│                                                               │
│  ┌───────────────┐   ┌───────────────────────────────────┐    │
│  │  index.html   │   │  app.html (dashboard + modules)   │    │
│  │  profile pick │──>│  js/db.js · Data Layer (DB.* API) │    │
│  └───────────────┘   └──────────┬────────────────────────┘    │
│                                 │ reads / writes via          │
│                                 v                             │
│  ┌────────────────────────────────────────────────────┐       │
│  │             js/storage.js · 2 adapters             │       │
│  │   Folder mode (Chrome/Edge/Opera)                  │       │
│  │     File System Access API → real files on disk    │       │
│  │   File mode (Firefox/Safari/all)                   │       │
│  │     open/download + in browser mirror              │       │
│  └──────────────────────┬─────────────────────────────┘       │
│                         │                                     │
│         YOUR DATA:  <profile>.json · Backups · Resources      │
│              (in a folder you choose; see below)              │
└───────────────────────────────────────────────────────────────┘
```

### 🧩 Components

- `index.html`: the profile picker / landing page 🚪
- `app.html`: the main dashboard (hash based routing: `#dashboard`, `#portfolios`, …)
- `js/db.js`: the **data layer**: a file backed CRUD API (`DB.*`) that the whole UI uses. It talks to the active storage adapter, so nothing else knows or cares where files live 📄
- `js/storage.js`: the **storage layer**: two interchangeable adapters plus a small IndexedDB helper (see below) 📂
- `js/utils.js`: currency formatting, **date based FX conversion**, asset depreciation math
- `js/valuation.js`: the shared rules for what an account and the whole profile are worth on a date, and which transactions count as new capital, so every page shows the same numbers
- `js/app.js`: router, modals and CRUD orchestration
- `js/pages-*.js`: page renderers, split by area: `pages-shared` (helpers + `Pages`), `pages-dashboard`, `pages-portfolios`, `pages-accounts`, `pages-money` (custodians, incomes, expenses, debts), `pages-goals`, `pages-wallstreet` (shared market helpers); `js/market-view.js` renders the Wall Street page (in the app and in `market.html`)
- `js/market-rates.js`: **exchange rates and metal prices** for the app, read from the Randata FX and metals cache (latest daily close on or before each date)
- `js/randata.js`: the **market data client**: fetches 10-year market history from the public Randata API (indexes, ETFs, stocks, metals, cryptos, FX) — one full load plus small daily incremental pulls — and caches each class as its own file inside `Resources/`, so the app serves cached data when offline
- `randata.html`: the **Randata console** (not linked from the app): server and database health, "is this symbol registered", 10-year coverage per symbol (same rule as Randata's own backfill check), and, once unlocked with Randata's `X-Admin-Key`, registering new symbols, re-running backfills and reading the ingestion logs. The key is checked by Randata, kept only in the tab (memory or session storage), and the page loads no third-party scripts
- `server.js`: **local preview only** (static files; GitHub Pages serves the same files in production)

**Data storage**: plain JSON, one file per profile (plus a `Resources/` folder holding the market data cache — one file per asset class — which also supplies the exchange rates and metal prices). Zero SQL, zero cloud. 📄

---

## 📂 Storage & Compatibility

Your data always lives in **plain JSON files**. _How_ those files are read and written depends on your browser: browsers intentionally sandbox websites away from your hard drive, so the app can only touch files **you** pick.

### Folder mode (Chrome, Edge, Opera)

- Click **OPEN DATA FOLDER** and pick your data folder once. The app remembers it and reconnects automatically on your next visit.
- The button becomes **CHANGE DATA FOLDER** once connected. Click it anytime to switch to a different folder (e.g. if you picked the wrong one).
- Profiles are listed from that folder; **every save writes directly to the real `.json` file** on disk.
- A `Backups/` subfolder is created next to your data; every time you open a profile, a timestamped snapshot is saved. Backups are never deleted by the app.
- A `Resources/` subfolder caches the market data fetched from the Randata API — one file per asset class (`indexes.json`, `stocks.json`, `etfs.json`, `metals.json`, `cryptos.json`, `fx.json`), `dividends.json` with the cash dividends per share, plus a small `randata-meta.json` with sync bookkeeping. Each page reads only the resources it needs.
- Exchange rates and metal prices come from that cache (`fx.json`, `metals.json`). A `market.json` left by older versions is no longer read; it can be deleted.
- **Your files are just files**: copy them, back them up, open them in another device, anything.

### File mode (Firefox, Safari, and any other browser)

- Click **OPEN PROFILE FILE** to open a single `.json` profile.
- Edits are kept safe in an in browser mirror (IndexedDB), so nothing is lost between visits.
- Opening a file always loads that file. If the browser held a different copy of the same profile, that copy is downloaded first (`<profile>-browser-copy-<timestamp>.json`), so unsaved edits are never lost.
- Use **SAVE FILE** (settings menu inside the app) to **download** the current profile. That's how you keep a real updated file on disk.
- Backups, market data and the `Resources/` market cache live in the browser's own storage, not on disk.
- **EXPORT** (settings menu) gives you a JSON backup file you can carry anywhere; **IMPORT** restores it.

### Same app, same data, everywhere

- All features, calculations and the JSON format are **identical in both modes**.
- Profiles are fully interchangeable between browsers and devices via EXPORT/IMPORT, or in folder mode, by copying the files themselves.
- The app never requires you to switch browsers; it simply adapts to what yours allows.

| Aspect        | Folder mode (Chrome/Edge/Opera)                | File mode (Firefox/Safari/…)           |
| ------------- | ---------------------------------------------- | -------------------------------------- |
| Opening       | Pick a **folder** once → all profiles listed   | Open **one `.json` file** at a time    |
| Saving        | Silent write back into that folder             | **SAVE FILE** downloads the profile    |
| Backups       | Real `Backups/` folder next to your data       | Inside browser storage (invisible)     |
| Randata cache | `Resources/` folder (one file per asset class) | Inside browser storage (`Resources/…`) |
| Next visit    | Autoreconnects to your folder                  | Reopens profile from browser storage   |
| Moving data   | Copy the files directly                        | Use EXPORT / IMPORT                    |

---

## 🔒 PRIVACY: Your Data Never Leaves Your Machine

- ✅ **All your financial data is stored as local files** (or, in file mode, in your browser's private storage), never in a database, never on a server
- ✅ **No accounts, no sign up, no tracking, no telemetry** in this app
- ✅ GitHub Pages only serves the static files; it has **no access** to your data and no code runs on their servers
- ✅ The app keeps working offline once the page is loaded

The **only** online activities are a few one click market data refreshes, and none involve your data:

| Activity           | What it does                                   | Your data?                                 |
| ------------------ | ---------------------------------------------- | ------------------------------------------ |
| 📈 Market data     | Downloads public quotes, FX rates and metal prices from the Randata API | ❌ Nothing is sent; the app asks for whole years or date ranges |
| 🎨 UI styling      | Bootstrap / Chart.js / Luxon loaded from CDNs  | ❌ Never sent                              |

> 🔒 **Not critical data:** The requests that fetch **market quotes**, **FX rates** and **metal prices** only transmit dates and year numbers. No account balances, transaction amounts, currencies in use or personal data are ever sent.

Delete your data folder (or clear browser storage) and nobody can ever recover it. **What's yours stays yours.** 🔐

---

## 🚀 Getting Started

### Just use it

The app is hosted on GitHub Pages, no installation:

```
https://barretobit.github.io/LibertyFinance/
```

Open the link, pick **LUC**, choose a data folder or file, and you're in. Bookmark it.

For **MAX**, pick it on the same page (or go straight to `https://barretobit.github.io/LibertyFinance/max/`), sign in, and install it on your phone.

---

## 🧰 Tech Stack

| Layer            | Technology                                                                  |
| ---------------- | --------------------------------------------------------------------------- |
| 🏠 Hosting       | GitHub Pages (static, free, HTTPS)                                          |
| 🎨 Frontend      | HTML5 · CSS3 · Vanilla JavaScript                                           |
| 📦 UI Library    | Bootstrap 5 · Chart.js · Luxon (+ chartjs-chart-financial for candlesticks) |
| 📂 Storage       | File System Access API + IndexedDB / plain JSON files                       |
| 📈 Market Data   | Randata API: quotes, FX rates and metal prices, synced into `Resources/`    |
| 🧪 Local preview | `server.js` (static only) or any static file server                         |

---

## 📁 Repository Layout

```
LibertyFinance/
├── index.html              # app chooser: Luc or Max (self-contained, loads no file of either app)
├── fonts/                  # the two fonts of the app chooser
├── luc.html                # Luc: profile picker (Luc's landing page)
├── app.html                # Luc: main dashboard SPA
├── randata.html            # Randata console: server health, 10-year coverage, register symbols (admin key)
├── market.html             # Wall Street without a profile
├── css/style.css           # retro theme
├── css/market-view.css     # Wall Street page
├── css/portfolios.css      # Portfolios + portfolio detail pages
├── max/                    # Max (v2): online, phone first, installable; uses only files in this folder
│   ├── index.html          # sign in / create account on the LibertyFinance API (signed in: goes to home.html)
│   ├── home.html           # landing page after sign in: greeting, profiles (tap one to open its dashboard), account
│   ├── dashboard.html      # one profile: net worth with its chart, a period, portfolios, investments performance and more, in the order picked in the settings
│   ├── incomes.html        # incomes of one profile, a year at a time
│   ├── expenses.html       # planned expenses of one profile, a year at a time
│   ├── portfolios.html     # portfolios of one profile: the total, a row each, one portfolio's chart, allocation, accounts and holdings; add, change and delete portfolios and accounts
│   ├── goals.html          # savings goals of one profile, funded from its accounts in priority order; add, change, reorder and delete goals
│   ├── debts.html          # debts of one profile: what is owed each way, with totals; add, change and delete debts
│   ├── settings.html       # settings: the look, reading, numbers and dashboard on every device, this profile (name, main currency, custodians), your login (details, password, devices), your data (export, delete)
│   ├── status.html         # status of Randata at a glance: nightly runs, prices, server, messages; read only, opens with Randata's admin key
│   ├── game.html           # VAULTY, the game with play money at real prices; its rules are on the LibertyFinance API, apart from the profiles
│   ├── css/app.css         # Max styles (self-contained, mobile first), without a fixed color: they come from the look picked
│   ├── css/navigation.css  # the rail at the left or the bar on top, the bar at the bottom of a phone, the search
│   ├── css/settings.css    # the preferences, on the settings page and in the game
│   ├── css/home-buttons.css # the home page's buttons that move: the heartbeat of the profiles, the market of the game
│   ├── css/game.css        # styles of the game, without a fixed color: they come from the look the player picked
│   ├── css/game-settings.css # the settings window of the game
│   ├── fonts/              # Max's two fonts, Oswald and Share Tech Mono (SIL Open Font License)
│   ├── js/api-client.js    # LibertyFinance API client (session key in an Authorization header; auth, profiles, profile data, incomes, expenses, debts, goals, portfolios, accounts and custodians)
│   ├── js/forms.js         # form messages and busy buttons shared by the pages
│   ├── js/app.js           # sign in, create account
│   ├── js/home.js          # home page: profiles list, create / edit / delete, sign out
│   ├── js/home-buttons.js  # draws what moves in the home page's buttons
│   ├── js/preferences.js   # how somebody likes Max: look, numbers, menu, dashboard cards; a copy in the browser is put on before the page is drawn. The profiles and the game have the same choices, and each keeps its own
│   ├── js/preferences-sync.js # saves these choices in the login (/style, /game/style) and brings what was picked on another device
│   ├── js/preference-choices.js # draws these choices, each as what it does, for the settings page and the game (a new choice goes here and into preferences.js)
│   ├── js/navigation.js    # the places of Max on every page, the search
│   ├── js/current-profile.js # the profile Max opens, kept on the device
│   ├── js/dashboard.js     # dashboard page: loads a profile's data and draws it (the monthly and yearly cards a slide at a time, the surplus and saved trend and the forecast as line charts)
│   ├── js/dashboard-cards.js # which cards the dashboard has, and where
│   ├── js/wealth-chart.js  # the chart of net worth
│   ├── js/portfolios.js    # portfolios page: the list and one portfolio (list or portfolio on a phone, both on a computer)
│   ├── js/transactions.js  # the rules of an account's transactions: types per account, what the form makes, how they read (no page access, tested)
│   ├── js/assets.js        # the rules of an account's assets: what the forms make, what an asset is worth today (no page access, tested)
│   ├── js/asset-panel.js   # portfolios page: the assets of an account, their forms and history
│   ├── js/quick-update.js  # the dashboard's UPDATE ACCOUNTS card: a line per account, a short form to add a transaction, on to the next account
│   ├── js/goals.js         # goals page: the totals, the goals with their accounts, add / change / reorder / delete
│   ├── js/debts.js         # debts page: the totals, the debts by direction, add / change / delete
│   ├── js/settings-preferences.js # settings page: the cards of the dashboard
│   ├── js/settings.js      # settings page: profile, custodians, login details, password, devices, export and delete everything
│   ├── js/status-report.js # the status page's key, its questions to Randata and the rules for good, needs a look and problem (no page access, tested)
│   ├── js/status.js        # status page: draws the report, refresh, lock
│   ├── js/export.js        # everything a user has as CSV files in one zip
│   ├── js/year-chart.js    # a year in twelve bars, on the incomes and expenses pages
│   ├── js/money.js         # incomes and expenses pages (one script for both): the year's totals, the list, add / change / delete, copy expenses to the next year
│   ├── js/format.js        # money, percentages and dates as the pages write them
│   ├── js/pull-refresh.js  # pull to refresh for home and dashboard in the installed app (browser tabs have their own)
│   ├── js/valuation.js     # what accounts are worth, net worth, a period's cash flow and return, each investment account's return, each portfolio's value since 1 January, each portfolio's accounts, holdings and allocation, the incomes and expenses of a year, the figures of each of the last months and years, each month's surplus and saved, the 12-month liquid net worth forecast, how far each goal is funded (no page access, tested)
│   ├── js/market.js        # today's exchange rates and metal prices from Randata, kept a few hours on the device
│   ├── js/game*.js         # the game: calls, state, chart, a script per view, and game-settings.js, the window with its settings
│   ├── js/appearance-options.js # for Max and the game: looks, colors, fonts and layouts to pick from (add one here)
│   ├── js/appearance.js    # turns what was picked into CSS variables, readable in every combination (colors.js and wallpapers.js help; tested)
│   ├── js/version.js       # footer version label from version.txt
│   ├── js/install.js       # install button / iPhone tip (phones and tablets, sign in page only), service worker registration
│   ├── sw.js               # offline copy of Max's files (raise CACHE when its file list changes)
│   ├── manifest.json       # app name, icons and colors for installing
│   ├── flags/              # the flags of the markets in the game, by country code
│   ├── icons/              # app icons and the browser tab's: neon dollar sign (node max/tools/make-icons.mjs)
│   └── version.txt         # Max's own changelog
├── js/
│   ├── storage.js          # storage layer (folder + file adapters)
│   ├── db.js               # data layer (DB.* API on top of storage)
│   ├── utils.js            # formatting, depreciation
│   ├── market-rates.js     # exchange rates + metal prices from the Randata cache
│   ├── valuation.js        # account values, net worth and performance rules shared by every page
│   ├── app.js              # router, modals, CRUD orchestration
│   ├── pages-shared.js     # renderer helpers + Pages namespace
│   ├── pages-dashboard.js  # dashboard renderer
│   ├── pages-portfolios.js # portfolios + portfolio detail
│   ├── pages-accounts.js   # account detail
│   ├── pages-money.js      # custodians, incomes, expenses, debts
│   ├── pages-goals.js      # goals
│   ├── pages-wallstreet.js # market helpers shared with the game
│   ├── market-view.js      # Wall Street page
│   ├── randata.js          # Randata API client + Resources/ cache
│   └── randata-health.js   # 10-year coverage rule used by randata.html
├── tests/                  # checks for the money math and data loading (node tests/run.js)
├── flags/                  # region flag SVGs (used across pages)
├── icons/                  # commodity and crypto icons
├── logo.png
├── version.txt             # Luc's version tag and changelog
├── server.js               # static dev server (local preview only)
└── .nojekyll               # tells GitHub Pages to serve files asis
```

## 📜 License & Disclaimer

This is a **personal finance tool**, not investment, tax or legal advice. 🚫
The app provides a 12 month **forecast based on historical performance only**; past performance does not guarantee future results. Always keep a separate copy of your data folder (or an EXPORT backup) if it matters to you. 🛟

---

Made with 💚 by João Barreto (linkedin.com/in/barretobit). **Stay golden.** ✨
