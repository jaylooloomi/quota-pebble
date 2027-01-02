// Playwright's waitForFunction does not wait for an async predicate: the promise
// it returns already counts as true. Poll the app state from Node instead.
// label names the wait in the timeout error; a function gets the last state.
async function stateUntil(page,ready,label,timeout=30000){
  const deadline=Date.now()+timeout;let state;
  do{
    state=await page.evaluate(()=>window.quota.getState());
    if(ready(state))return;
    await new Promise(resolve=>setTimeout(resolve,100));
  }while(Date.now()<deadline);
  throw new Error('Timed out after '+timeout+'ms waiting for '+(typeof label==='function'?label(state):label));
}
module.exports={stateUntil};
