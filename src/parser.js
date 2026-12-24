/**
 * TrainGuard ticket reader for IRCTC SMS and email text.
 * Runs in Node, browsers and Google Apps Script.
 * It never guesses: anything it can't read comes back null and is listed in `missing`.
 */

const CLASS_NAMES = {
  SL: 'Sleeper',
  '3A': '3 AC',
  '2A': '2 AC',
  '1A': '1 AC',
  '3E': '3 AC Economy',
  CC: 'Chair Car',
  EC: 'Executive Chair',
  EA: 'Anubhuti',
  '2S': 'Second Sitting',
  FC: 'First Class'
};
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const COACH = '(?:HA\\d{1,2}|[ABCDEGHJMS]\\d{1,2}|EC\\d?|CC\\d?)';
const BERTH_CODE = '(?:LB|MB|UB|SL|SU|SM|WS|AS|MS)';
// IRCTC writes the same thing as "S2 35", "S2/35/LB" and "CNF/S2/35/LB".
const SEAT_PART = new RegExp(`^(?:CNF[\\s\\/:-]+)?(${COACH})[\\s\\/]+(\\d{1,3})(?:[\\s\\/]*\\(?(${BERTH_CODE})\\)?)?$`);
const COACH_PART = new RegExp(`^${COACH}$`);
const RAC_PART = new RegExp(`^(?:(${COACH})[\\s\\/]+)?RAC[\\s\\/]*[:#-]?\\s*(?:(${COACH})[\\s\\/]+)?(\\d+)$`, 'i');
const WL_PART = /^(?:[A-Z]{2,3}\s*)?W\/?L[\s\/]*[:#-]?\s*(\d+)$/i;
const STATUS_WORD = /\b(?:CNF|CONFIRMED|RAC|[A-Z]{0,3}WL|W\/L)\b/gi;
const NAME_PART = /^([A-Z][A-Z .']{1,40}?)(?:\+\d+)?$/;
const NOT_A_NAME = /^(?:CNF|CONFIRMED|RAC|[A-Z]{0,3}WL)$/;
const NOT_A_STATION = /^(DOJ|TRN|PNR|DEP|ARR|CNF|RAC|[A-Z]{0,3}WL|RL|GN|TQ|PT|LD|SS|IRCTC|OTP|SMS|DP|PG|NON|VEG|LB|MB|UB|SU|WS|AS|MS)$/;
// The only stations with a one-letter code: Deula, Gondia, Jalna, Raipur, Shrirangapatna and Yeliyur.
const ONE_LETTER = '[DGJRSY]';
const CODE = `(?:[A-Z]{2,5}|${ONE_LETTER})`;
const DATE_SHAPE = '\\d{1,2}[-\\/. ][A-Za-z]{3,9}[-\\/. ,]+\\d{2,4}|\\d{1,2}[-\\/.]\\d{1,2}[-\\/.]\\d{2,4}';
const CLASS_WORDS = [[/\b3\s*(?:TIER\s*)?ECONOMY/, '3E'], [/\bAC\s*3\b|\b3\s*TIER|THIRD\s+AC/, '3A'], [/\bAC\s*2\b|\b2\s*TIER|SECOND\s+AC/, '2A'], [/FIRST\s+AC|AC\s+FIRST/, '1A'],
  [/EXEC/, 'EC'], [/ANUBHUTI/, 'EA'], [/CHAIR/, 'CC'], [/SECOND\s+SITTING/, '2S'], [/FIRST\s+CLASS/, 'FC'], [/SLEEPER/, 'SL']];

function formatTo12Hour(timeStr) {
  if (!timeStr) return null;
  const parts = String(timeStr).trim().match(/^([01]?\d|2[0-3]):([0-5]\d)/);
  if (!parts) return timeStr;
  const hours = parseInt(parts[1], 10);
  return `${hours % 12 || 12}:${parts[2]} ${hours >= 12 ? 'PM' : 'AM'}`;
}

function classFromCoach(coach) {
  const c = (coach || '').toUpperCase();
  if (/^S\d/.test(c)) return 'SL';
  if (/^B\d/.test(c)) return '3A';
  if (/^A\d/.test(c)) return '2A';
  if (/^H\d/.test(c)) return '1A';
  return null;
}

// Seat classes, 3E and composite coaches have layouts that differ too much to guess.
function getBerthTypeFromNumber(berthNo, coach, classCode) {
  const num = parseInt(berthNo, 10);
  if (isNaN(num) || num <= 0) return null;
  const cls = classCode || classFromCoach(coach);
  if (cls === 'SL' || cls === '3A') return ['SU', 'LB', 'MB', 'UB', 'LB', 'MB', 'UB', 'SL'][num % 8];
  if (cls === '2A') return ['SU', 'LB', 'UB', 'LB', 'UB', 'SL'][num % 6];
  if (cls === '1A') return num % 2 ? 'LB' : 'UB';
  return null;
}

// "From : KANNUR (CAN)", "From: CAN (Kannur)" and "From: CAN" all name the same station.
function labelledStation(text, label) {
  const named = text.match(new RegExp(`\\b${label}\\s*[:=]\\s*([A-Za-z][A-Za-z .'-]{0,40}?)\\s*\\(\\s*([A-Za-z][A-Za-z .'-]{0,40}?)\\s*\\)`));
  const code = new RegExp(`^${CODE}$`);
  if (named) return code.test(named[2]) ? named[2] : code.test(named[1]) ? named[1] : null;
  return (text.match(new RegExp(`\\b${label}\\s*[:=]\\s*(${CODE})(?=\\s*(?:$|[,;.]|at\\b|[A-Z][a-z]))`)) || [])[1] || null;
}

function readRoute(whole) {
  // "Reservation Up to" is where the seat ends, so its "to" isn't the label for the destination.
  const text = whole.replace(/\bReservation\s+Up\s*to\b/gi, 'Reserved till');
  let from = labelledStation(text, '(?:From|FROM)');
  let to = labelledStation(text, '(?:To|TO)');
  if (!from || !to) {
    const field = text.match(new RegExp(`(?:^|,)\\s*(${CODE})\\s*[-–➔→]\\s*(${CODE})\\s*(?=,|$)`));
    const pairs = [...(field ? [field] : []), ...text.matchAll(/\b([A-Z]{2,5})\s*[-–➔→\/]\s*([A-Z]{2,5})\b/g), ...text.matchAll(/\b([A-Z]{2,5})\s+(?:to|TO)\s+([A-Z]{2,5})\b/g)];
    const route = pairs.find(m => !NOT_A_STATION.test(m[1]) && !NOT_A_STATION.test(m[2]));
    if (route) [, from, to] = route;
  }
  if (!from) from = (text.match(/\b(?:From|FROM)\s*:?\s*([A-Z]{2,5})\b/) || [])[1] || null;
  if (!to) to = (text.match(/\b(?:To|TO)\s*:?\s*([A-Z]{2,5})\b/) || [])[1] || null;
  const boarding = labelledStation(text, '[Bb]oarding\\s+[Aa][Tt]') || (text.match(new RegExp(`[Bb]oarding\\s+[Aa][Tt]\\s+(${CODE})\\b`)) || [])[1];
  if (boarding) from = boarding;
  return { from, to };
}

// When the ticket was bought is never when the train leaves.
const withoutBookingTime = text => text.replace(new RegExp(`\\b(?:DATE\\s*(?:&(?:amp;)?|AND)?\\s*(?:TIME\\s*)?OF\\s+BOOKING|BOOKING\\s+(?:DATE|TIME)(?:\\s*(?:&|AND)\\s*TIME)?|BOOKED\\s+(?:ON|AT)|TRANSACTION\\s+(?:DATE|TIME))\\s*[:=]?\\s*(?:${DATE_SHAPE})?[\\s,]*(?:\\d{1,2}:\\d{2}(?::\\d{2})?)?(?:\\s*[AP]M)?(?:\\s*HRS)?`, 'gi'), ' ');

function readTime(text) {
  const hhmm = (h, m) => `${h.padStart(2, '0')}:${m}`;
  for (const label of ['DP|DEPT?|DEPARTURE|DEPARTS?', 'TIME|AT']) {
    const m = text.match(new RegExp(`\\b(?:${label})\\.?\\s*(?:TIME\\s*)?[:=\\s]\\s*(?:(?:${DATE_SHAPE})[\\s,]+)?([01]?\\d|2[0-3]):([0-5]\\d)\\b`, 'i'));
    if (m) return hhmm(m[1], m[2]);
  }
  const all = [...text.matchAll(/\b([01]?\d|2[0-3]):([0-5]\d)\b/g)];
  return all.length === 1 ? hhmm(all[0][1], all[0][2]) : null;
}

function readDate(text) {
  // The day you board comes first: on an overnight train it can be a day after the date of journey.
  let found = null;
  for (const label of ['SCHEDULED\\s+DEPARTURE', 'DATE\\s+OF\\s+BOARDING', 'DOJ|DATE\\s+OF\\s+JOURNEY|JOURNEY\\s+DATE', 'DATE']) {
    found = found || (text.match(new RegExp(`\\b(?:${label})\\s*[:=\\s]\\s*(${DATE_SHAPE})\\b`, 'i')) || [])[1];
  }
  const all = found ? [found] : [...new Set(text.match(new RegExp(`\\b(?:${DATE_SHAPE})\\b`, 'g')) || [])];
  if (all.length !== 1) return null;
  const [dd, mm, yy] = all[0].split(/[-\/. ,]+/);
  const named = MONTHS.indexOf(mm.slice(0, 3).toUpperCase());
  const month = named !== -1 ? named : parseInt(mm, 10) - 1;
  const year = parseInt(yy, 10) < 100 ? 2000 + parseInt(yy, 10) : parseInt(yy, 10);
  const day = parseInt(dd, 10);
  const check = new Date(year, month, day);
  if (check.getMonth() !== month || check.getDate() !== day) return null;
  const pad = n => String(n).padStart(2, '0');
  return { year, month, day, label: `${pad(day)}-${MONTHS[month]}-${year}`, iso: `${year}-${pad(month + 1)}-${pad(day)}` };
}

function readClass(raw, text, isTable) {
  const labelled = (text.match(/\bClass\s*[:=]\s*([A-Za-z0-9 ]{2,30}(?:\(\s*[A-Z0-9]{2}\s*\))?)/i) || [])[1];
  if (labelled) {
    const code = labelled.toUpperCase().match(/(?:^|\()\s*(SL|3A|2A|1A|3E|CC|EC|EA|2S|FC)\b/);
    const word = CLASS_WORDS.find(([re]) => re.test(labelled.toUpperCase()));
    if (code || word) return code ? code[1] : word[1];
  }
  // In an email's passenger table a lone "SL" is a side lower berth, not Sleeper class.
  return isTable ? null : (raw.match(/(?:^|[,\s])(SL|3A|2A|1A|3E|CC|EC|EA|2S|FC)\s*(?=[,;\n\r])/) || [])[1] || null;
}

// A row of the email's passenger table: "1 ANU MENON 30 Female No Food CNF S2 35".
const TABLE_ROW = /(?:^|\s)\d{1,2}[.)]?\s+([A-Za-z][A-Za-z .']{1,40}?)\s+(?:\d{1,3}\s+(?:MALE|FEMALE|TRANSGENDER|M|F|T)|(?:MALE|FEMALE|TRANSGENDER|M|F|T)\s+\d{1,3})\b/gi;
const STATUS_IN_TEXT = new RegExp(`\\b(?:CNF|CONFIRMED)[\\s\\/:-]*(${COACH})[\\s\\/,-]*(\\d{1,3})\\b(?:[\\s\\/,]*\\(?\\b(${BERTH_CODE})\\b\\)?)?|(?:\\b(${COACH})[\\s\\/]+)?\\bRAC[\\s\\/:#-]*(?:(${COACH})[\\s\\/]+)?(\\d+)\\b|\\b(?:[A-Z]{2,3}\\s*)?W\\/?L[\\s\\/:#-]*(\\d+)\\b`, 'g');

function readPassengers(raw, text, classCode) {
  const parts = raw.split(/[,;\r\n]+/).map(s => {
    const part = s.trim(), words = [...part.matchAll(STATUS_WORD)];
    // "GNWL/28/WL/12" is the status when booked, then the status now. Only the second one counts.
    return words.length > 1 ? part.slice(words[words.length - 1].index) : part;
  }).filter(Boolean);
  const isSeat = p => !!p && (SEAT_PART.test(p) || RAC_PART.test(p) || WL_PART.test(p) || COACH_PART.test(p));
  const out = [];
  let name = null;
  const add = fields => {
    out.push({ name, coach: null, berthNo: null, berthType: null, status: { code: 'CNF', number: null }, ...fields });
    name = null;
  };
  const seat = (coach, berthNo, type) => add({ coach, berthNo, berthType: type || getBerthTypeFromNumber(berthNo, coach, classCode) });
  const rac = (coach, number) => add({ coach: coach ? coach.toUpperCase() : null, status: { code: 'RAC', number: parseInt(number, 10) } });
  const wl = number => add({ status: { code: 'WL', number: parseInt(number, 10) } });
  // The last status written is the current one.
  const lastStatus = str => {
    const m = [...str.matchAll(STATUS_IN_TEXT)].pop();
    if (!m) return false;
    if (m[1]) seat(m[1], m[2], m[3]); else if (m[6]) rac(m[4] || m[5], m[6]); else wl(m[7]);
    return true;
  };

  const rows = [...text.matchAll(TABLE_ROW)];
  if (rows.length) {
    rows.forEach((row, i) => {
      const start = row.index + row[0].length;
      name = row[1].trim().toUpperCase();
      if (!lastStatus(text.slice(start, i + 1 < rows.length ? rows[i + 1].index : start + 100))) name = null;
    });
    if (out.length) return out;
  }

  parts.forEach((part, i) => {
    let m;
    if ((m = part.match(SEAT_PART))) seat(m[1], m[2], m[3]);
    else if ((m = part.match(RAC_PART))) rac(m[1] || m[2], m[3]);
    else if ((m = part.match(WL_PART))) wl(m[1]);
    else if (COACH_PART.test(part) && /^\d{1,3}$/.test(parts[i + 1] || '')) seat(part, parts[i + 1]);
    else if ((m = part.match(NAME_PART)) && !CLASS_NAMES[part] && !NOT_A_NAME.test(part) && isSeat(parts[i + 1])) name = m[1].trim();
  });
  if (out.length) return out;

  // Email style: labelled coach and berth
  const labelledCoach = text.match(/\b(?:Coach|Cch)\s*[:=]\s*([A-Z0-9]{1,4})\b/i);
  const labelledSeat = text.match(new RegExp(`\\b(?:Berth|Seat|Bth)\\s*(?:No\\.?)?\\s*[:=]\\s*(\\d{1,3})(?:\\s*,?\\s*(?:Mid Berth|Middle|Lower|Upper|Side Lower|Side Upper)?\\s*\\(?\\b(${BERTH_CODE})\\b\\)?)?`, 'i'));
  if (labelledCoach && labelledSeat) {
    seat(labelledCoach[1].toUpperCase(), labelledSeat[1], labelledSeat[2] && labelledSeat[2].toUpperCase());
    return out;
  }

  // Status written in a sentence: "Current Status: WL 12"
  if (lastStatus(text)) return out;

  // Unlabelled and unseparated: "C3 42"
  const loose = text.match(new RegExp(`\\b(${COACH})[\\s\\/]+(\\d{1,3})\\b`));
  if (loose) seat(loose[1], loose[2]);
  return out;
}

function parseTicketText(raw) {
  if (!raw || typeof raw !== 'string' || !raw.trim()) return null;
  // Tables copied from an email or a chat bring their own marks: "Scheduled Departure* :" and "| S2 | 35 |".
  const clean = raw.replace(/\*/g, ''), text = clean.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim(), parts = clean.replace(/\|/g, ',');

  const labelledTrain = text.match(/\b(?:TRN|TRAIN)(?:\s*(?:NO\.?|NUMBER))?(?:\s*\/\s*NAME)?\s*[:=#\-]?\s*(\d{5})\b/i);
  const labelledPnr = text.match(/\bPNR\s*(?:NO\.?|NUMBER)?\s*[:=\-]?\s*(\d{10})\b/i);
  const { from, to } = readRoute(text);
  const hasRoute = !!(from && to);

  // A five-digit number alone appears in OTPs and bank texts, so a ticket needs a second signal.
  const trainNo = labelledTrain ? labelledTrain[1] : hasRoute || labelledPnr ? (text.match(/\b[012]\d{4}\b/) || [])[0] : null;
  if (!trainNo || (!labelledPnr && !hasRoute)) return null;
  const pnr = labelledPnr ? labelledPnr[1] : (text.match(/\b\d{10}\b/) || [])[0] || null;

  const named = text.match(/\b\d{5}\s*[\/\-]\s*([A-Za-z][A-Za-z .]*?)\s*(?=$|[,;]|\b(?:Date|DOJ|From|To|Class|Dep|Coach|PNR|Quota|Transaction|Booking|Boarding)\b)/);
  const trainName = named ? named[1].trim().toUpperCase() : null;

  const travel = withoutBookingTime(text), time = readTime(travel), date = readDate(travel);

  const printedClass = readClass(parts, text, text.search(TABLE_ROW) !== -1);
  const passengers = readPassengers(parts, text, printedClass);
  const first = passengers[0] || null;
  const classCode = printedClass || (first ? classFromCoach(first.coach) : null);

  let status = null;
  if (/\bCANCEL+(?:ED|ATION)\b/i.test(text)) status = { code: 'CAN', number: null };
  else if (first) status = first.status;
  else if (/\b(?:CNF|CONFIRMED)\b/i.test(text)) status = { code: 'CNF', number: null };

  const fare = (text.match(/\bFare\s*[:=]?\s*(?:Rs\.?\s*|₹\s*|INR\s*)?(\d+(?:,\d{2,3})*(?:\.\d+)?)/i) || [])[1] || null;

  const missing = [];
  if (!time) missing.push('time');
  if (!date) missing.push('date');
  if (!from) missing.push('from');
  if (!to) missing.push('to');
  if (!first && !status) missing.push('seat');
  if (!pnr) missing.push('pnr');

  let departureDate = null;
  if (date && time) {
    const [hours, mins] = time.split(':').map(n => parseInt(n, 10));
    departureDate = new Date(date.year, date.month, date.day, hours, mins, 0);
  }

  return {
    trainNo,
    trainName,
    time,
    time12: formatTo12Hour(time),
    fromStn: from,
    toStn: to,
    coach: first ? first.coach : null,
    berthNo: first ? first.berthNo : null,
    berthType: first ? first.berthType : null,
    pnr,
    date: date ? date.label : null,
    dateISO: date ? date.iso : null,
    departureDate,
    status,
    passengers,
    classCode,
    className: classCode ? CLASS_NAMES[classCode] || null : null,
    fare,
    missing
  };
}

// Two pasted tickets would mix into one trip with the wrong seats, so the app refuses them.
function ticketCount(raw) {
  if (!raw || typeof raw !== 'string') return 0;
  const distinct = re => new Set([...raw.matchAll(re)].map(m => m[1])).size;
  return Math.max(distinct(/\bPNR\s*(?:NO\.?|NUMBER)?\s*[:=\-]?\s*(\d{10})\b/gi), distinct(/\bTRN\s*[:=#\-]?\s*(\d{5})\b/gi));
}

function checkExpectationMismatch(parsedTicket, expectedInput) {
  if (!parsedTicket || !expectedInput || expectedInput.trim().length < 3) return { mismatch: false };
  const exp = expectedInput.trim().toUpperCase();
  const digits = (exp.match(/\d{3,5}/) || [])[0];
  // A number decides on its own: 16629 and 16630 are both "Malabar" but run in opposite directions.
  const same = digits
    ? digits.length === 5 ? digits === parsedTicket.trainNo : parsedTicket.trainNo.includes(digits)
    : !parsedTicket.trainName || parsedTicket.trainName.toUpperCase().includes(exp) || exp.includes(parsedTicket.trainName.split(' ')[0].toUpperCase());
  if (same) return { mismatch: false };
  return { mismatch: true, expected: expectedInput.trim(), actualTrainNo: parsedTicket.trainNo, actualTrainName: parsedTicket.trainName };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { parseTicketText, ticketCount, checkExpectationMismatch, getBerthTypeFromNumber, formatTo12Hour, CLASS_NAMES };
}
