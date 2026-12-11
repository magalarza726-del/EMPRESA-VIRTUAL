import fs from 'node:fs';
import {makeCase} from '../src/v403/design.js';
const c=makeCase({seed:41026,split:'validation',index:5,mode:'random'});
const p=structuredClone(c.profile);
const pick=(obj,keys)=>Object.fromEntries(keys.filter(k=>obj[k]!==undefined).map(k=>[k,obj[k]]));
const company=pick(p,['id','sector','scale','region','budget','laborCost','workingCapital','discountRate','holdingRateDaily','shortageRate','renewableBudget','laborPolicy','initialIri']);
company.warehouses=p.warehouses.map(w=>{
 const out=pick(w,['id','staff','capacity','rackHeightM','routeDistanceM','fixedReadDistanceM','mobileAccess','droneAllowed','leadTimeDays','errorRate','shrinkRate','trainingLevel','reserve','installed']);
 out.products=w.products.map(x=>pick(x,['id','record','price','cost','demand','cv','volume','pack','palletUnits','zone','heightM','metalFraction','liquidFraction','occlusion','weightVariation','bulk','levelMeasurable','uniformWeight','regularGeometry','tags','supplierTags','weekly']));
 out.capacity=Math.max(out.capacity,out.products.reduce((s,x)=>s+x.record*x.volume,0)*1.1);
 return out;
});
fs.writeFileSync(process.argv[2]??'v41-example.json',JSON.stringify({company,catalogue:c.catalogue,workforce:'fixed'},null,2));
