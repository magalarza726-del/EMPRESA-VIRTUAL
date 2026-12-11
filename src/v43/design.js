import {makeCase as corrected,derive} from '../v403/design.js';
import {random} from '../engine.js';
export {VERSION,SPLITS,MODES,WORKFORCES,derive,equipmentKey} from '../v403/design.js';
// At large indices V3.4 deterministically clipped almost all incumbent ages to end of life.
// Use a predeclared, paired age draw; preserve actual simulator and catalogue.
export function makeCase(opts){
 const c=corrected(opts),r=random(derive(opts.seed,'v43-incumbent-age',opts.split,opts.index)),byId=new Map(c.catalogue.map(e=>[e.id,e]));
 for(const w of c.profile.warehouses)for(const d of w.installed){
  const e=byId.get(d.equipmentId);d.ageDays=Math.floor(r()*e.lifeYears*365);
 }
 return c;
}
