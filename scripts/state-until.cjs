// Playwright's waitForFunction does not wait for an async predicate: the promise
// it returns already counts as true. Poll the app state from Node instead.
async function stateUntil(page,ready,label,timeout=30000){
  const deadline=Date.now()+timeout;
  do{
    if(ready(await page.evaluate(()=>window.quota.getState())))return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }while(Date.now()<deadline);
  throw new Error('Timed out after '+timeout+'ms waiting for '+label);
}
module.exports={stateUntil};
