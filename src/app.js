import {makeCatalogue} from "./catalog.js";
import {generateCompanies,simulate,baselineComparison} from "./engine.js";
import {generateCalibratedCompanies,CENSUS_SUSB_2022,PUBLIC_DEMAND_SOURCES} from "./calibration.js";
import {technologyEvidence,technologyEvidenceAudit,EVIDENCE_SOURCES} from "./evidence.js";
import {makeScientificPdf,pdfFileName} from "./pdf.js";
import {analyzeTechnologyTrialCSV} from "./technology-trials.js";
import {FEATURES,START_WEIGHTS,utility,featureVector,selectByWeights,formulaString} from "./selection.js";
import {pickForModel} from "./trainer.js";
import {pickBatchStrategy} from "./batch.js";
import {safeStorage,persistProject,downloadFile,flattenCSV,parseCSV,inferDemandCSV,modelReportMarkdown,storeLargeBatch,loadLargeBatch} from "./data.js";

const $=(id)=>document.getElementById(id);
const $$=(selector,scope=document)=>Array.from(scope.querySelectorAll(selector));
const money=x=>new Intl.NumberFormat("es-EC",{style:"currency",currency:"USD",maximumFractionDigits:0}).format(Number(x)||0);
const num=(x,d=2)=>Number(x||0).toLocaleString("es-EC",{maximumFractionDigits:d});
const pct=(x,d=1)=>num(x*100,d)+"%";
const safe=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const baseCompanies=generateCalibratedCompanies(10000,2026);
const persisted=safeStorage();
const state={
 companies:baseCompanies,
 catalogue:Array.isArray(persisted.catalogue)&&persisted.catalogue.length>0?persisted.catalogue:makeCatalogue(),
 imported:Array.isArray(persisted.imported)?persisted.imported:[],
 selectedCompany:(persisted.selectedCompany||"EV-00001").replace(/^EV-0*(\d+)$/,(m,n)=>"EV-"+String(n).padStart(5,"0")),
 selectedTech:Array.isArray(persisted.selectedTech)?persisted.selectedTech:["cycle"],
 weights:Array.isArray(persisted.weights)&&persisted.weights.length===FEATURES.length?persisted.weights.slice():START_WEIGHTS.slice(),
 model:persisted.model||null,trainOutput:persisted.trainOutput||null,
 autoBatch:persisted.autoBatch||null,autoProgress:null,technologyTrials:persisted.technologyTrials||null,
 sim:persisted.sim||null,comparisons:persisted.comparisons||[],
 validation:persisted.validation||null,testRun:Boolean(persisted.testRun),
 importResult:persisted.importResult||null,editorId:null,worker:null,workerJob:null,
 view:"dashboard"};
state.companies.push(...state.imported);
let toastTimer;
let startupTimer=null,heartbeatTimer=null,workerReady=false,workerAcknowledged=false,workerLastMessage=0;
const WORKER_VERSION="2.0.0";
function clearWorkerMonitors(){
 if(startupTimer!==null){clearTimeout(startupTimer);startupTimer=null;}
 if(heartbeatTimer!==null){clearInterval(heartbeatTimer);heartbeatTimer=null;}
}
function workerFailure(message){
 const current=state.workerJob;
 clearWorkerMonitors();
 if(state.worker){state.worker.terminate();state.worker=null;}
 setBusy(false);
 if(current==="auto"){
  state.autoProgress={stage:"failed",method:"error",step:0,total:10000,error:message};
  renderAutoBatch();
 }
 notify(message);
 console.error("Inventory Research Lab Worker:",message);
}
function watchWorkerStartup(){
 startupTimer=setTimeout(()=>{
  if(state.workerJob&&!workerReady)workerFailure("El motor no cargó (posible caché antigua o bloqueo del navegador). Actualiza con Ctrl+F5 e inténtalo de nuevo.");
  else if(state.workerJob&&!workerAcknowledged)workerFailure("El motor cargó, pero no aceptó el experimento. Actualiza con Ctrl+F5 e inténtalo de nuevo.");
 },12000);
 heartbeatTimer=setInterval(()=>{
  if(state.workerJob!=="auto"||!workerAcknowledged)return;
  const seconds=Math.floor((Date.now()-workerLastMessage)/1000);
  if(seconds>=25){
   $("auto-phase").textContent="Cálculo prolongado · sin progreso reciente";
   $("auto-detail").textContent="El motor confirmó el experimento, pero lleva "+seconds+" s sin informar avances. Puedes detenerlo; prueba con menos SKU o días si continúa.";
   $("auto-badge").textContent="SIN AVANCES";
  }
 },5000);
}

