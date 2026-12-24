// CI only: gives the simulator build a sample trip and walks through the tabs, so its screenshots show real screens.
const fs = require('fs');

const page = process.argv[2];
// Three hours away, so the Live Activity starts straight away and shows in the last screenshot.
const d = new Date(Date.now() + 3 * 36e5);
const pad = n => String(n).padStart(2, '0');
const sms = `PNR:1234567890,TRN:16630,DOJ:${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${String(d.getFullYear()).slice(2)},SL,CAN-KZK,DP:${pad(d.getHours())}:${pad(d.getMinutes())},Boarding at CAN only,\nANU MENON+1,S2 3,S2 6,\nFare:970\n-IRCTC`;
const seed = `<script>
localStorage.setItem('trainguard_trips_v2', JSON.stringify([{ id: 'ci', raw: ${JSON.stringify(sms)} }]));
setTimeout(() => document.querySelector('#tab-journey').click(), 40000);
setTimeout(() => document.querySelector('#tab-safety').click(), 80000);
// Android's log carries what's on screen, because a screenshot can't be read without a GitHub login.
setInterval(() => console.log('CI screen: ' + (document.querySelector('#sheet .rb .no') || document.querySelector('.view.on .hero-no,.view.on h1') || {}).textContent + ' | ' + (document.querySelector('#sheet h2') || {}).textContent), 3000);
</script>${process.argv[3] === 'plain' ? '<style>*{-webkit-backdrop-filter:none!important;backdrop-filter:none!important;filter:none!important;animation:none!important;transition:none!important}</style>' : ''}`;
fs.writeFileSync(page, fs.readFileSync(page, 'utf8').replace('<head>', `<head>${seed}`));
