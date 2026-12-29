<p align="center"><img src="02_frontend/logo.png" alt="OpenRoster" width="420"></p>

A web app that writes nurse rosters for a ward. Tick who is working, choose 1, 2 or 4 weeks, and it makes a full roster that keeps your rules. Then change anything by hand: it shows straight away if a rule breaks, and who could swap.

In English and Traditional Chinese. **It currently supports the UK and Hong Kong only.** [Help us add your country](#help-add-your-country).

- **You know coding:** host it yourself with the steps below. It runs on Cloudflare's free plan, and the data stays in your own account.
- **You don't code, but want a taste:** [sign up for a free trial](https://roster.entzai.com/welcome/) ([中文](https://roster.entzai.com/welcome/zh)). Space is limited.
- **The story behind it:** [I Built a Free App That Writes a Nurse Roster in Seconds](https://entzyeung.medium.com/i-built-a-free-app-that-writes-a-nurse-roster-in-seconds-d84e1a49c575), on Medium.

![A two-week roster for an invented ward](02_frontend/guide/img/en/grid.png)

## What it looks after

- **Safe staffing:** minimum nurses and support staff for every shift and every day of the week
- **Mix of skills:** enough seniors, not too many juniors, students or agency staff, and someone who can be in charge
- **Rest:** hours between shifts, days and nights in a row, days off after nights
- **Leave and requests:** annual leave with hours left, days off, study days, shift wishes
- **Who works with whom:** people who should not share a shift, or a new starter with their mentor
- **Fair shares:** nights, weekends and public holidays even out from one roster to the next
- **Sick calls:** who can cover without breaking a rule, best choice first
- **Last-minute changes:** the **Find cover** page keeps your roster as it is and looks for the smallest change. First someone who is off, then one colleague who moves a shift, then two. Nothing changes until you choose. It also works with a roster from Excel, saved as CSV

Grades, shifts, hours, leave and holidays start with common UK or Hong Kong values. Check them against your own hospital's rules; every one can be changed in the app.

## Help add your country

Japan, the USA, Australia, or wherever your ward is: people who can fit OpenRoster to their own region are very welcome.

- **You don't code:** [tell us how wards work where you are](CONTRIBUTING.md#you-dont-code): grades, shifts, hours, rest rules and public holidays.
- **You code:** [the guide](CONTRIBUTING.md#you-code) goes through every file a new region needs.

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.19 or newer.

```
git clone https://github.com/entzyeung/openroster.git
cd openroster
npm install
npm start
```

The first run shows a name and a first password. Open http://localhost:8790, sign in, choose your own password, then UK or Hong Kong. "Try it with an example ward" loads invented staff to play with. Everything stays on your computer.

## Put it online

You need a free [Cloudflare](https://dash.cloudflare.com/sign-up) account.

```
npx wrangler login
npm run deploy
```

It makes the database, puts the app online and shows the first sign-in. To use your own address, on a domain that is already in that Cloudflare account:

```
npm run deploy -- --domain roster.example.org
```

To update later: `git pull`, `npm install`, `npm run deploy`. Your rosters stay.

Locked out? `npm run password -- NAME` on your computer, or `npm run password -- NAME --online`.

## More than one ward

The first account is the owner. On the **Accounts** page the owner opens an account for each other ward. One account is one ward, and wards cannot see each other. The limit is `MAX_ACCOUNTS` in `wrangler.jsonc`.

## How it is built

| Folder | What is in it |
|---|---|
| `01_backend` | A Cloudflare Worker and a D1 (SQLite) database: sign-in, accounts and data |
| `02_frontend` | Plain JavaScript pages, no build step. `js/engine` makes and checks the rosters, in the browser |
| `scripts` | Setting it up |
| `tests` | `npm test`. Some tests need Google Chrome |

## Before you use it for real staff

- It stores names, grades, hours, skills, leave and requests. A first name or initials are enough. Never put in anything about patients.
- Whoever hosts it can open the database. Ask your hospital or trust whether you may use it.
- It does not replace your hospital's own roster system, or your judgement about safe staffing.

Questions and ideas: please open an issue. Issues are public, so leave out staff names and passwords.

---

## Licence

Copyright (c) 2026 Lorentz Yeung. [MIT](LICENSE). In short:

- **Free for any use:** run it, change it, share it, or build it into something you sell.
- **Keep the notice:** every copy must carry the copyright line and the licence text.
- **No warranty:** you use it at your own risk.

The licence covers the code. The OpenRoster name and logo are not part of it: keep them if you run OpenRoster for a ward, but give a product you build from it its own name.

Public holidays come from [GOV.UK](https://www.gov.uk/bank-holidays) (Open Government Licence v3.0) and [GovHK](https://www.gov.hk/en/about/abouthk/holiday/).

OpenRoster is an independent project. It is not part of, or approved by, the NHS or the Hospital Authority, and it is not connected to other products with a similar name.