function notify(s){$("toast").textContent=s;$("toast").classList.add("visible");clearTimeout(toastTimer);toastTimer=setTimeout(()=>$("toast").classList.remove("visible"),4200);}
function persist(){
 const {companies,worker,workerJob,view,editorId,comparisons,autoProgress,...data}=state;
 const small={...data,autoBatch:data.autoBatch?{...data.autoBatch,results:undefined,models:undefined,discovery:undefined}:null,comparisons};
 const ok=persistProject(small);
 if(!ok)console.warn("Local storage unavailable/too large; export JSON to save.");
}
function company(){return state.companies.find(c=>c.id===state.selectedCompany)||state.companies[0];}
function go(view){
 if(!$("view-"+view))view="dashboard";
 state.view=view;
 $$(".view").forEach(v=>v.classList.toggle("active",v.id==="view-"+view));
 $$(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.view===view));
 const label={dashboard:"RESUMEN GENERAL",companies:"EMPRESAS VIRTUALES",technologies:"TECNOLOGÍAS",simulator:"SIMULADOR IRI",research:"ENTRENAMIENTO IA",formula:"LABORATORIO DE FÓRMULAS",validation:"VALIDACIÓN",reports:"RESULTADOS Y EXPORTACIÓN"};
 $("crumb").textContent=label[view];
 document.title=label[view]+" · Inventory Research Lab";
 $("sidebar").classList.remove("open");
 window.scrollTo({top:0,behavior:"instant"});
 if(view==="dashboard")renderDashboard();
 if(view==="companies")renderCompanies();
 if(view==="technologies")renderTechnologies();
 if(view==="simulator")renderSimulator();
 if(view==="research"){renderResearch();renderAutoBatch();}
 if(view==="formula")renderFormula();
 if(view==="validation")renderValidation();
 if(view==="reports")renderReports();
}
function showState(message){$("worker-state").innerHTML='<span class="status-light"></span>'+safe(message);}
function modelName(){return !state.model?"Sin entrenar":({evolution:"Evolutivo",bayes:"Bayes",bandit:"Bandit contextual",portfolio:"Portafolio autónomo",none:"Sin monitoreo"}[state.model.mode]||"Modelo");}
function renderDashboard(){
 $("d-company-count").textContent=num(state.companies.length,0);
 $("d-tech-count").textContent=num(state.catalogue.length,0);
 $("d-model").textContent=modelName();
}
function renderCompanyOptions(){
 for(const id of ["sim-company","formula-company"]){
  const el=$(id),old=el.value||state.selectedCompany;
  const choice=state.companies.find(c=>c.id===old),visible=state.companies.slice(0,250);
  if(choice&&!visible.includes(choice))visible.push(choice);
  el.innerHTML=visible.map(c=>'<option value="'+safe(c.id)+'">'+safe(c.id+" · "+c.sector+" · "+c.scale)+'</option>').join("");
  el.value=choice?choice.id:visible[0]?.id;
 }
}
function renderCompanies(){
 const filter=$("company-search").value.toLowerCase().trim(),scale=$("company-scale").value;
 const filtered=state.companies.filter(c=>(!scale||c.scale===scale)&&(!filter||(c.id+" "+c.sector+" "+c.name).toLowerCase().includes(filter)));
 $("n-train").textContent=num(state.companies.filter(c=>c.split==="train").length,0);
 $("n-validation").textContent=num(state.companies.filter(c=>c.split==="validation").length,0);
 $("n-test").textContent=num(state.companies.filter(c=>c.split==="test").length,0);
 $("company-table").innerHTML=filtered.slice(0,45).map(c=>'<tr><td><button class="select-company" data-company="'+safe(c.id)+'">'+safe(c.id)+'</button></td><td>'+safe(c.sector)+'</td><td>'+safe(c.scale)+'</td><td>'+money(c.budget)+'</td><td>'+safe(c.split)+'</td></tr>').join("")||'<tr><td colspan="5">No hay coincidencias.</td></tr>';
 $("company-count-label").textContent="Mostrando "+Math.min(45,filtered.length)+" de "+filtered.length+" perfiles filtrados.";
 const c=company();
 const rows=[["Sector",c.sector],["Tamaño",c.scale],["SKU",num(c.skuCount,0)],["Presupuesto",money(c.budget)],["Error transaccional",pct(c.errorRate,2)],["Merma/día",pct(c.shrinkRate,3)],["Variabilidad",num(c.volatility)],["Plazo proveedor",c.leadTimeDays+" días"],["Conjunto",c.split],["Origen",c.source]];
 $("company-detail").innerHTML='<h3 class="company-detail-heading">'+safe(c.id)+'</h3><span class="company-source">'+safe(c.source==="synthetic"?"Generación sintética":"Ventas importadas · parámetros complementarios sintéticos")+'</span>'+
 '<div class="detail-grid">'+rows.map(x=>'<div><span>'+safe(x[0])+'</span><strong>'+safe(x[1])+'</strong></div>').join("")+'</div>'+
 '<div class="action-row"><button class="button primary" id="company-test">Simular esta empresa ↗</button></div>';
 $("company-test").onclick=()=>{renderCompanyOptions();$("sim-company").value=c.id;go("simulator");};
 if(state.importResult){$("csv-result").innerHTML='<strong>'+safe(state.importResult.storeCount)+" establecimientos importados</strong> · "+safe(state.importResult.rowsRead)+" registros válidos en el archivo. Serie histórica usada como referencia; IRI y costos adicionales permanecen sintéticos.";}
}
function renderTechnologies(){
 const filter=$("tech-search").value.toLowerCase().trim(),family=$("tech-family").value;
 const data=state.catalogue.filter(t=>(!family||t.family===family)&&(!filter||(t.name+" "+t.sensor+" "+t.platform).toLowerCase().includes(filter)));
 const icons={audit:"◎",identification:"⌗",vision:"◈",robot:"♙",geometry:"▱",weighing:"≡",bulk:"≋",location:"⌾",process:"⋈",control:"⊘"};
 $("tech-grid").innerHTML=data.map(t=>{
 const selected=state.selectedTech.includes(t.id),isNone=t.id==="none";
 return '<article class="tech-card '+(selected?"selected":"")+'"><div class="tech-card-head"><div class="tech-icon">'+(icons[t.family]||"◈")+'</div><span class="chip">'+safe(t.platform)+'</span></div>'+
 '<h3>'+safe(t.name)+'</h3><div class="sub">'+safe(t.sensor)+" · "+safe(t.granularity)+" · "+safe(t.correction)+'</div>'+
 '<div class="specs"><div><span>Exactitud</span><strong>'+pct(t.accuracy)+'</strong></div><div><span>Cobertura</span><strong>'+pct(t.coverage)+'</strong></div><div><span>Frecuencia</span><strong>'+num(t.frequencyDays,0)+' d</strong></div><div><span>Latencia</span><strong>'+num(t.latencyDays,0)+' d</strong></div><div><span>Inversión inicial</span><strong>'+money(t.capex)+'</strong></div><div><span>Costo / día</span><strong>'+money(t.dailyCost)+'</strong></div></div>'+
 '<div class="actions"><button data-tech-edit="'+safe(t.id)+'">Editar parámetros</button>'+(isNone?"":'<button class="'+(selected?"is-selected":"")+'" data-tech-toggle="'+safe(t.id)+'">'+(selected?"✓ Seleccionada":"+ Seleccionar")+'</button>')+'</div></article>';
 }).join("");
 $("selected-tech-label").textContent=state.selectedTech.length?state.selectedTech.map(id=>state.catalogue.find(t=>t.id===id)?.name||id).join(" + "):"Ninguna tecnología seleccionada para el escenario personalizado.";
 renderTechnologyEvidence();
}
function renderTechnologyEvidence(){
 const audit=technologyEvidenceAudit(state.catalogue);
 const sample=state.catalogue.filter(t=>t.id!=="none").slice(0,12);
 $("tech-evidence-panel").innerHTML='<strong>'+audit.catalogueCount+' tecnologías, '+audit.totalAuditedFields+
 ' campos de evaluación.</strong> Mediciones numéricas comparables verificadas externamente: '+
 audit.numericalValuesEmpiricallyVerified+'. <br>Las tasas de exactitud, cobertura, frecuencia, latencia y costos del catálogo aún son hipótesis.'+
 '<div class="tech-source-links">'+EVIDENCE_SOURCES.map(src=>
 '<a href="'+safe(src.url)+'" target="_blank" rel="noopener noreferrer">'+safe(src.name)+' ↗</a>').join(" · ")+"</div>";
 if(state.technologyTrials?.technologies?.length){
   $("tech-trials-result").innerHTML=state.technologyTrials.technologies.map(t=>
     '<div><strong>'+safe(t.id)+'</strong>: '+t.validRead+' lecturas comparables, exactitud '+
     (t.accuracy==null?"No medida":pct(t.accuracy))+', cobertura '+(t.coverage==null?"No medida":pct(t.coverage))+
     ', latencia '+(t.latencyDays==null?"No medida":num(t.latencyDays,3)+" días")+
     ' · '+safe(t.validationStatus)+'</div>').join("");
 }
}
async function importTechnologyTrial(file){
 if(!file)return;
 try{
  if(file.size>25*1024*1024)throw Error("Máximo 25 MB por archivo.");
  const rows=parseCSV(await file.text());
  state.technologyTrials=analyzeTechnologyTrialCSV(rows);
  // Audit readings are reported; never silently change the technology catalogue.
  persist();renderTechnologyEvidence();
  notify("Ensayos importados. Revisa el tamaño de muestra y su procedencia.");
 }catch(err){notify("Error importando auditoría: "+err.message);}
}
function exportScientificReport(){
 if(!state.autoBatch?.analysis){notify("Ejecuta o importa primero un lote validado.");return;}
 try{
  const bytes=makeScientificPdf(state.autoBatch,{
    sources:[CENSUS_SUSB_2022,...PUBLIC_DEMAND_SOURCES,...EVIDENCE_SOURCES],
    evidence:technologyEvidenceAudit(state.catalogue)});
  downloadFile(pdfFileName(state.autoBatch),bytes,"application/pdf");
  notify("Reporte PDF generado con validación, fuentes y limitaciones.");
 }catch(err){notify("No se pudo generar el PDF: "+err.message);console.error(err);}
}
function editTechnology(id){
 const t=state.catalogue.find(v=>v.id===id);if(!t)return;
 state.editorId=id;$("dialog-title").textContent=t.name;
 for(const [key,value] of Object.entries(t)){
  const el=$("tech-form").elements.namedItem(key);
  if(el)el.value=value;
 }
 $("technology-dialog").showModal();
}
function renderSimulator(){
 renderCompanyOptions();$("sim-company").value=state.selectedCompany;
 $("sim-budget").value=company().budget;
 if(state.sim)displaySimulation();
}
function readSimConfig(){
 const selected=state.companies.find(c=>c.id===$("sim-company").value)||company();
 state.selectedCompany=selected.id;
 return {company:selected,catalogue:state.catalogue,days:Math.min(730,Math.max(14,Number($("sim-days").value)||120)),
 skuLimit:Math.min(2000,Math.max(5,Number($("sim-skus").value)||64)),
 seed:Math.floor(Number($("sim-seed").value)||2026),budget:Math.max(0,Number($("sim-budget").value)||0),
 eventLog:true,includeProducts:true};
}
function simTechIds(s,cfg){
 return {none:[],manual:["manual"],cycle:["cycle"],rfid:["rfid_hand"],camera:["cam_fixed"],hybrid:["cycle","rfid_hand"],
 custom:state.selectedTech,model:pickBatchStrategy(cfg.company,state.catalogue,state.model,{days:cfg.days})}[s]||[];
}
function runSimulator(){
 const cfg=readSimConfig(),strategy=$("sim-strategy").value;
 const button=$("sim-run");button.disabled=true;button.textContent="Procesando…";
 try{
  if(strategy==="compare"){
   state.comparisons=baselineComparison(cfg.company,state.catalogue,cfg);
   state.sim=state.comparisons.reduce((best,c)=>!best||c.profit>best.profit?c:best,null);
   notify("Comparación ejecutada: "+state.comparisons.length+" políticas.");
  }else{
   const technologyIds=simTechIds(strategy,cfg);
   state.sim=simulate({...cfg,technologyIds});
   state.comparisons=[];
   notify("Simulación completada con semilla "+cfg.seed+".");
  }
  persist();displaySimulation();renderReports();renderDashboard();
 }catch(e){notify("Error de simulación: "+e.message);console.error(e);}
 finally{button.disabled=false;button.textContent="▶ Ejecutar simulación";}
}
function lineChart(id,data,series){
 const target=$(id);if(!target)return;
 if(!data||data.length<2){target.innerHTML='<div class="chart-empty">El gráfico aparecerá cuando haya al menos dos observaciones.</div>';return;}
 const w=760,h=260,l=54,rr=18,t=14,b=37,values=data.flatMap(d=>series.map(s=>Number(d[s.key])||0));
 let min=Math.min(...values),max=Math.max(...values);
 if(min===max){min-=1;max+=1;}
 const pad=(max-min)*0.12;min-=pad;max+=pad;
 const xp=i=>l+(w-l-rr)*i/(data.length-1),yp=v=>t+(h-t-b)*(max-v)/(max-min);
 let lines="";
 for(let z=0;z<=4;z++){
  const y=t+(h-t-b)*z/4,val=max-(max-min)*z/4;
  lines+='<line x1="'+l+'" y1="'+y+'" x2="'+(w-rr)+'" y2="'+y+'" stroke="#ebf0ed" stroke-width="1"/><text x="'+(l-8)+'" y="'+(y+3)+'" text-anchor="end" font-size="10" fill="#96a5a0">'+safe(num(val,0))+'</text>';
 }
 for(let z=0;z<=4;z++){
  const idx=Math.min(data.length-1,Math.round((data.length-1)*z/4));
  lines+='<text x="'+xp(idx)+'" y="'+(h-10)+'" text-anchor="middle" font-size="10" fill="#8c9e98">'+safe(String(data[idx].day??data[idx].generation??idx))+'</text>';
 }
 for(const s of series){
  const points=data.map((v,i)=>xp(i).toFixed(1)+","+yp(Number(v[s.key])||0).toFixed(1)).join(" ");
  lines+='<polyline points="'+points+'" fill="none" stroke="'+s.color+'" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>';
 }
 target.innerHTML='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+" "+h+'" role="img" aria-label="Series temporales del experimento">'+lines+"</svg>";
}
function displaySimulation(){
 const r=state.sim;if(!r)return;
 $("sim-placeholder").hidden=true;$("sim-results").hidden=false;
 const data=[["Beneficio simulado",money(r.profit),"Ingresos − costo de ventas y operación"],["IRI media absoluta",num(r.iriMAE),"Unidades por SKU y día"],["Nivel de servicio",pct(r.serviceLevel),"Unidades atendidas / demandadas"],["Cobertura realizada",pct(r.coveredFraction),"SKU observados al menos una vez"]];
 $("sim-kpis").innerHTML=data.map(x=>'<div class="metric-card"><p>'+x[0]+'</p><strong>'+x[1]+'</strong><span>'+x[2]+'</span></div>').join("");
 lineChart("sim-stock-chart",r.history,[{key:"physical",color:"#067f72"},{key:"recorded",color:"#d88a42"}]);
 const entries=[["Compras (caja)",r.cost.procurement],["Costo de ventas",r.cost.goodsSold],["Almacenamiento",r.cost.holding],["Faltantes",r.cost.shortage],["Monitoreo",r.cost.monitoring],["Corrección",r.cost.correction],["Merma",r.cost.shrink]];
 const max=Math.max(1,...entries.map(x=>x[1]));
 $("sim-costs").innerHTML=entries.map(([label,cost])=>'<div class="cost-row"><span>'+label+'</span><div class="cost-track"><div style="width:'+Math.max(0,cost/max*100)+'%"></div></div><strong>'+money(cost)+'</strong></div>').join("");
 const rows=state.comparisons.length?state.comparisons:[{id:"escenario",...r}];
 $("sim-comparison").innerHTML=rows.map(v=>'<tr><td><strong>'+safe(v.id||v.technologyIds.join(" + ")||"Sin monitoreo")+'</strong></td><td>'+money(v.profit)+'</td><td>'+num(v.iriMAE)+'</td><td>'+pct(v.serviceLevel)+'</td><td>'+pct(v.coveredFraction)+'</td></tr>').join("");
 $("sim-events").innerHTML=(r.events||[]).map(e=>'<div>D'+safe(e.day)+" — "+safe(e.description)+'</div>').join("")||"Sin eventos registrados.";
}
function readTrainOptions(){
 return {mode:$("train-mode").value,generations:Math.max(1,Math.min(2000,Number($("train-generations").value)||18)),
 population:Math.max(4,Math.min(100,Number($("train-population").value)||12)),
 scenarios:Math.max(2,Math.min(100,Number($("train-scenarios").value)||8)),
 days:Math.max(14,Math.min(365,Number($("train-days").value)||90)),
 skuLimit:Math.max(5,Math.min(500,Number($("train-skus").value)||24)),
 seed:Number($("train-seed").value)||2026,companies:state.companies.filter(c=>c.source==="synthetic"),
 catalogue:state.catalogue};
}
function newWorker(){
 clearWorkerMonitors();
 if(state.worker)state.worker.terminate();
 workerReady=false;workerAcknowledged=false;workerLastMessage=Date.now();
 // Unique module URL bypasses GitHub Pages/CDN and browser cached worker versions.
 state.worker=new Worker(new URL("./worker.js?irl=2.0.0",import.meta.url),{type:"module",name:"IRL-v2.0.0"});
 state.worker.onmessage=event=>{
   workerLastMessage=Date.now();
   handleWorkerMessage(event);
 };
 state.worker.onerror=err=>workerFailure("No se pudo cargar el motor de simulación: "+(err.message||"Error de módulo"));
 state.worker.onmessageerror=()=>workerFailure("El navegador no pudo interpretar un mensaje del motor.");
 watchWorkerStartup();
}
function setBusy(busy,job=null){
 const training=busy&&job==="train",validating=busy&&job==="validate",auto=busy&&job==="auto";
 $("train-start").disabled=busy;$("train-pause").disabled=!training;$("train-resume").disabled=true;
 $("train-stop").disabled=!training;$("validation-run").disabled=busy;
 $("auto-start").disabled=busy;$("auto-pause").disabled=!auto;$("auto-resume").disabled=true;$("auto-stop").disabled=!auto;
 $("auto-export").disabled=!state.autoBatch;
 state.workerJob=busy?job:null;
 showState(busy?(auto?"Lote de 10.000 empresas…":training?"Entrenando…":"Evaluando…"):"Listo");
}
function trainStart(){
 if(state.workerJob){notify("Ya existe un proceso activo.");return;}
 if(typeof Worker==="undefined"){notify("Este navegador no admite Web Workers.");return;}
 const opts=readTrainOptions();newWorker();
 state.trainOutput={mode:opts.mode,history:[],model:null};state.validation=null;state.testRun=false;
 state.model=null;setBusy(true,"train");
 $("train-badge").textContent="EJECUTANDO";renderResearch();renderDashboard();
 state.worker.postMessage({type:"start",options:opts});
 notify("Entrenamiento iniciado. Los resultados pertenecen a empresas virtuales sintéticas.");
}
function startAutoBatch(){
 if(state.workerJob){notify("Hay otro experimento activo.");return;}
 if(typeof Worker==="undefined"){notify("Este navegador no admite Web Workers.");return;}
 const opts={mode:"auto",companyCount:10000,seed:Number($("auto-seed").value)||2026,
   generations:Math.max(1,Math.min(300,Number($("auto-generations").value)||5)),
   days:Math.max(1,Math.min(365,Number($("auto-days").value)||60)),
   skuLimit:Math.max(1,Math.min(2000,Number($("auto-skus").value)||24)),
   population:8,scenarios:10,portfolioSample:6,portfolioPairs:18,catalogue:state.catalogue};
 state.autoBatch=null;state.autoProgress={stage:"start",step:0,total:10000};
 state.testRun=false;state.validation=null;
 newWorker();setBusy(true,"auto");renderAutoBatch();
 state.worker.postMessage({type:"auto",options:opts});
 notify("Las cuatro IA buscarán sus estrategias y evaluarán la ganadora en 10.000 empresas.");
}
function renderAutoBatch(){
 const p=state.autoProgress,d=state.autoBatch;
 $("auto-badge").textContent=state.workerJob==="auto"?"PROCESANDO":p?.stage==="failed"?"ERROR":d?"COMPLETADO":"LISTO";
 $("auto-export").disabled=!d?.results;
 $("auto-pdf").disabled=!d?.analysis;
 const labels={start:"Conectando con el motor",loading:"Motor conectado · preparando búsqueda",accepted:"Motor activado · iniciando búsqueda",failed:"Error del motor · reinicia la simulación",interrupted:"Simulación detenida",search:"Búsqueda autónoma de estrategias",
   validating:"Torneo con 2.000 empresas de validación",selected:"Modelo ganador congelado",
   train:"Barrido de las 6.000 empresas de entrenamiento",validation:"Barrido de las 2.000 empresas de validación",
   test:"Prueba final en 2.000 empresas inéditas",done:"Evaluación de 10.000 empresas completada"};
 const done=p?.stage==="done"||Boolean(d);
 const total=d?.counts?.total||10000,train=Math.round(total*.6),val=Math.round(total*.2);
 let count=0;
 if(d)count=d.counts?.total||0;
 else if(p?.stage==="train")count=p.step||0;
 else if(p?.stage==="validation")count=train+(p.step||0);
 else if(p?.stage==="test")count=train+val+(p.step||0);
 const phase=done?"Investigación terminada":labels[p?.stage]||"Sin iniciar";
 $("auto-count").textContent=num(count,0)+" / "+num(total,0);
 $("auto-phase").textContent=phase;
 const percent=done?100:p?.stage==="search"?Math.min(35,5+30*(p.method==="portfolio"?1:p.method==="bandit"?.75:p.method==="bayes"?.5:.25)):
 p?.stage==="validating"?35+20*(p.step||0)/val:
 p?.stage==="selected"?55:
 ["train","validation","test"].includes(p?.stage)?55+45*count/total:0;
 $("auto-progress").style.width=Math.max(0,Math.min(100,percent))+"%";
 $("auto-detail").textContent=d?
   "Ganador: "+(d.selected||"none")+" · "+d.days+" días, máximo "+d.skuLimit+" SKU por empresa · 6.000 + 2.000 + 2.000 perfiles sintéticos.":
   p?.error?p.error:
   p?"IA: "+(p.method||"preparando")+" · "+(p.step||0)+" / "+(p.total||1000)+
     ". La búsqueda usa entrenamiento; la prueba no decide el ganador.":
   "La búsqueda se inicia en 600 empresas; el campeón se evalúa sobre las 1.000, con 200 de prueba reservadas.";
 $("auto-results").hidden=!d;
 if(!d)return;
 $("auto-winner").textContent=({evolution:"Evolutiva",bayes:"Bayes",bandit:"Bandit",portfolio:"Portafolio",none:"Sin monitoreo"}[d.selected]||d.selected);
 $("auto-test-gain").textContent=num(d.summary?.test?.metrics?.improvement?.mean||0,2)+"%";
 $("auto-evaluated").textContent=num(d.counts?.total||0,0);
 $("auto-test-gain").textContent=num(d.analysis?.test?.weighted?.improvement??d.summary?.test?.metrics?.improvement?.mean??0,3)+"%";
 $("auto-iri-reduction").textContent=num(-(d.analysis?.test?.weighted?.iriDelta||0),3)+" unidades/SKU-dia";
 $("auto-confidence").textContent=num(d.analysis?.test?.intervals?.improvement?.low||0,3)+" a "+num(d.analysis?.test?.intervals?.improvement?.high||0,3)+"%";
 $("auto-rank").innerHTML=(d.rankedValidation||[]).map(v=>
   "<tr><td>"+safe(v.method)+"</td><td>"+num(v.score,3)+" %</td><td>"+v.companies+"</td></tr>").join("");
 $("auto-popular").innerHTML=(d.popular||[]).map((v,i)=>
   "<div class='rank-row'><b>"+(i+1)+"</b><span>"+safe(v.technologies)+"</span><strong>"+v.count+"</strong></div>").join("");
}
function exportAutoBatch(){
 const d=state.autoBatch;
 if(!d?.results){notify("Primero completa un lote o importa los resultados JSON.");return;}
 const rows=["train","validation","test"].flatMap(split=>d.results[split]?.rows||[]);
 downloadFile("IRL_lote_"+d.counts.total+"_empresas.csv",flattenCSV(rows),"text/csv;charset=utf-8");
 notify("Exportadas "+rows.length+" empresas, una fila por empresa.");
}
function handleWorkerMessage(ev){
 const m=ev.data||{};
 if(m.type==="ready"){
   workerReady=true;
   if(m.version!==WORKER_VERSION||!m.capabilities?.includes("auto"))
     return workerFailure("Se ha cargado un motor antiguo sin soporte de lotes. Recarga con Ctrl+F5.");
   if(state.workerJob==="auto"){
      state.autoProgress={stage:"loading",method:"motor conectado",step:0,total:10000};
      renderAutoBatch();
   }
   return;
 }
 if(m.type==="accepted"){
   workerAcknowledged=true;
   if(startupTimer!==null){clearTimeout(startupTimer);startupTimer=null;}
   if(state.workerJob==="auto"){
      state.autoProgress={stage:"accepted",method:"motor activo",step:0,total:10000};
      renderAutoBatch();
   }
   return;
 }
 if(m.type==="auto-progress"){
   state.autoProgress=m;renderAutoBatch();
 }else if(m.type==="auto-complete"){
   clearWorkerMonitors();
   if(m.result?.aborted){notify("El lote fue interrumpido antes de completar las 10.000 empresas.");}
   else{
     state.autoBatch=m.result;state.model=m.result.champion;state.testRun=true;
     state.autoProgress={stage:"done",step:m.result.counts.total,total:m.result.counts.total,method:m.result.selected};
     storeLargeBatch(m.result).catch(e=>console.warn("IndexedDB no disponible",e));
     persist();notify("Lote de 10.000 empresas completado. Ganador: "+m.result.selected+".");
   }
   setBusy(false);renderAutoBatch();renderDashboard();renderReports();
 }else if(m.type==="progress"){
   state.trainOutput={mode:m.mode,history:m.history,model:m.model};
   state.model=m.model;
   renderResearch();
   if(state.view==="formula")renderFormula();
 }else if(m.type==="complete"){
   clearWorkerMonitors();
   state.trainOutput=m.result;state.model=m.result.model;
   setBusy(false);persist();renderResearch();renderDashboard();renderReports();notify("Entrenamiento completado y modelo guardado.");
 }else if(m.type==="validation-progress"){
   $("validation-progress").textContent=m.current+" / "+m.total+" empresas";
 }else if(m.type==="validated"){
   clearWorkerMonitors();
   state.validation=m.result;if(m.result.split==="test")state.testRun=true;
   setBusy(false);persist();renderValidation();renderReports();
   notify("Evaluación finalizada: "+m.result.sampleSize+" empresas del conjunto "+m.result.split+".");
 }else if(m.type==="error"){
   workerFailure("Error de ejecución: "+m.message);
 }else if(m.type==="paused"){if(state.workerJob==="auto")$("auto-badge").textContent="PAUSADO";else $("train-badge").textContent="PAUSADO";}
 else if(m.type==="resumed"){if(state.workerJob==="auto")$("auto-badge").textContent="PROCESANDO";else $("train-badge").textContent="EJECUTANDO";}
 else if(m.type==="stopped"){setBusy(false);$("train-badge").textContent="DETENIDO";}
}
function renderResearch(){
 const out=state.trainOutput;
 const history=out?.history||[],last=history.at(-1);
 $("train-gen-label").textContent=(last?.generation||0)+" / "+($("train-generations").value||18);
 const total=Number($("train-generations").value)||18;
 $("train-progress").style.width=Math.min(100,100*(last?.generation||0)/total)+"%";
 $("train-best").textContent=last?num(last.bestValidation)+" %":"—";
 if(!state.workerJob)$("train-badge").textContent=out?.history?.length?"FINALIZADO":"SIN INICIAR";
 $("train-log").innerHTML=history.slice(-8).reverse().map(x=>'<div>G'+x.generation+" · train "+num(x.train)+"% · val "+num(x.validation)+"%</div>").join("")||'<div>Sin generaciones ejecutadas.</div>';
 lineChart("train-chart",history,[{key:"train",color:"#067f72"},{key:"validation",color:"#d88a42"}]);
}
function renderFormula(){
 renderCompanyOptions();$("formula-company").value=state.selectedCompany;
 const model=state.model,real=model?.mode==="evolution";
 $("formula-status").textContent=real?"FUNCIÓN EVOLUTIVA APRENDIDA":model?"MODELO "+model.mode.toUpperCase():"PESOS INICIALES";
 if(real&&model.weights){state.weights=model.weights.slice();}
 if(model&&model.mode!=="evolution"){
  $("formula-expression").textContent=model.mode==="bayes"?
   "Posterior de exactitud por tecnología: Beta(α, β). Selección según valor estimado y restricciones.":
   model.mode==="portfolio"?
   "Política por contexto: combinación de tecnologías factibles que obtuvo el mejor rendimiento simulado en entrenamiento.":
   model.mode==="none"?"Sin monitoreo adicional: política de referencia elegida en validación.":
   "Q(contexto, acción): utilidad esperada aprendida por bandit. Política: argmax Q.";
 }else $("formula-expression").textContent=formulaString(state.weights);
 $("formula-weights").innerHTML=FEATURES.map((f,i)=>{
   return '<div class="weight-row"><span>'+safe(f.label)+' <small>('+safe(f.term)+')</small></span><strong id="coef-val-'+i+'">'+num(state.weights[i],3)+'</strong>'+
     '<input aria-label="Coeficiente de '+safe(f.label)+'" data-weight="'+i+'" type="range" min="-2.5" max="2.5" step=".01" value="'+state.weights[i]+'"></div>';
 }).join("");
 renderRanking();
}
function renderRanking(){
 const c=company();
 if(state.model&&state.model.mode!=="evolution"){
  const picks=pickBatchStrategy(c,state.catalogue,state.model,{days:120});
  let lines='<div class="notice note">Selección '+safe(state.model.mode)+" · "+(picks.length?picks.map(safe).join(" + "):"sin tecnología adicional")+"</div>";
  if(state.model.mode==="bayes"){
    lines+=state.catalogue.filter(t=>t.id!=="none").slice(0,10).map(t=>{
      const q=state.model.posteriors?.[t.id];
      const estimate=q?q.a/(q.a+q.b):t.accuracy;
      return '<div class="rank-row"><b>β</b><span>'+safe(t.name)+'</span><strong>'+pct(estimate)+'</strong></div>';
    }).join("");
  }else if(state.model.mode==="portfolio"){
    lines+='<p class="fine">Portafolio seleccionado para el contexto de esta empresa. La IA probó tecnologías individuales y combinaciones con restricciones presupuestarias.</p>';
  }else if(state.model.mode==="none"){
    lines+='<p class="fine">La validación favoreció no añadir monitoreo bajo estos costos y parámetros supuestos.</p>';
  }else{
    lines+='<p class="fine">Contexto discreto y valores Q. Estos valores son utilidades promedio, no probabilidades.</p>';
  }
  $("formula-ranking").innerHTML=lines;return;
 }
 const ranked=state.catalogue.filter(t=>t.id!=="none").map(t=>({t,score:utility(t,c,state.weights,120)})).sort((a,b)=>b.score-a.score);
 $("formula-ranking").innerHTML=ranked.slice(0,12).map((v,i)=>'<div class="rank-row"><b>'+String(i+1).padStart(2,"0")+'</b><span>'+safe(v.t.name)+'</span><strong>'+num(v.score,3)+'</strong></div>').join("");
}
function validateStart(){
 if(state.workerJob){notify("Espera a que termine la ejecución actual.");return;}
 if(!state.model){notify("Entrena primero un modelo para poder evaluarlo.");return;}
 const split=$("validation-split").value;
 if(split==="test"){
   if(state.testRun){notify("Ya se ejecutó el conjunto de prueba. No lo uses para ajustar parámetros.");return;}
   if(!confirm("La prueba final debe utilizarse solo después de congelar el modelo. ¿Confirmas que está congelado?"))return;
 }
 const opts={split,companies:state.companies.filter(c=>c.source==="synthetic"),catalogue:state.catalogue,model:state.model,
   sampleLimit:Math.max(5,Math.min(200,Number($("validation-count").value)||80)),
   days:Math.max(14,Math.min(365,Number($("validation-days").value)||90)),
   skuLimit:Math.max(5,Math.min(500,Number($("validation-skus").value)||24)),
   seed:Number($("train-seed").value)||2026};
 newWorker();setBusy(true,"validate");
 $("validation-progress").textContent="Iniciando evaluación…";
 state.worker.postMessage({type:"validate",options:opts});
}
function renderValidation(){
 const v=state.validation;$("validation-results").hidden=!v;
 if(!v)return;
 const methods={none:"Sin monitoreo",manual:"Conteo manual",hybrid:"Híbrido",model:"Modelo entrenado"};
 $("validation-table").innerHTML=Object.entries(v.summary).map(([key,s])=>'<tr><td><strong>'+methods[key]+'</strong></td><td>'+num(s.improvement.mean)+" %</td><td>["+num(s.improvement.low)+"; "+num(s.improvement.high)+"] %</td><td>"+num(s.iri.mean)+'</td><td>'+s.n+'</td></tr>').join("");
 $("validation-progress").textContent=v.sampleSize+" empresas de "+v.populationSize+" ("+v.split+")";
}
function renderReports(){
 $("report-sim").textContent=state.sim?"Semilla "+state.sim.seed:"—";
 $("report-model").textContent=modelName();
 $("report-test").textContent=state.autoBatch?.counts?num(state.autoBatch.counts.test,0)+" de "+num(state.autoBatch.counts.test,0)+" · lote":state.testRun?"Evaluado":"Pendiente";
}
function projectSnapshot(){return {version:"2.0.0",exported:new Date().toISOString(),companies:state.companies,
  catalogue:state.catalogue,selectedCompany:state.selectedCompany,selectedTech:state.selectedTech,
  imported:state.imported,weights:state.weights,model:state.model,trainOutput:state.trainOutput,autoBatch:state.autoBatch,sim:state.sim,
  comparisons:state.comparisons,validation:state.validation,technologyTrials:state.technologyTrials,testRun:state.testRun,importResult:state.importResult,
  disclaimer:"Company operations synthetic unless sales-calibrated via local import; technology parameters illustrative."};}
