// Run against a local GhostCommit server. All API traffic is mocked in the browser.
const {chromium}=require('playwright-core')
const assert=require('node:assert/strict')
;(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true})
 try{
  const page=await browser.newPage()
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  page.setDefaultTimeout(10000)
  const project={id:'p',name:'sample/repo',kind:'github',branch:'main'}
  const item={id:'one',project:'p',title:'Test a change',status:'review',created:1234}
  const result={file:'app.py',line:1,why:'Test review',engine:'Test',diff:'--- a/app.py\n+++ b/app.py\n@@ -1 +1 @@\n-old\n+new',tests:[],ranked:[],changes:null}
  const writes=[]
  await page.route('**/api/**',route=>{
    const r=route.request(),path=new URL(r.url()).pathname
    let json
    if(path==='/api/home')json={projects:[project],history:[item]}
    else if(path==='/api/run/one')json={...item,result}
    else if(path==='/api/run/one/preview'){
      if(!r.postDataJSON().direct)return route.abort()
      json={plan:{target:project.name,source:project.name,base:'main',branch:'main',direct:true,actor:'sample',head:'a'.repeat(40),title:item.title},ticket:'mock'}
    }else if(path==='/api/run/one/publish'){
      writes.push(r.postDataJSON())
      json={...item,result:{...result,published:{target:project.name,branch:'main',url:'#'}}}
    }else return route.abort()
    return route.fulfill({json})
  })
  await page.goto('http://127.0.0.1:5178/')
  const click=name=>page.getByRole('button',{name,exact:true}).first().click()
  await click('Test a change')
  await click('Review GitHub push')
  const dest=page.getByLabel('GitHub destination')
  assert.equal(await dest.inputValue(),'new')
  await dest.selectOption('direct')
  await click('Check destination')
  const send=page.getByRole('button',{name:'Commit directly to main'})
  await send.waitFor()
  assert.ok(await send.isDisabled())
  await page.locator('dialog input[type=checkbox]').check()
  const name=page.locator('dialog input.input')
  await name.fill('sample/repo@wrong')
  assert.ok(await send.isDisabled())
  assert.equal(writes.length,0)
  await name.fill('sample/repo@main')
  await send.click()
  await page.getByText('Published',{exact:true}).waitFor()
  assert.deepEqual(writes,[{ticket:'mock',approve:true,destination:'sample/repo@main'}])
  assert.deepEqual(errors,[])
  console.log('PASS: mock preview, typed destination and one explicit confirmation')
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
