import {makeCase as oldCase,publicCase as oldPublic,derive,SPLITS,MODES,WORKFORCES} from '../v35/design.js';
import {configure} from '../v401/design.js';
import {referenceEquipment,validateEquipment,physicsKey} from '../v33/catalogue.js';
import {random} from '../engine.js';
export {derive,SPLITS,MODES,WORKFORCES};
export const VERSION='4.0.3-corrected';
export function makeCase(opts){
 const base=oldCase(opts),c=configure(base,'T5');
 // Retain actual original incumbent capital/age; manual reference offers are standardized only in fixed arm.
 if(c.mode==='fixed')c.catalogue=c.catalogue.map(e=>e.family==='manual'&&!e.id.startsWith('installed-')?validateEquipment({...e,price:200,integration:80,annualMaintenance:40,annualLicense:60,trainingFee:50,scanPrice:.002,tagPrice:0,lifeYears:6,removalCost:0,salvageFraction:0}):e);
 // Fixed reference is shared by design. Corrected variable offers remain disjoint.
 c.version=VERSION;return c;
}
export function publicCase(c){return oldPublic(c);}
export function equipmentKey(e){return JSON.stringify([physicsKey(e),e.fleetSize??1]);}
