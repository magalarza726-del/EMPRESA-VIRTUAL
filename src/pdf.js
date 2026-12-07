// Tiny dependency-free, multi-page, ASCII-safe PDF authoring engine for GitHub Pages and Node.
// Generated PDF is an editable PDF document, not an HTML print instruction.
const A=v=>String(v??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^\x20-\x7E]/g,"?");
const esc=v=>A(v).replaceAll("\\","\\\\").replaceAll("(","\\(").replaceAll(")","\\)");
const fixed=v=>Number.isFinite(v)?v.toFixed(2):"0";
const fmt=v=>(Number(v)||0).toLocaleString("en-US",{maximumFractionDigits:2});
const usd=v=>"$"+fmt(v);
const pct=v=>fixed(v)+"%";
function Document(){
 const pages=[];let page=null;
 const doc={
   page(title,subtitle=""){
     const cmds=["0.985 0.990 0.975 rg 0 0 595 842 re f",
       "0.08 0.19 0.22 rg 0 777 595 65 re f"];
     page={commands:cmds,y:737,number:pages.length+1};pages.push(page);
     doc.txt("INVENTORY RESEARCH LAB / REPORTE CIENTIFICO",38,807,12,"F2",[1,1,1]);
     doc.txt(title,38,746,19,"F2");
     if(subtitle)doc.txt(subtitle,38,724,10,"F1",[.35,.50,.49]);
     page.y=subtitle?692:712;return doc;
   },
   txt(value,x,y,size=11,font="F1",color=[.11,.23,.25]){
     if(!page)doc.page("REPORTE");
     page.commands.push(color.map(fixed).join(" ")+" rg");
     page.commands.push("BT /"+font+" "+size+" Tf "+fixed(x)+" "+fixed(y)+" Td ("+esc(value)+") Tj ET");
     return doc;
   },
   rule(y){page.commands.push(".85 .88 .87 RG 38 "+fixed(y)+" m 557 "+fixed(y)+" l S");return doc;},
   rect(x,y,w,h,color=[.09,.50,.44]){page.commands.push(color.map(fixed).join(" ")+" rg "+[x,y,w,h].map(fixed).join(" ")+" re f");return doc;},
   lines(value,{size=10,indent=0,lineHeight=17,maxChars=91}={}){
     const words=A(value).split(/\s+/),lines=[];let line="";
     for(const word of words){if((line+" "+word).trim().length>maxChars){if(line)lines.push(line);line=word;}else line=(line+" "+word).trim();}
     if(line)lines.push(line);
     for(const l of lines){
       if(page.y<70)doc.page("REPORTE / CONTINUACION");
       doc.txt(l,40+indent,page.y,size);page.y-=lineHeight;
     }
     page.y-=4;return doc;
   },
   header(text){if(page.y<110)doc.page("REPORTE / CONTINUACION");doc.txt(text,40,page.y,12,"F2");page.y-=24;return doc;},
   row(cols,widths=[110,110,110,110],size=9){
     if(page.y<72)doc.page("REPORTE / CONTINUACION");
     let x=40;for(let i=0;i<cols.length;i++){doc.txt(String(cols[i]),x,page.y,size,i===0?"F2":"F1");x+=widths[i]||95;}
     page.y-=20;return doc;
   },
   finish(){
     const objects=[""];
     const add=x=>{objects.push(x);return objects.length-1;};
     const regular=add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
     const bold=add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
     const pagesId=add(null);
     const ids=[];
     for(const p of pages){
       p.commands.push(".58 .66 .64 rg");
       p.commands.push("BT /F1 9 Tf 40 37 Td (IRL / MODELADO SINTETICO - NO VALIDACION EMPIRICA) Tj ET");
       p.commands.push("BT /F1 9 Tf 520 37 Td ("+p.number+") Tj ET");
       const stream=p.commands.join("\n")+"\n";
       const contentId=add("<< /Length "+stream.length+" >>\nstream\n"+stream+"endstream");
       const pageId=add("<< /Type /Page /Parent "+pagesId+" 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 "+regular+" 0 R /F2 "+bold+" 0 R >> >> /Contents "+contentId+" 0 R >>");
       ids.push(pageId);
     }
     objects[pagesId]="<< /Type /Pages /Count "+ids.length+" /Kids ["+ids.map(i=>i+" 0 R").join(" ")+"] >>";
     const root=add("<< /Type /Catalog /Pages "+pagesId+" 0 R >>");
     let text="%PDF-1.4\n%\n",positions=[0];
     for(let i=1;i<objects.length;i++){positions[i]=text.length;text+=i+" 0 obj\n"+objects[i]+"\nendobj\n";}
     const start=text.length;
     text+="xref\n0 "+objects.length+"\n0000000000 65535 f \n";
     for(let i=1;i<objects.length;i++)text+=String(positions[i]).padStart(10,"0")+" 00000 n \n";
     text+="trailer\n<< /Size "+objects.length+" /Root "+root+" 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
     return new TextEncoder().encode(text);
   }
 };return doc;
}
const dataSplit=run=>run?.analysis?.test||run?.summary?.test?.metrics||{};
const summaryText=v=>v==null?"No calculado":Number.isFinite(v)?fmt(v):"No calculado";
export function makeScientificPdf(run,options={}){
 const doc=Document(), count=run?.counts?.total||run?.companyCount||0;
 const a=run.analysis||{},test=a.test||{},overall=a.total||{};
 const baselineWord=run.selected||"Sin seleccion";
 doc.page("SELECCION DE TECNOLOGIAS", "Informe de investigacion automatica - empresas virtuales");
 doc.header("Alcance del estudio");
 doc.lines("Investigacion experimental sobre Inventory Record Inaccuracy. Modelo seleccionado: "+baselineWord+". Empresas evaluadas: "+fmt(count)+". Horizonte: "+run.days+" dias; maximo SKU por empresa: "+run.skuLimit+".");
 doc.lines("Las distribuciones por tamano usan agregados reales SUSB (Estados Unidos, 2022). Los 10000 perfiles empresariales no son historiales reales de empresas distintas. La demanda, IRI, costos, latencia y precision de tecnologias siguen siendo supuestos, salvo medidas importadas explicitamente.");
 doc.header("Resumen de la prueba reservada");
 doc.row(["Empresas evaluadas",String(run.counts?.test||0), "Ganancia media",pct(test.means?.improvement||0)], [150,80,120,120]);
 doc.row(["Delta beneficio",usd(test.means?.profitDelta||0),"Cambio IRI",summaryText(test.means?.iriDelta)], [150,80,120,120]);
 doc.row(["Mejoran / empeoran",String(test.wins||0)+" / "+String(test.losses||0),"Tasa ganadora",pct((test.winRate||0)*100)], [150,80,120,120]);
 doc.header("Interpretacion");
 doc.lines("Las mejoras son internas al simulador. Una mejora de beneficios positiva no demuestra que el modelo tenga mejor desempeno en empresas reales. No usar el conjunto de prueba para volver a optimizar los parametros.");
 doc.header("Metodologia");
 doc.lines("Separacion 60/20/20. Los agentes exploran politicas con empresas de entrenamiento y se ordenan mediante validacion. La politica final se congela antes de la prueba reservada.");
 doc.page("VALIDACION Y ESTADISTICA","Comparaciones emparejadas y grupos independientes");
 doc.header("Variabilidad estadistica en prueba");
 for(const [name,key] of [["Mejora economica (%)","improvement"],["Delta utilidad (USD)","profitDelta"],["Cambio IRI (unidades/SKU-dia)","iriDelta"],["Cambio nivel de servicio","serviceDelta"]]){
   const ci=test.intervals?.[key]||{};
   doc.row([name,summaryText(ci.estimate),"IC 95% ["+summaryText(ci.low)+", "+summaryText(ci.high)+"]"],[232,88,175],9);
 }
 doc.lines("Los IC se obtienen mediante bootstrap por empresa, estratificado por tamano. Son incertidumbre del experimento sintetico, no estimaciones de efectividad industrial.");
 doc.header("Validacion de aprendizaje");
 for(const item of (run.rankedValidation||[])){
   doc.row([item.method, pct(item.score),String(item.companies)+" empresas"],[220,100,170]);
 }
 doc.header("Conservacion de datos");
 doc.lines("Se evalua el inventario fisico y el registrado separadamente. El agente no ve existencias fisicas ocultas. Los datos de prueba no son utilizados para seleccionar pesos, generaciones o tecnologias.");
 doc.page("EFECTOS POR TIPO DE EMPRESA","Analisis por escalas y heterogeneidad");
 doc.header("Empresas en la prueba");
 doc.row(["Tamano","N","Mejora (%)","Delta IRI"],[155,70,120,120],10);
 for(const group of test.byScale||[])doc.row([group.name,String(group.n),pct(group.meanImprovement),summaryText(group.meanIriDelta)],[155,70,120,120],10);
 doc.header("Sectores con mayor representacion");
 doc.row(["Sector","N","Mejora (%)","Delta IRI"],[155,70,120,120],10);
 for(const group of (test.bySector||[]).slice(0,12))doc.row([group.name,String(group.n),pct(group.meanImprovement),summaryText(group.meanIriDelta)],[155,70,120,120],9);
 doc.lines("El muestreo sobrerrepresenta empresas medianas y grandes para analizar subgrupos. El peso poblacional utiliza la proporcion SUSB 2022 por rango de empleo. Sectores se asignan de modo sintetico y no se calibran con SUSB sectorial.");
 doc.page("TECNOLOGIAS SELECCIONADAS","Portafolios y parametros de medicion");
 doc.header("Configuraciones mas frecuentes");
 doc.row(["Tecnologia(s)","Empresas"],[365,130]);
 for(const p of (run.popular||[]).slice(0,14))doc.row([p.technologies,String(p.count)],[365,130]);
 doc.header("Siete parametros");
 doc.lines("Frecuencia, latencia, cobertura, exactitud, granularidad, correccion y costo. La capacidad fisica documentada de lectores no valida por si sola probabilidades de conteo correcto ni costos de implantacion.");
 doc.lines("Ejemplo: Impinj comunica tasas de lectura de etiquetas por segundo. GS1 documenta interferencias de metales y agua para RFID. Ninguno de los dos establece una exactitud universal de inventario de todos los SKU.");
 doc.page("PROCEDENCIA DE DATOS","Fuentes reales versus supuestos");
 doc.header("Fuentes utilizadas como anclas externas");
 const sources=options.sources||[];
 for(const source of sources){
   doc.lines(source.name+": "+source.url,{size:9,maxChars:99});
 }
 doc.header("Estado de validacion tecnologica");
 const tech=options.evidence||{};
 doc.lines("Tecnologias auditadas: "+(tech.catalogueCount||0)+
   ". Campos revisados: "+(tech.totalAuditedFields||0)+
   ". Campos numericos verificados con ensayos independientes comparables: "+(tech.numericalValuesEmpiricallyVerified||0)+".");
 doc.lines("Los porcentajes de exactitud y cobertura, los costos de equipos y la latencia de registro son parametros editables de escenario. Requieren ensayos con ground truth y cotizaciones.");
 doc.header("Interpretacion conservadora");
 doc.lines("Una muestra de 10000 empresas sinteticas tiene mayor potencia para estudiar EL MODELO, no evidencia de que haya 10000 empresas reales calibradas por IRI.");
 doc.page("LIMITACIONES Y REPRODUCIBILIDAD","Lista de comprobacion de resultados");
 for(const line of [
 "01. Demanda y eventos estocasticos deben compartir semillas al comparar politicas.",
 "02. La politica de reabastecimiento usa existencias registradas y no inventario fisico oculto.",
 "03. La division de entrenamiento, validacion y prueba debe ser disjunta.",
 "04. Comparar contra no monitorear; informar delta economico y delta de IRI.",
 "05. Inspeccionar subgrupos, valores extremos y resultados adversos.",
 "06. Reportar los limites de SKU usados en cada empresa.",
 "07. No reutilizar la prueba reservada para ajustar pesos o algoritmos.",
 "08. Validar sensores con auditorias reales por SKU/ubicacion y fecha.",
 "09. Conservar los archivos JSON/CSV para reproducibilidad.",
 "10. Recoger historiales de empresas reales para validar externamente."
 ])doc.lines(line,{maxChars:98});
 doc.header("Informacion del experimento");
 doc.lines("Semilla: "+run.seed+"; version: "+(run.version||"desconocida")+
  "; algoritmo ganador: "+run.selected+"; empresas: "+count+".");
 doc.lines("Nota: los intervalos de bootstrap son descriptivos de la simulacion y pueden subestimar incertidumbre de modelo o sesgos de calibracion.");
 return doc.finish();
}
export function pdfFileName(run){return "IRL_reporte_"+(run?.counts?.total||run?.companyCount||0)+"_empresas.pdf";}
