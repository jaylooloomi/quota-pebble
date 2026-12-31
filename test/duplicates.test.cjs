const {test}=require('node:test'),assert=require('node:assert/strict');
const {duplicateAccounts,withFreshest}=require('../dist/duplicates');
const s=(provider,accountKey,more)=>({provider,status:'ready',enabled:true,reading:{accountKey,windows:[]},...more});
const order=['claude','gemini','g2','g3'],find=(providers,visible={})=>duplicateAccounts(providers,order,visible);
test('a second login to the same account is a copy of the first',()=>{
  assert.deepEqual(find({gemini:s('gemini','A'),g2:s('gemini','A'),g3:s('gemini','B')}),{g2:'gemini'});
  assert.deepEqual(find({gemini:s('gemini','B'),g2:s('gemini','A'),g3:s('gemini','A')}),{g3:'g2'});
});
test('nothing is merged without proof, or across services',()=>{
  assert.deepEqual(find({gemini:s('gemini'),g2:s('gemini'),g3:{...s('gemini','A'),reading:null}}),{});
  assert.deepEqual(find({claude:s('claude','A'),gemini:s('gemini','A')}),{});
});
test('merging never hides the only row, or the one that still updates',()=>{
  const pair=(more,visible)=>find({gemini:s('gemini','A',more),g2:s('gemini','A')},visible);
  assert.deepEqual(pair({},{gemini:false}),{});
  assert.deepEqual(pair({enabled:false}),{});
  assert.deepEqual(pair({status:'signed_out'}),{});
  assert.deepEqual(pair({status:'stale'}),{gemini:'g2'});
});
test('a merged row shows the newest reading of its logins, and stays the same account',()=>{
  const at=(minute,used,key,more)=>s('gemini','A',{updatedAt:`2026-12-31T00:${minute}:00Z`,reading:{accountKey:'A',identityKey:key,plan:null,windows:[{usedPercent:used}]},...more});
  const show=(a,b)=>withFreshest({gemini:a,g2:b},{g2:'gemini'}).gemini,old=at('01',1,'main');
  const fresh=show(old,at('15',95,'copy'));assert.deepEqual([fresh.reading.windows[0].usedPercent,fresh.updatedAt,fresh.reading.identityKey],[95,'2026-12-31T00:15:00Z','main']);
  assert.equal(old.reading.windows[0].usedPercent,1);assert.equal(show(at('20',2,'main'),at('15',95,'copy')).reading.windows[0].usedPercent,2);
  assert.equal(show(old,at('15',95,'copy',{status:'stale'})),old);
});