function exportJSON(){downloadFile("empresa-virtual-experimento-v1.json",JSON.stringify(projectSnapshot(),null,2));notify("Proyecto JSON exportado.");}
function exportCSV(){
 if(!state.sim){notify("Primero ejecuta una simulación.");return;}
 downloadFile("irl-inventario-temporal.csv",flattenCSV(state.sim.history),"text/csv;charset=utf-8");notify("Serie temporal CSV exportada.");
}
function exportValidation(){
 if(!state.validation){notify("Primero ejecuta una evaluación.");return;}
 const rows=Object.entries(state.validation.raw).flatMap(([policy,x])=>x.map(row=>({policy,...row,technologies:row.technologies.join("+")})));
 downloadFile("irl-validacion.csv",flattenCSV(rows),"text/csv;charset=utf-8");notify("Validación CSV exportada.");
}
async function handleCSV(file){
 if(!file)return;if(file.size>15*1024*1024){notify("Máximo 15 MB por archivo CSV.");return;}
 try{
  const rows=parseCSV(await file.text()),result=inferDemandCSV(rows);const byStore=new Map();
  for(const s of result.series){if(!byStore.has(s.store))byStore.set(s.store,[]);byStore.get(s.store).push(s);}
  const imported=[];
  for(const [store,series] of Array.from(byStore).slice(0,300)){
    const i=imported.length,mean=series.reduce((a,v)=>a+v.meanDemand,0)/Math.max(1,series.length);
    const skuCount=series.length,scale=skuCount<150?"Pequeña":skuCount<750?"Mediana":"Grande";
    imported.push({id:"IMP-"+String(i+1).padStart(4,"0"),index:10001+i,name:String(store).slice(0,80),
      sector:"Ventas importadas",scale,skuCount:Math.max(10,skuCount),budget:scale==="Pequeña"?5000:scale==="Mediana"?30000:90000,
      demandIndex:Math.max(.2,Math.min(25,mean/4)),volatility:.32,errorRate:.018,shrinkRate:.0015,
      leadTimeDays:4,laborCost:14,valueIndex:1,source:"sales-calibrated",split:"external",
      archetype:"imported",sourceDetail:"Histórico de ventas local; otras variables sintéticas"});
  }
  state.imported=imported;state.companies=[...baseCompanies,...imported];
  state.importResult={...result,series:result.series.slice(0,15)};
  renderCompanyOptions();renderCompanies();persist();
  notify(imported.length+" perfiles importados a partir de grupos de ventas.");
 }catch(err){notify("No se pudo importar: "+err.message);}
}
async function importProject(file){
 if(!file)return;
 try{
  const data=JSON.parse(await file.text());
  if(data.version!=="1.0"||!Array.isArray(data.catalogue))throw Error("El proyecto no tiene el formato IRL v1.0.");
  const keys=["catalogue","selectedCompany","selectedTech","imported","weights","model","trainOutput","autoBatch","technologyTrials","sim","comparisons","validation","testRun","importResult"];
  for(const k of keys)if(k in data)state[k]=data[k];
  state.companies=[...baseCompanies,...(state.imported||[])];state.autoProgress=state.autoBatch?{stage:"done",step:10000,total:10000}:null;
  state.selectedCompany=state.companies.find(c=>c.id===state.selectedCompany)?.id||"EV-0001";
  renderCompanyOptions();persist();go("dashboard");notify("Proyecto importado.");
 }catch(err){notify("Error importando proyecto: "+err.message);}
}
function listen(){
 $$("[data-go]").forEach(b=>b.addEventListener("click",()=>{location.hash=b.dataset.go;go(b.dataset.go);}));
 $$(".nav-btn").forEach(b=>b.addEventListener("click",()=>{location.hash=b.dataset.view;go(b.dataset.view);}));
 $("menu-button").onclick=()=>$("sidebar").classList.toggle("open");
 window.addEventListener("hashchange",()=>{const h=location.hash.replace("#","");if(h&&state.view!==h)go(h);});
 $("top-export").onclick=exportJSON;
 $("company-search").oninput=renderCompanies;$("company-scale").onchange=renderCompanies;
 $("company-table").onclick=e=>{const b=e.target.closest("[data-company]");if(!b)return;state.selectedCompany=b.dataset.company;renderCompanies();persist();};
 $("tech-search").oninput=renderTechnologies;$("tech-family").onchange=renderTechnologies;
 $("tech-trials-import").onchange=e=>importTechnologyTrial(e.target.files?.[0]);
 $("tech-trials-template").onclick=()=>downloadFile("plantilla_validacion_tecnologias.csv",
  "technology,sku,physicalQty,observedQty,observed,eligible,observedAt,erpAt,costPerObservation,granularity,correction\nrfid_hand,SKU1,10,10,1,1,2026-11-01T09:00:00Z,2026-11-01T10:00:00Z,0.05,unit,manual\nrfid_hand,SKU2,,,0,1,,,,unit,manual\n","text/csv");
 $("tech-evidence-export").onclick=()=>downloadFile("IRL_auditoria_tecnologias.json",JSON.stringify(technologyEvidenceAudit(state.catalogue),null,2));
 $("tech-grid").onclick=e=>{
  const edit=e.target.closest("[data-tech-edit]"),toggle=e.target.closest("[data-tech-toggle]");
  if(edit){editTechnology(edit.dataset.techEdit);return;}
  if(toggle){
    const id=toggle.dataset.techToggle;const set=new Set(state.selectedTech);
    if(set.has(id))set.delete(id);else{if(set.size>=3){notify("Máximo tres configuraciones simultáneas.");return;}set.add(id);}
    state.selectedTech=[...set];state.validation=null;state.testRun=false;persist();renderTechnologies();
  }
 };
 $("reset-tech").onclick=()=>{if(!confirm("¿Restablecer los parámetros tecnológicos de demostración?"))return;state.catalogue=makeCatalogue();state.validation=null;state.testRun=false;persist();renderTechnologies();};
 $("dialog-close").onclick=()=>$("technology-dialog").close();
 $("dialog-cancel").onclick=()=>$("technology-dialog").close();
 $("tech-form").onsubmit=e=>{
  e.preventDefault();const form=new FormData(e.target),t=state.catalogue.find(x=>x.id===state.editorId);
  if(!t)return;for(const key of ["frequencyDays","accuracy","latencyDays","coverage","capex","dailyCost","scanCost","tagCost"]){
    const v=Number(form.get(key));if(!Number.isFinite(v)||v<0){notify("Valor no válido: "+key);return;}t[key]=v;
  }
  t.granularity=String(form.get("granularity"));t.correction=String(form.get("correction"));
  if(t.accuracy>1||t.coverage>1||t.frequencyDays<1){notify("Exactitud y cobertura entre 0 y 1, frecuencia >= 1.");return;}
  $("technology-dialog").close();state.validation=null;state.testRun=false;persist();renderTechnologies();notify("Tecnología actualizada.");
 };
 $("sim-company").onchange=()=>{state.selectedCompany=$("sim-company").value;$("sim-budget").value=company().budget;persist();};
 $("sim-run").onclick=runSimulator;
 $("auto-start").onclick=startAutoBatch;
 $("auto-pause").onclick=()=>{if(state.workerJob!=="auto")return;state.worker.postMessage({type:"pause"});$("auto-pause").disabled=true;$("auto-resume").disabled=false;};
 $("auto-resume").onclick=()=>{if(state.workerJob!=="auto")return;state.worker.postMessage({type:"resume"});$("auto-pause").disabled=false;$("auto-resume").disabled=true;};
 $("auto-stop").onclick=()=>{if(state.workerJob!=="auto")return;clearWorkerMonitors();state.worker.terminate();state.autoProgress={...state.autoProgress,stage:"interrupted"};setBusy(false);renderAutoBatch();notify("Lote detenido. No se declara resultado final hasta completar 10.000 empresas.");};
 $("auto-export").onclick=exportAutoBatch;
 $("auto-pdf").onclick=exportScientificReport;
 $("train-start").onclick=trainStart;
 $("train-pause").onclick=()=>{if(!state.worker)return;state.worker.postMessage({type:"pause"});$("train-pause").disabled=true;$("train-resume").disabled=false;};
 $("train-resume").onclick=()=>{if(!state.worker)return;state.worker.postMessage({type:"resume"});$("train-pause").disabled=false;$("train-resume").disabled=true;};
 $("train-stop").onclick=()=>{clearWorkerMonitors();if(state.worker)state.worker.terminate();setBusy(false);$("train-badge").textContent="DETENIDO";persist();notify("Entrenamiento detenido. Se conserva el último modelo recibido.");};
 $("formula-company").onchange=()=>{state.selectedCompany=$("formula-company").value;persist();renderRanking();};
 $("formula-weights").oninput=e=>{
  const input=e.target.closest("[data-weight]");if(!input)return;
  const i=Number(input.dataset.weight);state.weights[i]=Number(input.value);
  if(state.model&&state.model.mode==="evolution"){state.model={...state.model,weights:state.weights.slice(),edited:true};}
  else if(state.model){state.model={mode:"evolution",weights:state.weights.slice(),edited:true};}
  state.validation=null;state.testRun=false;
  $("coef-val-"+i).textContent=num(state.weights[i],3);
  $("formula-expression").textContent=formulaString(state.weights);
  $("formula-status").textContent="EDITADO MANUALMENTE";renderRanking();
 };
 $("formula-weights").onchange=persist;
 $("formula-reset").onclick=()=>{state.weights=START_WEIGHTS.slice();state.model={mode:"evolution",weights:state.weights.slice(),edited:true};state.validation=null;state.testRun=false;persist();renderFormula();notify("Pesos restablecidos; validación anterior invalidada.");};
 $("validation-run").onclick=validateStart;
 $("export-json").onclick=exportJSON;$("export-csv").onclick=exportCSV;$("export-validation").onclick=exportValidation;$("export-batch").onclick=exportAutoBatch;$("export-pdf").onclick=exportScientificReport;
 $("export-md").onclick=()=>{downloadFile("irl-reporte-investigacion.md",modelReportMarkdown(projectSnapshot()),"text/markdown");notify("Reporte Markdown exportado.");};
 $("csv-import").onchange=e=>handleCSV(e.target.files?.[0]);
 $("download-example").onclick=()=>downloadFile("plantilla-ventas-irl.csv","Store,Item,Date,Sales\nA,S001,2026-01-01,14\nA,S001,2026-01-02,17\nB,S002,2026-01-01,20\n","text/csv");
 $("import-project").onchange=e=>importProject(e.target.files?.[0]);
 $("reset-project").onclick=()=>{if(!confirm("¿Borrar esta sesión y restablecer todos los parámetros locales?"))return;localStorage.removeItem("irl-v1.0-project");location.reload();};
}
renderCompanyOptions();listen();go(location.hash.replace("#","")||"dashboard");
loadLargeBatch().then(batch=>{
 if(batch?.version==="2.0.0"&&batch?.results?.test?.rows?.length){
   state.autoBatch=batch;state.autoProgress={stage:"done",total:batch.counts.total,step:batch.counts.total};
   if(state.view==="research")renderAutoBatch();
   renderReports();
 }
}).catch(()=>{});
