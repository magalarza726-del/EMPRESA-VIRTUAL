// Generate numeric reference priors with their source provenance, not empirical grades.
import fs from 'node:fs';
import {referenceEquipment,featureVector} from '../src/v33/catalogue.js';
import {makeCase} from '../src/v43/design.js';
import {createHash} from 'node:crypto';
const path='data/v33-evidence.json',source=fs.readFileSync(path),evidence=JSON.parse(source);
const anchors=evidence.sources.flatMap(s=>(s.values??[]).map(v=>({source:s.id,type:s.type,url:s.url,supports:s.supports,...v,verifiedInThisAudit:false})));
const unit={price:'USD',integration:'USD',annualMaintenance:'USD/year',annualLicense:'USD/year',tagPrice:'USD/tag',scanPrice:'USD/read',lifeYears:'years',nominalReadsPerSec:'reads/s',effectiveReadsPerSec:'unique reads/s prior',rangeM:'m',setupMinutes:'min',handlingSeconds:'s',verifySeconds:'s',correctionMinutes:'min',travelMps:'m/s',autonomyMinutes:'min',rechargeMinutes:'min',trainingHoursPerWorker:'hours/worker',trainingFee:'USD',installDays:'days',removalCost:'USD',latencyDays:'days',locationErrorM:'m',tagSeconds:'s'};
for(const k of ['readProbability','falsePositiveRate','availability','coverage','operatorFraction','salvageFraction','prevention','metalPenalty','liquidPenalty','occlusionPenalty','relativeMeasurementError'])unit[k]='fraction';
const refs=referenceEquipment();
const catalogue=refs.map(e=>({reference:e.id,family:e.family,platform:e.platform,granularity:e.granularity,fields:Object.entries(featureVector(e)).filter(([k,v])=>typeof v==='number').map(([k,v])=>({parameter:k,value:v,unit:unit[k]??null,grade:'E',source:'src/v33/catalogue.js: referenceEquipment; legacy CAPEX priors from src/catalog.js',industrialValidation:false,relatedAnchors:anchors.filter(a=>a.field===k&&a.supports.some(s=>s.includes(e.family))).map(a=>a.source)}))}));
const sample=[];
for(const mode of ['fixed','random','evidence-informed']){
 const c=makeCase({seed:55026,split:'train',index:0,mode});
 sample.push({mode,company:c.companyId,calibrationSource:c.calibrationSource??c.profile.calibrationSource,scope:'single observed generated case, not inferred distribution',equipment:c.catalogue.map(e=>({id:e.id,reference:e.referenceId,fields:featureVector(e)})),laborPolicy:c.profile.laborPolicy});
}
const report={version:'5.6',industrialCalibration:false,sourceFile:path,sourceSHA256:createHash('sha256').update(source).digest('hex'),sourceStatus:evidence.status,gradeDefinitions:{A:'independent comparable field measurement',B:'experimental paper with comparable conditions',C:'manufacturer specification, not industrial calibration',D:'documented technical estimate',E:'synthetic prior; not independently calibrated'},note:'Legacy reference defaults retain grade E even where a related source exists. Links and numeric anchors copied from repository evidence snapshot, not independently verified today.',catalogue,anchors,sample,evidenceGaps:evidence.evidenceGaps,totals:{equipment:catalogue.length,numericFields:catalogue.reduce((s,e)=>s+e.fields.length,0),independentlyValidatedFields:0}};
fs.writeFileSync(process.argv[2]??'scientific-evidence-inventory.json',JSON.stringify(report,null,2),{flag:'wx'});
console.log('TOMMY_PARAMETER_INVENTORY_OK',JSON.stringify(report.totals));
