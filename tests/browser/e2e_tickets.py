"""Adding, typing, correcting and sharing tickets, in a real browser with a controlled clock."""
import atexit, datetime, json, pathlib, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

REPO = pathlib.Path(__file__).resolve().parents[2]
BASE = sys.argv[1] if len(sys.argv) > 1 else None
if not BASE:
    PORT = 4191
    server = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORT), '--directory', str(REPO / 'public')], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    atexit.register(server.kill)
    BASE = f'http://localhost:{PORT}/'
    for _ in range(50):
        try: urllib.request.urlopen(BASE, timeout=1); break
        except Exception: time.sleep(.1)

NOW = datetime.datetime(2026, 11, 16, 14, 10, tzinfo=datetime.timezone(datetime.timedelta(hours=5, minutes=30)))
sms = lambda seat, time='DP:20:55,': f'PNR:1234567890,TRN:16630,DOJ:16-11-26,SL,CAN-KZK,{time}Boarding at CAN only,\n{seat}\nFare:985,C Fee:11.8+PG\n-IRCTC'
EMAIL = '\n'.join(['PNR No. : 1234567890', 'Train No. / Name : 16630 / MALABAR EXP', 'Quota : GENERAL (GN)', 'Date & Time of Booking : 10-Nov-2026 10:02:41 HRS', 'Class : SLEEPER CLASS (SL)', 'From : KANNUR (CAN)', 'Date of Journey : 16-Nov-2026',
    'To : KAZHAKUTTAM (KZK)', 'Boarding At : KANNUR (CAN)', 'Date Of Boarding : 16-Nov-2026', 'Scheduled Departure* : 16-Nov-2026 20:55', 'Reservation Up to : KAZHAKUTTAM (KZK)', 'Scheduled Arrival : 17-Nov-2026 07:25', '1 ANU MENON 30 Female N/A CNF S2 35'])
ANDROID = """window.__h={};window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'android',Plugins:{SharedText:{
  take:async()=>{const t=window.__t;window.__t=undefined;return t===undefined?{}:{text:t}},addListener:(n,f)=>{window.__h[n]=f}}}};window.__t=%s;"""
checks, errors = [], []
def ok(name, cond, note=''): checks.append((name, bool(cond), str(note)[:300]))

