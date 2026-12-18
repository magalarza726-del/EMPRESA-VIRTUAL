// Opt-in company-wide gross recruitment cap, independent of technology.
// No change to legacy staffing behavior when annualHireRate is absent.
const own=(o,k)=>Object.hasOwn(o,k);
export function staffingYear(env){
 if(!own(env.scenario,'annualHireRate'))return null;
 const rate=env.scenario.annualHireRate;
 if(rate!==null&&(!Number.isFinite(rate)||rate<0||rate>1))throw Error('Invalid annual hire rate');
 if(env.workforce!=='adaptive-common')throw Error('Annual hire cap requires adaptive-common workforce');
 const year=Math.floor(env.day/365)+1,staff=env.w.reduce((s,w)=>s+w.staff,0);
 const history=env.staffingAudit??=[];let row=history.at(-1);
 if(!row||row.year!==year){
  if(row&&row.endingStaff!==staff)throw Error('Staffing roll-forward mismatch');
  row={year,rate,initialStaff:staff,quota:rate===null?null:Math.floor(staff*rate+1e-9),hires:0,releases:0,blocked:0,endingStaff:staff};
  history.push(row);
 }
 return row;
}
export function canRecruit(row){
 if(!row||row.quota===null||row.hires<row.quota)return true;
 row.blocked++;return false;
}
export function recordStaffChange(row,change){
 if(!row)return;
 if(change===1)row.hires++;
 else if(change===-1)row.releases++;
 else throw Error('Invalid staff change');
 row.endingStaff+=change;
 if(row.quota!==null&&row.hires>row.quota)throw Error('Annual recruitment cap exceeded');
}
export function verifyStaffing(env){
 if(!own(env.scenario,'annualHireRate'))return null;
 const history=env.staffingAudit;
 if(!history?.length)throw Error('Missing staffing audit');
 let hires=0,releases=0;
 for(let i=0;i<history.length;i++){
  const r=history[i];
  if(r.year!==i+1||(i&&history[i-1].endingStaff!==r.initialStaff)||r.initialStaff+r.hires-r.releases!==r.endingStaff||r.quota!==null&&r.hires>r.quota)throw Error('Invalid staffing audit');
  hires+=r.hires;releases+=r.releases;
 }
 if(hires!==env.metrics.hires||releases!==env.metrics.releases||history.at(-1).endingStaff!==env.w.reduce((s,w)=>s+w.staff,0))throw Error('Staffing metrics mismatch');
 return history;
}
