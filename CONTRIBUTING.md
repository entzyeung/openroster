# Help OpenRoster fit your country

OpenRoster supports the UK and Hong Kong today. Nurses work shifts everywhere, so people from other places are very welcome: Japan, the USA, Australia, or wherever your ward is.

A region is mostly a set of starting values: grades, shifts, weekly hours, rest rules, leave and public holidays. Each ward can still change every one of them.

## You don't code

You know the part that is hardest to find out. [Open an issue](https://github.com/entzyeung/openroster/issues/new?title=New%20region%3A%20&body=Country%20or%20region%3A%0A%0AGrades%2C%20and%20who%20can%20be%20in%20charge%3A%0A%0AUsual%20shifts%20%28name%2C%20start%2C%20end%2C%20break%29%3A%0A%0AFull-time%20hours%20a%20week%3A%0A%0ARest%20rules%20%28hours%20between%20shifts%2C%20nights%20in%20a%20row%2C%20days%20off%20after%20nights%29%3A%0A%0AAnnual%20leave%3A%0A%0AWhere%20the%20official%20public%20holidays%20are%20published%3A%0A%0AWords%20you%20use%20that%20differ%20from%20the%20app%3A%0A) and tell us:

- the grades, who counts as a registered nurse, and who can be in charge of a shift
- the usual shifts: name, start, end and break
- full-time hours a week, and annual leave
- rest rules: hours between shifts, nights in a row, days off after nights
- where the official public holidays are published
- words that differ, for example roster, rota or shift schedule

No GitHub account? Use the form on the trial page, linked in the [README](README.md), and choose "Somewhere else".

Please link to a public source for anything that is a law or a national rule. Issues are public: no staff names, nothing about patients, no internal hospital documents.

## You code

Please open an issue first, so that two people don't do the same region. Then, with `jp` as the example:

1. **Starting values.** Copy `01_backend/database/seed/hk` to `01_backend/database/seed/jp` and change the three files: `defaults.json` (grades, skills, shifts, rules, leave), `special_days.json` (public holidays) and `demo.json` (an example ward; every name must be invented).
2. **Switch it on.** Add `jp` in `01_backend/src/regions.js`, with the address of the official holiday list and how to read it. If there is no such list, say so in the issue.
3. **Show it.** Add the name to `PLACES` and one line to `ABOUT` in `02_frontend/js/views/account.js`.
4. **Let the database accept it.** In `01_backend/database/migrations/0002_accounts.sql`, add `'jp'` to the region check of the `accounts` table. This is enough for a new copy on your computer. Databases already in use need their own step, which we add before the region goes live.
5. **Local words.** `02_frontend/js/hk.js` holds the words that differ in Hong Kong, such as "Public holidays" for "Bank holidays". Make a file like it for your region and choose it in `setPlace` in `02_frontend/js/i18n.js`.
6. **Chinese.** Add the new texts to `02_frontend/js/zh.js`. If you don't write Chinese, leave this to us. One test will fail until it is done.
7. **Try it.** `npm start` on a fresh copy, choose your region, load the example ward and make a roster. Then `npm test`.

**A new language** is a bigger step: the app switches between English and Traditional Chinese only. Please open an issue before you start on one.

## Other help

Bugs, a rule that is missing, or clearer wording: open an issue or send a pull request. Small changes are easiest to check.

What you send is published under the same [MIT licence](LICENSE) as the rest: anyone may use it, also in something they sell.
