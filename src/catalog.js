// Inventory Research Lab 1.0 — illustrative, editable technology catalogue.
// Monetary values are generic USD scenario assumptions, NOT vendor quotations.
export const GRANULARITY = {unit:1,case:12,pallet:96,bulk:1};
export const TECH_SEED = [
  ["none","Sin monitoreo adicional","control","Ninguno","Ninguna","unit","none",9999,1,0,0,0,0,0,0],
  ["manual","Conteo manual periódico","audit","Humano","Portátil","unit","manual",30,0.995,0,1,0,0.2,0,0.18],
  ["cycle","Conteo cíclico selectivo","audit","Humano","Portátil","unit","manual",7,0.985,0,0.28,0,0.28,0,0.15],
  ["barcode","Escáner códigos / QR","identification","Código 1D/2D","Portátil","unit","manual",2,0.985,0,0.55,460,0.45,0.008,0.025],
  ["barcode_gate","Túnel de escaneo de códigos","identification","Código 1D/2D","Fijo","case","automatic",1,0.982,0,0.66,7400,1.5,0.005,0.016],
  ["rfid_hand","RFID portátil UHF","identification","RFID UHF","Portátil","unit","manual",3,0.94,0,0.67,2400,1.2,0.014,0.04],
  ["rfid_gate","Portal RFID","identification","RFID UHF","Fijo","case","automatic",1,0.91,0,0.68,10500,2.8,0.008,0.08],
  ["rfid_shelf","Estantería RFID inteligente","identification","RFID UHF","Estantería","unit","automatic",1,0.95,0,0.8,18000,4.5,0.007,0.08],
  ["qr_mobile","Cámara móvil con OCR","vision","Cámara RGB / OCR","Portátil","case","manual",3,0.93,1,0.52,800,0.6,0.02,0.01],
  ["cam_fixed","Cámaras fijas + IA","vision","Cámara RGB","Fijo","unit","automatic",1,0.88,0,0.57,9000,3,0.006,0],
  ["cam_depth","Cámaras RGB-D / visión 3D","vision","RGB-D","Fijo","case","automatic",1,0.92,0,0.63,13000,4,0.007,0],
  ["drone_cam","Dron + visión artificial","vision","Cámara RGB","Dron","case","drone",7,0.88,1,0.75,15000,6.5,0.022,0],
  ["drone_rfid","Dron con lector RFID","identification","RFID UHF","Dron","case","drone",7,0.91,1,0.77,22000,8,0.025,0.07],
  ["robot_rfid","Robot móvil + RFID","robot","RFID UHF","Robot terrestre","case","automatic",2,0.95,1,0.87,47000,13,0.018,0.07],
  ["robot_vision","Robot móvil + visión","robot","Cámara RGB-D","Robot terrestre","case","automatic",2,0.90,1,0.83,42000,12,0.018,0],
  ["lidar","LiDAR 3D para almacén","geometry","LiDAR","Robot terrestre","pallet","manual",7,0.91,1,0.76,28000,8,0.02,0],
  ["scale_bins","Contenedores con celdas de carga","weighing","Peso","Contenedor","unit","automatic",1,0.97,0,0.65,5200,1.5,0.003,0],
  ["scale_pallet","Báscula industrial para pallets","weighing","Peso","Plataforma","pallet","manual",2,0.975,0,0.55,11000,3,0.006,0],
  ["ultrasonic","Medición nivel ultrasónico","bulk","Ultrasonido","Fijo","bulk","automatic",1,0.94,0,0.78,4600,1,0.004,0],
  ["radar","Radar de nivel en silos","bulk","Radar","Fijo","bulk","automatic",1,0.955,0,0.86,10500,2,0.006,0],
  ["ble","BLE / balizas de activos","location","BLE","Fijo","pallet","none",1,0.91,0,0.64,7700,2.8,0.005,0.04],
  ["uwb","UWB localización de activos","location","UWB","Fijo","pallet","none",1,0.955,0,0.83,16000,4,0.008,0.065],
  ["forklift","Montacargas con lector mixto","identification","RFID/QR","Montacargas","pallet","automatic",2,0.93,0,0.73,11500,2.5,0.01,0.035],
  ["picklight","Pick-to-light con confirmación","process","Confirmación","Estantería","unit","none",1,0.92,0,0.78,12500,2.5,0.005,0]
];
export function makeCatalogue(){
  return TECH_SEED.map(function(r){
    return {id:r[0],name:r[1],family:r[2],sensor:r[3],platform:r[4],granularity:r[5],correction:r[6],
      frequencyDays:r[7],accuracy:r[8],latencyDays:r[9],coverage:r[10],
      capex:r[11],dailyCost:r[12],scanCost:r[13],tagCost:r[14],prevention:r[0]==="picklight"?0.65:r[0]==="forklift"?0.24:r[0]==="barcode_gate"?0.17:0};
  });
}
export function eligible(tech,product){
  if(tech.family==="bulk")return product.bulk;
  if(tech.granularity==="bulk")return product.bulk;
  if(product.bulk && ["RFID UHF","Código 1D/2D","RFID/QR","BLE","UWB"].includes(tech.sensor))return false;
  return true;
}
export function technologyBudgetCost(tech,company,days){
  return tech.capex + tech.dailyCost*days + tech.tagCost*Math.min(company.skuCount,1000);
}
export function mixWithinBudget(ids,catalogue,company,budget,days){
  let spent=0;const picked=[];
  for(const id of ids){
    const t=catalogue.find(x=>x.id===id);
    if(!t||t.id==="none"||picked.includes(t)||picked.length>=3)continue;
    const cost=technologyBudgetCost(t,company,days);
    if(spent+cost<=budget){picked.push(t);spent+=cost;}
  }
  return picked;
}
