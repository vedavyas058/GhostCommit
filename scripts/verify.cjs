// Playwright only receives known sample variants, never imported repository scripts.
const { chromium } = require("playwright-core");
const fs = require("fs"), path = require("path");
const base = path.join(__dirname, "..", "sample");
const shell = fs.readFileSync(path.join(base, "index.html"), "utf8");
const original = fs.readFileSync(path.join(base, "cart.js"), "utf8");
const clear = fs.readFileSync(path.join(base,'clear.txt'),'utf8').trim();
const allowed = [
 ["return products.reduce(", "return cart.reduce("],
 ["b.price - a.price", "a.price - b.price"],
 ["item.name.includes(query)", "item.name.toLowerCase().includes(query.toLowerCase())"]
];
function known(text) {
  const normalize=s=>s.replaceAll('\r\n','\n').trimEnd();
  const choices=Array.from({length:8},(_,i)=>allowed.reduce((s,[a,b],j)=>i & (1<<j) ? s.replace(a,b) : s, original));
  return choices.some(v=>normalize(v)===normalize(text)||normalize(v+'\n'+clear)===normalize(text));
}
async function run({before,after,kind,folder}) {
  if(!known(before)||!known(after))throw Error("Only generated sample variants can run here.");
  const browser = await chromium.launch({channel:process.env.GHOST_BROWSER||'chrome',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:600,height:490}});
    page.setDefaultTimeout(4000);
    await page.route('**/*', route=>route.abort());
    const trials=[];
    for (const [tag,code] of [['before',before],['after',after]]) {
      await page.setContent(shell.replace('<script src="cart.js"></script>', ''));
      await page.addScriptTag({content:'(()=>{'+code+'})();'});
      const readTotal=()=>page.locator('#total').innerText();
      const smoke=await readTotal()==='$140' && await page.locator('.row').count()===3;
      let observed,expected;
      if(kind==='clear'){
        const btn=page.locator('#clear');
        if(await btn.count()) await btn.click();
        observed=(await page.locator('.row').count())+' items · '+await readTotal();
        expected='0 items · $0';
      }else if(kind==='total'){
        await page.locator('.row').first().getByRole('button').click();
        observed=await readTotal();expected='$60';
      }else if(kind==='sort'){
        await page.locator('#sort').click();
        observed=(await page.locator('.row span').allTextContents()).join(' → ');
        expected='$24 → $36 → $80';
      }else if(kind==='search'){
        await page.locator('#search').fill('BOTTLE');
        observed=(await page.locator('.row').count())+' match';
        expected='1 match';
      }else throw Error('Unsupported sample');
      await page.screenshot({path:path.join(folder,tag+'.png')});
      trials.push({observed,expected,pass:observed===expected,smoke});
    }
    return trials;
  } finally {await browser.close();}
}
if(require.main===module)run(JSON.parse(fs.readFileSync(0,'utf8'))).then(x=>console.log(JSON.stringify(x))).catch(e=>{console.error(e.message); process.exitCode=1});
module.exports={known};
