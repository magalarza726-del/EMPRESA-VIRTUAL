import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {referenceEquipment,featureVector} from '../src/v33/catalogue.js';
import {makeCase} from '../src/v43/design.js';
import {publicCase} from '../src/v403/design.js';
import {ROOTS,networkCase,actions,request} from '../src/scientific/temporal.js';
const [out]=process.argv.slice(2);if(!out)throw Error('Output required');
const sha=x=>createHash('sha256').update(x).digest('hex');
const evidenceFiles=['data/v33-evidence.json','data/v34-evidence.json','data/v35-evidence.json','data/v515-evidence-register.json','data/v517-literature.json'];
const sources=evidenceFiles.map(path=>({path,sha256:sha(fs.readFileSync(path)),content:JSON.parse(fs.readFileSync(path))}));
const units={price:'USD',cost:'USD/unit',budget:'USD',workingCapital:'USD',wage:'USD/hour',integration:'USD',trainingFee:'USD',annualMaintenance:'USD/year',annualLicense:'USD/year',tagPrice:'USD/tag',scanPrice:'USD/read',removalCost:'USD',trainingHoursPerWorker:'h/worker',lifeYears:'years',ageDays:'days',installDays:'days',latencyDays:'days',interval:'days',days:'days',demandEstimate:'units/day (estimated)',record:'units',staff:'workers',sku:'distinct SKU',skuKey:'identifier',capacity:'m3',volume:'m3/unit',pack:'units/case',palletUnits:'units/pallet',rackHeightM:'m',routeDistanceM:'m',fixedReadDistanceM:'m',heightM:'m',rangeM:'m',locationErrorM:'m',travelMps:'m/s',effectiveReadsPerSec:'unique reads/s prior',nominalReadsPerSec:'reads/s',setupMinutes:'min',handlingSeconds:'s',verifySeconds:'s',correctionMinutes:'min',autonomyMinutes:'min',rechargeMinutes:'min',tagSeconds:'s',shiftMinutes:'min/day',contractMinutes:'min/day',overtimeMinutes:'min/day',pickMinutesPerUnit:'min/unit',pickSetupMinutes:'min',hireHours:'h',releaseHours:'h',minStaff:'workers',leadTimeDays:'days',trainingLevel:'ordinal',zone:'identifier',fleetSize:'devices',initialIriEstimate:'fraction (initial prior)',discountRate:'fraction/year',holdingRateDaily:'fraction/day',errorRate:'event probability prior',shrinkRate:'event probability prior',shortageRate:'fraction of unit price',cv:'coefficient of variation',fraction:'fraction',weeklyDemandProfile:'relative multiplier',targetUtilization:'fraction',erpConstrainedFraction:'fraction',contractMultiplier:'multiplier',overtimeMultiplier:'multiplier',reserve:'fraction',metalFraction:'fraction',liquidFraction:'fraction',occlusion:'fraction',weightVariation:'fraction',readProbability:'fraction',falsePositiveRate:'fraction',availability:'fraction',coverage:'fraction',operatorFraction:'fraction',salvageFraction:'fraction',prevention:'fraction',metalPenalty:'fraction',liquidPenalty:'fraction',occlusionPenalty:'fraction',relativeMeasurementError:'fraction'};
function unit(path,k){if(path.includes('tagFractions')||path.includes('supplierTagFractions'))return 'fraction';if(path.includes('weeklyDemandProfile'))return 'relative multiplier';if(k==='price'&&path.includes('products'))return 'USD/unit';return units[k]??null;}
const groups=new Map();
function walk(v,path,ctx){
 if(v===null){return;}if(Array.isArray(v)){for(const x of v)walk(x,path+'[]',ctx);return;}
 if(typeof v==='object'){for(const [k,x] of Object.entries(v))walk(x,path?path+'.'+k:k,ctx);return;}
 const k=path.split('.').at(-1).replace(/\[\]/g,''),key=ctx+'|'+path,old=groups.get(key)??{context:ctx,path,type:typeof v,unit:typeof v==='number'?unit(path,k):null,observations:0,min:null,max:null,examples:[]};
 old.observations++;
 if(typeof v==='number'){if(!Number.isFinite(v))throw Error('Nonfinite '+path);old.min=old.min===null?v:Math.min(old.min,v);old.max=old.max===null?v:Math.max(old.max,v);}
 else if(old.examples.length<6&&!old.examples.includes(v))old.examples.push(v);
 groups.set(key,old);
}
for(const [i,seed] of ROOTS.entries())for(const mode of ['fixed','random','evidence-informed']){
 const c=makeCase({seed,split:'train',index:i+5,mode});
 walk(publicCase(c),'','observable:'+mode);
 for(const e of c.catalogue)walk(featureVector(e),'','catalogue:'+mode);
}
const refs=referenceEquipment().map(e=>({reference:e.id,fields:Object.entries(featureVector(e)).filter(([k,v])=>typeof v==='number').map(([k,v])=>({parameter:k,value:v,unit:unit('equipment.'+k,k),grade:'E',source:'src/v33/catalogue.js and legacy reference priors',industrialCalibration:false}))}));
const fields=[...groups.values()].map(x=>({...x,grade:'E',source:x.context.startsWith('catalogue')?'src/v33/catalogue.js; sampled market priors':'src/v34/design.js, src/v35/design.js, src/v33/profile.js, src/v401/design.js, src/v32/enterprise.js; generated observables',scope:'Observed range in nine generated samples only; NOT distribution support or empirical confidence interval',relatedEvidence:'See evidence source snapshots; no numerical value upgraded to field grade without compatible measurement'}));
const unknown=fields.filter(x=>x.type==='number'&&!x.unit).map(x=>({context:x.context,path:x.path}));
const report={version:'5.24',gradeDefinitions:{A:'independent comparable field observation',B:'published empirical result under stated conditions',C:'manufacturer specification',D:'documented engineering estimate',E:'synthetic prior'},refs,fields,unknownNumericUnits:unknown,sources,totals:{references:refs.length,referenceNumericFields:refs.reduce((s,x)=>s+x.fields.length,0),generatedFieldPaths:fields.length,unclassifiedNumericUnitPaths:unknown.length,independentlyFieldValidatedReferenceValues:0},coverageLimit:'Inventory of reference technology values and observed public schema, not every constant inside simulator source; real M5 profiles available from V5.17 separate archive, not a new industrial calibration.',commit:process.env.GITHUB_SHA??null};
fs.writeFileSync(out,JSON.stringify(report,null,2),{flag:'wx'});console.log('V524_EVIDENCE_OK',JSON.stringify(report.totals));
