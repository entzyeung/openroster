// What a ward starts with, by place. Holidays come from each government's own list.
import ukDefaults from '../database/seed/defaults.json' with { type: 'json' };
import ukDays from '../database/seed/special_days.json' with { type: 'json' };
import ukDemo from '../database/seed/demo.json' with { type: 'json' };
import hkDefaults from '../database/seed/hk/defaults.json' with { type: 'json' };
import hkDays from '../database/seed/hk/special_days.json' with { type: 'json' };
import hkDemo from '../database/seed/hk/demo.json' with { type: 'json' };

const iso = d => String(d).replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3');
export const REGIONS = {
  uk: { defaults: ukDefaults, days: ukDays, demo: ukDemo,
    holidays: { site: 'gov.uk', url: 'https://www.gov.uk/bank-holidays.json', read: j => j['england-and-wales'].events.map(e => ({ date: e.date, name: e.title })) } },
  hk: { defaults: hkDefaults, days: hkDays, demo: hkDemo,
    holidays: { site: 'gov.hk', url: 'https://www.1823.gov.hk/common/ical/en.json', read: j => j.vcalendar[0].vevent.map(e => ({ date: iso(e.dtstart[0]), name: e.summary.replace(/’/g, "'") })) } },
};
