const assert=require('node:assert/strict');
const {quote}=require('../site/js/project-calc.js');
const {projects}=require('../export/project-terms.json');
const a={b:'1',f:3,r:2,a:54.23,sector:1};
for(const id of ['42','34','24']){
 const q=quote(a,projects[id]);
 assert.ok(q&&q.months===59);
 assert.equal(q.down+q.monthly*(q.months-1)+q.last,q.total);
 assert.equal(quote(a,projects[id],1).down,q.minDown);
 assert.equal(quote(a,projects[id],1e9).down,q.total);
}
assert.equal(quote(a,projects['42']).ppm,96800);
assert.equal(quote({...a,b:'4'},projects['42']).ppm,92400);
assert.equal(projects['41'],undefined);
console.log('Project calculations passed');
