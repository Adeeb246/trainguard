// Adds the trains in data/extra-trains.json to data/timetable.json, because the community feed leaves some out,
// and gives a few big stations the names people know them by, such as Chennai Central.
// Safe to run again. Run it after scripts/build_timetable.py, which starts the timetable from scratch.
//
// A stop reads "CODE arrives leaves", in the order the train calls. A time earlier than the one before it is the next day.
const fs = require('fs');
const path = require('path');

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function record(extra, stations) {
  const mask = extra.days.reduce((m, d) => {
    if (!DAYS.includes(d)) throw new Error(`Unknown day "${d}"`);
    return m | 1 << DAYS.indexOf(d);
  }, 0);
  const flat = [];
  let last = 0;
  const minutes = hhmm => {
    const [, h, m] = hhmm.match(/^(\d\d):(\d\d)$/);
    let at = +h * 60 + +m;
    while (at < last) at += 1440;
    return (last = at);
  };
  extra.stops.forEach((stop, i) => {
    const [code, arr, dep] = stop.split(' '), at = stations.get(code);
    if (at === undefined) throw new Error(`No station has the code ${code}`);
    // The first stop has no arrival and the last has no departure, so each repeats the time it does have.
    const a = minutes(i ? arr : dep), d = i < extra.stops.length - 1 ? minutes(dep) : a;
    flat.push(at, a, d);
  });
  return [extra.name, mask, extra.from, extra.until, flat];
}

function addExtras(tt, extras) {
  const stations = new Map(tt.st.map((s, i) => [s[0], i]));
  for (const [code, name] of Object.entries(extras.stationNames)) {
    if (!stations.has(code)) throw new Error(`No station has the code ${code}`);
    tt.st[stations.get(code)][1] = name;
  }
  for (const [no, extra] of Object.entries(extras.trains)) {
    try { tt.tr[no] = record(extra, stations); } catch (e) { throw new Error(`Train ${no}: ${e.message}`); }
  }
  return tt;
}

if (require.main === module) {
  const file = name => path.join(__dirname, '..', 'data', name), read = name => JSON.parse(fs.readFileSync(file(name), 'utf8'));
  const extras = read('extra-trains.json');
  fs.writeFileSync(file('timetable.json'), JSON.stringify(addExtras(read('timetable.json'), extras)));
  console.log(`Added ${Object.keys(extras.trains).length} trains to data/timetable.json.`);
}

module.exports = { record };
