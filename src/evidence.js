// A spec sheet verifies capability, NOT universal SKU counting accuracy, cost, coverage or latency.
export const TECH_FIELDS=["frequencyDays","latencyDays","coverage","accuracy","granularity","correction","capex"];
export const EVIDENCE_SOURCES=[
 {id:"gs1",name:"GS1: RFID, metals and liquids",url:"https://support.gs1.org/support/solutions/articles/43000734154-does-rfid-work-around-metal-and-water-",kind:"standards guidance",supports:"RFID performance is environment and tag dependent"},
 {id:"impinj",name:"Impinj R700 product specifications",url:"https://www.impinj.com/products/readers/impinj-r700",kind:"manufacturer specification",supports:"Up to 1300+ tag reads/s is throughput, not counting accuracy"},
 {id:"zebra",name:"Zebra CS60 barcode scanner spec",url:"https://www.zebra.com/us/en/products/spec-sheets/scanners/companion-scanners/cs60.html",kind:"manufacturer specification",supports:"Decodes labeled identifiers, multiple barcodes per trigger"},
 {id:"census",name:"U.S. Census Bureau SUSB",url:"https://www.census.gov/programs-surveys/susb/data/tables.html",kind:"official aggregate",supports:"Enterprise size distributions, not inventory record inaccuracy"},
 {id:"m5",name:"M5 Walmart sales",url:"https://www.kaggle.com/competitions/m5-forecasting-accuracy/data",kind:"open competition dataset",supports:"Sales demand by item/store, not actual inventory discrepancies"}
];
const refs={
 "RFID UHF":["gs1","impinj"],"RFID/QR":["gs1","impinj","zebra"],
 "Código 1D/2D":["zebra"],"Cámara RGB":["zebra"],"Cámara RGB / OCR":["zebra"],
 "Peso":[], "UWB":[],"BLE":[], "LiDAR":[]
};
export function technologyEvidence(t){
 let sourceIds=refs[t.sensor]||[];
 let principle="La ficha describe una capacidad física; los valores del simulador requieren medición local.";
 if(t.sensor.includes("RFID"))principle="La identificación RFID depende de etiquetas, geometría, entorno metálico y líquidos. Lecturas/s ≠ exactitud de conteo.";
 else if(t.sensor.includes("Código"))principle="Un identificador correctamente leído no garantiza que todas las unidades se hayan contado.";
 else if(t.family==="location")principle="Localizar un activo no verifica el contenido de una caja o pallet.";
 else if(t.family==="vision"||t.family==="geometry"||t.family==="robot")principle="Visión/geométría requieren validación de oclusiones, escena y errores de conteo con ground truth.";
 else if(t.family==="weighing")principle="Se mide masa; el conteo requiere calibración de masa individual, tara y mezcla de materiales.";
 else if(t.family==="bulk")principle="Se mide nivel/volumen, no unidades individuales, y requiere densidad/geometría de recipiente.";
 else if(t.family==="audit")principle="Los conteos manuales necesitan un estudio de repetibilidad y reproducibilidad por operador.";
 return {id:t.id,name:t.name,sourceIds,
   principle,qualitativeCapability:sourceIds.length?"documented in cited external material":"requires device-specific documentation",
   factors:Object.fromEntries(TECH_FIELDS.map(k=>[k,{
      status:k==="granularity"?"structural capability conditional":k==="correction"?"workflow assumption":"unvalidated scenario value",
      value:t[k],validated:false,
      evidenceNeeded:k==="accuracy"?"Repeated independent blind inventory audits with physical ground truth":
       k==="coverage"?"Observed accessible SKU/locations divided by eligible universe":
       k==="latencyDays"?"Event timestamp to reliable ERP reconciliation timestamp":
       k==="frequencyDays"?"Observed actual scheduled observation intervals":
       k==="granularity"?"Controlled test of units, cases, pallets, mixed content":
       k==="correction"?"Documented reconciliation procedure and verification":
       "Vendor quote + installation + labor + maintenance + lifecycle cost"}]))};
}
export function technologyEvidenceAudit(catalogue){
 const rows=catalogue.map(technologyEvidence);
 return {catalogueCount:rows.length,factorsPerTech:TECH_FIELDS.length,
    numericalValuesEmpiricallyVerified:0,totalAuditedFields:rows.length*TECH_FIELDS.length,
    rows,sources:EVIDENCE_SOURCES,
    conclusion:"Zero universal numeric technology parameters are confirmed by comparable site-level trials. Device capabilities are documented qualitatively; all numeric parameters remain scenarios."};
}