with sync_playwright() as p:
    b = p.chromium.launch(headless=True)
    def start(init=None, sw='block', **kw):
        c = b.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, timezone_id='Asia/Kolkata', service_workers=sw, permissions=['clipboard-read', 'clipboard-write'], **kw)
        c.clock.set_fixed_time(NOW)
        if init: c.add_init_script(init)
        pg = c.new_page()
        pg.on('pageerror', lambda e: errors.append(str(e)[:220]))
        pg.goto(BASE, wait_until='load'); pg.wait_for_load_state('networkidle'); pg.wait_for_timeout(300)
        return c, pg
    text = lambda pg, sel='.view.on': pg.locator(sel).first.inner_text()
    def tap(pg, sel):
        pg.locator(sel).first.evaluate("e=>e.scrollIntoView({block:'center',behavior:'instant'})"); pg.locator(sel).first.click(timeout=4000); pg.wait_for_timeout(200)
    def paste(pg, ticket):
        tap(pg, '.dock [data-act="add"]'); pg.wait_for_timeout(300); pg.locator('#tkt').fill(ticket); tap(pg, '#sheet [data-act="readTicket"]')
    def save(pg): tap(pg, '#sheet [data-act="readYes"]'); pg.wait_for_timeout(450)
    def last(pg): return pg.evaluate("""()=>{const g=window.__tg,t=g.tripOf(g.recs[g.recs.length-1]);return {n:g.recs.length,no:t.trainNo,from:t.fromStn,to:t.toStn,time:t.time,date:t.dateISO,coach:t.coach,berth:t.berthNo,st:t.status&&t.status.code,num:t.status&&t.status.number,pf:t.platform,pax:t.passengers.map(x=>x.name+' '+x.coach+' '+x.berthNo)}}""")
    has = lambda got, **want: all(got[k] == v for k, v in want.items())

    # First screen
    c, pg = start(); t = text(pg)
    ok('First screen: languages, then two ways to add a ticket', t.find('മലയാളം') < t.find('Paste my ticket SMS') < t.find('Type my ticket'), t)
    ok('The website promises a calendar alert, not an alarm', 'calendar alert' in t and 'alarm' not in t.lower(), t); c.close()
    c, pg = start(locale='ml-IN'); ok("It starts in the phone's own language", pg.evaluate('window.__tg.state.lang') == 'ml'); c.close()

    # A status it reads, and one it can't
    c, pg = start(); paste(pg, sms('ANU MENON,TQWL/28,')); ok('A Tatkal waitlist warns at read-back', "can't board" in text(pg, '#sheet')); save(pg); t = text(pg)
    ok('...and on the pass, with no leave-by time', "You don't have a seat yet" in t and 'Leave by' not in t and has(last(pg), st='WL', num=28), t)
    paste(pg, sms('ANU MENON,CNF/S2/35/UB,')); save(pg); ok('When it clears, the same trip gets the berth', has(last(pg), n=1, st='CNF', coach='S2', berth='35'), last(pg)); c.close()
    c, pg = start(); paste(pg, sms('ANU MENON,??,')); save(pg); t = text(pg)
    ok('A status it cannot read asks, and gives no leave-by time', 'Is your ticket confirmed?' in t and 'Leave by' not in t, t)
    tap(pg, '.view.on .next'); pg.wait_for_timeout(300); ok('Tapping it opens the form, already filled in', pg.locator('#tyNo').input_value() == '16630' and pg.locator('#tyFrom').input_value() == 'CAN')
    pg.locator('#tyCoach').fill('s2'); pg.locator('#tyBerth').fill('35'); tap(pg, '[data-act="formCheck"]'); save(pg)
    ok('The correction completes the same trip', has(last(pg), n=1, st='CNF', coach='S2', berth='35') and 'as you typed it' in text(pg), last(pg)); c.close()

    # The confirmation email, then a message with nothing in it
    c, pg = start(); paste(pg, EMAIL); save(pg)
    ok('The IRCTC email is read whole', has(last(pg), **{'from': 'CAN', 'to': 'KZK', 'time': '20:55', 'date': '2026-11-16', 'coach': 'S2', 'berth': '35'}), last(pg))
    pg.evaluate("window.__tg.recs[0].platform='2'"); paste(pg, 'PNR:1234567890 Train 16630 update from IRCTC'); t = text(pg, '#sheet')
    ok('A poor message says what it keeps', 'stay as you saved them: Leaves, Date, Route, Seat' in t, t); save(pg)
    ok('...and the good trip is untouched', has(last(pg), n=1, time='20:55', berth='35', pf='2'), last(pg)); c.close()

    # Paste button, then Type my ticket
    c, pg = start(); pg.evaluate('t=>navigator.clipboard.writeText(t)', sms('ANU MENON,S2 3,')); tap(pg, '.view.on [data-act="add"]'); pg.wait_for_timeout(500); tap(pg, '[data-act="pasteClip"]'); pg.wait_for_timeout(200)
    ok('One tap on Paste reads the ticket', 'Is this your train?' in text(pg, '#sheet')); c.close()
    c, pg = start(); tap(pg, '.view.on [data-act="typeTicket"]'); pg.wait_for_timeout(500); tap(pg, '[data-act="formCheck"]'); t = text(pg, '#sheet')
    ok('An empty form says what each part needs', all(s in t for s in ['5-digit train number', 'get on and where', 'Choose a date', 'like S2 or B1']), t)
    pg.locator('#tyNo').type('20633'); ok('Typing the number keeps the keyboard', pg.evaluate("document.activeElement.id") == 'tyNo')
    pg.locator('#tyFrom').select_option('CAN'); pg.locator('#tyTo').select_option('TVC'); ok("The time comes from the timetable, and says so", pg.locator('#tyTime').input_value() == '15:30' and 'Filled in from the timetable' in text(pg, '#sheet'))
    ok('You can only get off after you get on', pg.locator('#tyTo option[value="KGQ"]').count() == 0)
    pg.locator('#tyDate').fill('2026-11-17'); tap(pg, '#sheet [data-v="WL"]'); pg.locator('#tyNum').fill('12'); tap(pg, '[data-act="formCheck"]')
    ok('A typed waitlist gets the same warning', "can't board" in text(pg, '#sheet')); save(pg); ok('...and no seat', has(last(pg), no='20633', st='WL', num=12, coach=None, time='15:30'), last(pg)); c.close()
    c, pg = start(); tap(pg, '.view.on [data-act="typeTicket"]'); pg.wait_for_timeout(500); pg.locator('#tyNo').type('19999'); ok('A train outside the timetable can still be typed', "isn't in our timetable" in text(pg, '#sheet'))
    pg.locator('#tyFrom').fill('raipur'); pg.wait_for_timeout(100); tap(pg, '#sg-tyFrom button'); pg.locator('#tyTo').fill('howrah'); pg.wait_for_timeout(100); tap(pg, '#sg-tyTo button')
    pg.locator('#tyDate').fill('2026-11-17'); pg.locator('#tyTime').fill('20:10'); pg.locator('#tyCoach').fill('B1'); pg.locator('#tyBerth').fill('12'); tap(pg, '[data-act="formCheck"]'); save(pg)
    ok('...with stations found by name', has(last(pg), **{'no': '19999', 'from': 'R', 'to': 'HWH', 'time': '20:10', 'coach': 'B1', 'berth': '12'}), last(pg)); c.close()

    # Edits
    c, pg = start(); paste(pg, sms('ANU MENON,S2 3,\nRAVI MENON,S2 4,')); save(pg); tap(pg, '.view.on [data-act="editTrip"]'); pg.wait_for_timeout(400); pg.locator('#tyBerth').fill('7'); tap(pg, '[data-act="formCheck"]'); save(pg)
    ok('Correcting one passenger leaves the other alone', last(pg)['pax'] == ['ANU MENON S2 7', 'RAVI MENON S2 4'], last(pg)); c.close()

    # Shared from Messages
    c, pg = start(ANDROID % json.dumps(sms('ANU MENON,S2 3,'))); ok('Android: a shared ticket opens at the read-back', 'Is this your train?' in text(pg, '#sheet'))
    ok('...and nothing is saved before a yes', pg.evaluate('window.__tg.recs.length') == 0)
    pg.evaluate("window.__t='';window.__h.shared()"); pg.wait_for_timeout(400); ok('A share with no text says so', 'no text in it' in text(pg, '#sheet')); c.close()
    c, pg = start(sw='allow'); pg.evaluate("navigator.serviceWorker.ready.then(()=>1)"); pg.wait_for_timeout(1200); pg.reload(wait_until='load'); pg.wait_for_timeout(700)
    pg.evaluate("""t=>{const f=document.createElement('form');f.method='POST';f.enctype='multipart/form-data';f.action='./share';const i=document.createElement('textarea');i.name='text';i.value=t;f.append(i);document.body.append(f);f.submit()}""", sms('ANU MENON,S2 3,')); pg.wait_for_timeout(1800)
    ok('Installed website: a shared ticket reaches the page on the phone', 'Is this your train?' in text(pg, '#sheet'))
    ok('...and leaves nothing in the address or the cache', 'PNR' not in pg.url and 'shared' not in pg.url and not pg.evaluate("caches.has('trainguard-share')"), pg.url); c.close()
    b.close()

print('Page errors:', errors[:8] or 'none')
fails = [c for c in checks if not c[1]]
for name, good, note in fails: print('FAIL', name, f'[{note}]' if note else '')
print(f'{len(checks) - len(fails)}/{len(checks)} checks passed')
sys.exit(1 if fails or errors else 0)
