# Cierre científico V5.30

¿Puede un modelo recomendar una tecnología o combinación de conteo adecuada a una empresa nueva a partir de observaciones iniciales, sin simular su futuro durante la consulta? ¿Aporta la IA una ventaja frente a métodos convencionales bajo condiciones equivalentes?

Investigación computacional retrospectiva y predictiva, no validación industrial. Se congela la fase experimental en V5.30. No se añaden tecnologías, parámetros, empresas ni simulaciones para este cierre. Los horizontes, SKU, catálogos y almacenes cambian históricamente; deben leerse en la configuración de cada ejecución, no proyectarse retrospectivamente.

## Lista de cierre
- **Consolidar el historial V1.0–V5.30** — documentado con brechas. Ejecuciones API, configuraciones, artefactos archivados, hitos y commits; los lotes sin reporte permanecen marcados.
- **Documentar parámetros y supuestos** — documentado. Tabla de parámetros y YAML fijado por SHA; no extrapolar etapas.
- **Comparar mejores métodos en condiciones equivalentes** — documentado. V5.16 y V5.25 emparejados, V4.2 separado por modalidad.
- **Determinar ventaja demostrable de la IA** — documentado. No se demuestra superioridad general ni necesidad; preservar resultado negativo.
- **Documentar límites y amenazas a la validez** — documentado. Sección de validez interna/externa/estadística y constructo.
- **Redactar conclusiones científicas** — documentado. Conclusiones condicionadas y cierre experimental.
- **Preservar códigos, resultados y evidencia reproducible** — documentado con brechas. Código en Git por SHA, fuentes exactas de informes, índice de artefactos y respaldos; no todos los datos brutos están preservados públicamente.

## Cronología de experimentos

### V1.0–V1.x — Nacimiento del laboratorio

- Parámetros: 1.000 perfiles, 600/200/200; 24 configuraciones; siete factores originales (frecuencia, latencia, cobertura, exactitud, granularidad, corrección, costo). CI de 30 días y límite de 12 SKU, 3 generaciones, población 6, 8 escenarios; no equivale a todos los SKU representativos de una empresa.
- Hallazgo: El código inicial y trabajos de CI confirman el desarrollo y las ejecuciones. Los resultados originales de los lotes de 1.000 no fueron localizados; se registra el estado de sus jobs y el código exacto. Inicio: ac5fc9cf60be40d351abe5fea168e50d2bf80ef7.
- Límite: No atribuir resultados de V2.0 ni parámetros de tres almacenes a V1.
- Ejecuciones: [#47939778090](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47939778090), [#47940947764](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47940947764), [#47942245830](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47942245830), [#47942403038](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47942403038), [#47942493105](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47942493105), [#47942554539](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47942554539)

### V2.0 — Lotes ampliados

- Parámetros: 10.000 perfiles; 6.000/2.000/2.000; ejemplos CI de 30 días, 12 SKU, semilla 2026, misma configuración nominal de búsqueda. Calibración de distribución agregada de tamaños, no ajuste industrial de costos.
- Hallazgo: Los 13 originales preservados incluyen configuración, métricas de prueba y SHA. Los lotes repetidos no son 130.000 empresas independientes; consultar identidad y semilla.
- Límite: Evidencia de ejecución y calibración parcial: no representatividad LATAM demostrada.
- Ejecuciones: [#47942684336](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47942684336), [#47943107452](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47943107452), [#47943972910](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47943972910), [#47945386280](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47945386280), [#47945603014](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47945603014), [#47945851709](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47945851709), [#47946300804](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47946300804), [#47955981713](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47955981713), [#47960716716](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47960716716), [#47968269887](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47968269887), [#48070059643](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48070059643), [#48072540451](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48072540451), [#48403512577](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48403512577)

### V2.1 — MEGA de sensibilidad

- Parámetros: 10.000 perfiles; 2.000 empresas de prueba congeladas × 12 escenarios × 2 repeticiones; 365 días y hasta 96 SKU. 48.000 evaluaciones de estrés completadas; 8 shards. Selección del modelo en entrenamiento/validación.
- Hallazgo: Escenario de referencia: ganancia ponderada simulada 18,47% según métrica original respecto a no monitorizar. El informe contiene 12 escenarios. No confundir esta métrica con ROI industrial ni con las posteriores.
- Límite: El primer intento falló; la corrida completada tiene artefacto 16118085448.
- Ejecuciones: [#47945851771](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47945851771), [#47946300907](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47946300907)

### V3.0 anual — Tres almacenes, gestión dinámica

- Parámetros: 10.000 perfiles, 365 días, 8 SKU representativos; 56.000 evaluaciones; políticas belief, Q-learning, bandit, Bayes, evolución, estática, convencional, sin monitoreo.
- Hallazgo: El conteo convencional superó las políticas aprendidas en la métrica histórica de referencia. No usar los aumentos antiguos como prueba de ROI absoluto.
- Límite: Cohorte y métrica históricas; límite de SKU y horizonte reducido.
- Ejecuciones: [#47955981584](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47955981584)

### V3.0 cinco años — Extensión a 1.825 días

- Parámetros: 10.000 perfiles, 1.825 días, 8 SKU, 56.000 evaluaciones; misma familia de políticas.
- Hallazgo: La escala de las ganancias relativas es sensible al denominador, motivando la auditoría V3.1. Convencional lideró la métrica histórica de referencia.
- Límite: Los porcentajes de V3.0 no deben compararse directamente con V3.1.
- Ejecuciones: [#47960716755](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47960716755)

### V3.1 — Auditoría de cinco años

- Parámetros: 10.000 perfiles, 1.825 días, 8 SKU, semilla 2031; 56.000 evaluaciones; 100 × diferencia económica descontada / ventas potenciales no descontadas.
- Hallazgo: En referencia: convencional 0,2801 en la nueva métrica; Q-learning 0,2359; bandit 0,1424. El convencional sigue siendo un benchmark exigente.
- Límite: Métrica normalizada, no porcentaje de acierto ni ROI; datos sintéticos.
- Ejecuciones: [#47968269970](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/47968269970)

### V3.2 — Empresarios virtuales a diez años

- Parámetros: 10.000 perfiles, 3 almacenes, 10–500 SKU, 3.650 días, semilla 2042, ventas M5 como proxy. 16 políticas; 23 referencias. Recuperación de reportes sin resimular.
- Hallazgo: El consolidado recuperado registra 192.000 evaluaciones holdout y campeón business_adaptive_cycle. El run completo falló al consolidar; la recuperación es un evento separado, no un nuevo torneo.
- Límite: El historial de recuperación conserva la fuente del run fallido. M5 calibra patrones de ventas, no desempeño de sensores.
- Ejecuciones: [#48068357323](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48068357323), [#48069038480](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48069038480), [#48072540413](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48072540413), [#48403512679](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48403512679)

### V3.3 — Equipos paramétricos

- Parámetros: Separación equipo/estrategia, especificaciones fijas/aleatorias/orientadas por evidencia, cobertura, física, compatibilidad, transición y plantilla.
- Hallazgo: Auditorías sucesivas incluyen control de cobertura, trabajo equivalente y comparación selectiva; los informes se preservan por run. No establecen una tecnología ganadora universal.
- Límite: La repetición de auditorías de ingeniería no equivale a validación industrial.
- Ejecuciones: [#48456746013](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48456746013), [#48457093840](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457093840), [#48457141166](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457141166), [#48457146647](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457146647), [#48457492180](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457492180), [#48457495864](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457495864), [#48457537106](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457537106), [#48457608249](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457608249), [#48457614084](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457614084), [#48457619523](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457619523), [#48457683141](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457683141), [#48457920495](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48457920495)

### V3.4–V3.5 — Base contrafactual y preparación del selector

- Parámetros: Separación empresa y modo de equipos, diez años, candidatos y factibilidad. V3.5: 21 empresas, 63 grupos, 5.406 candidatos, 10.812 intentos; 7.442 factibles, 3.370 inviables; 74.420 registros anuales.
- Hallazgo: Preparación técnica del dataset, no validación confirmatoria. No usar SKU futuro, stock físico oculto ni resultados como características de entrada.
- Límite: Tamaño exploratorio, cobertura de combinaciones no equivale a representatividad.
- Ejecuciones: [#48459220513](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48459220513), [#48462011183](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48462011183)

### V4.0 — Selector predictivo sin simular en inferencia

- Parámetros: 84 empresas (56 entreno / 14 validación / 14 prueba); 3 modos de equipos por empresa; diez años de etiquetas contrafactuales; 18 resultados de métodos/controles.
- Hallazgo: Extra Trees all fue seleccionado en validación; los resultados de las 14 firmas de prueba son exploratorios, no base para reselección.
- Límite: Oráculo finito; muestra pequeña; no predice ventas futuras reales.
- Ejecuciones: [#48474191869](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48474191869)

### V4.0.1–V4.0.2 — Ablaciones de física, costos y lectura

- Parámetros: V4.0.1: 28 empresas, semilla 401026, T0–T6. V4.0.2: 42 empresas, replay T5 y cohorte fresca R0–R6, lectura y reconteo pagados.
- Hallazgo: Los resultados dependen de cobertura, costo, materiales, capacidad y tratamiento de lecturas; el replay original fue verificado. No se justifica RFID por su velocidad nominal aislada.
- Límite: Ablaciones sintéticas; brazos con conjuntos factibles distintos, T6 optimista.
- Ejecuciones: [#48551273628](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48551273628), [#48577224667](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48577224667)

### V4.0.3 — Reentrenamiento corregido

- Parámetros: 140 nuevas empresas, 84/28/28; 84 grupos de test, 10.366 candidatos; políticas R2/R4 y cantidades de equipos explícitas.
- Hallazgo: Gradient Boosting random fue congelado en validación. Se preservan ambos resultados y los intentos fallidos del mismo workflow.
- Límite: Cohorte independiente pequeña, horizonte diez años y oráculo finito.
- Ejecuciones: [#48590689888](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48590689888), [#48590715427](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48590715427)

### V4.1 — Individuales frente a comités

- Parámetros: 42 firmas test / 126 grupos, 14.826 candidatos; 84 base train, 28 meta-fit, 28 tuning. 16 individuales y seis comités además de controles.
- Hallazgo: Extra Trees all fue ganador congelado; se conserva comparación pareada del comité y tiempos. Un ensamble no es automáticamente mejor.
- Límite: Los tiempos excluyen preparación y carga de modelos.
- Ejecuciones: [#48717921512](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48717921512)

### V4.2 — Tommy Base: confirmación por perfil de riesgo

- Parámetros: 70 desarrollo, 56 prueba independiente / 168 grupos, 20.257 candidatos; perfil conservador, equilibrado y crecimiento; diez años.
- Hallazgo: Balanced Gradient Boosting all: captura normalizada 87,56%, monetaria 84,73%, top-1 54,76%, inviabilidad 0%, incumplimiento de servicio 1,19% de grupos. Equilibrado y crecimiento aprobaron gates; conservador no.
- Límite: La captura del óptimo finito no es probabilidad de acierto ni validez industrial.
- Ejecuciones: [#48804555555](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48804555555)

### V4.3 / V5.0 — MEGA 1K/3K/10K y publicación de Tommy

- Parámetros: Tres líneas acumulativas, separación 60/20/20, ondas y checkpoints. Recuperación de shards y pausa explícita.
- Hallazgo: Ni fallo ni cancelación se presentan como entrenamiento finalizado. El run 49390342624 fue la pausa (workflow exige resume manual), no liberación de modelos finales.
- Límite: No se acreditan resultados 1K/3K/10K completos. Preservación de checkpoints y código, no nueva simulación.
- Ejecuciones: [#48848720728](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48848720728), [#48849037256](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/48849037256), [#49354880418](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49354880418), [#49390342624](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49390342624)

### V5.1–V5.7 — Explicabilidad y auditoría científica

- Parámetros: Trazas fieles, Shapley agrupado, Glass, diccionario de evidencia, comprobación analítica, sensibilidad Morris/Sobol, estrés del simulador y separación de calibración.
- Hallazgo: Implementaciones identificadas por commits y CI técnico. No se asigna una puntuación independiente a cada número de versión que no tiene torneo separado.
- Límite: Ver cronología de commits y pruebas; no confundir funcionalidades con evidencia confirmatoria.
- Ejecuciones: 

### V5.8 — Validación de estrés y sensibilidad

- Parámetros: Cohorte de desarrollo, cartera restringida; estrés, Morris, Sobol y convergencia; semilla final 54026 reservada.
- Hallazgo: Se preserva el reporte de estrés y sensibilidad. Los resultados bajo perfil adverso motivan Robust y Glass; no constituye confirmación industrial.
- Límite: No fit nuevo en este torneo, intervalos exploratorios.
- Ejecuciones: [#49399091624](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49399091624)

### V5.9 — Robust y Glass

- Parámetros: 77 firmas nuevas, cuatro semillas, diez años; comparación Base, Robust, Glass y oráculo. Convergencia y plantilla.
- Hallazgo: Se conservan resultados congelados, diagnóstico de mano de obra y convergencia. Métodos deben compararse en la misma selección de firmas y condiciones.
- Límite: Dominios sintéticos, peso de escenarios no representa probabilidades reales.
- Ejecuciones: [#49704737768](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49704737768)

### V5.10–V5.15 — Respuesta al revisor y necesidad de IA

- Parámetros: Benchmark común, curvas anidadas, topología/22 referencias, evaluación congelada recuperada; comparación retrospectiva de 28 firmas y híbrido fresco de 12 firmas.
- Hallazgo: Se preserva el fallo inicial y su recuperación, el modelo congelado y el benchmark convencional. Reusar resultados de desarrollo no es test independiente; no se prueba necesidad de IA por comparación retrospectiva.
- Límite: Ningún número de versión intermedio sin corrida separada recibe métricas inventadas; consultar commits V5.10–V5.15.
- Ejecuciones: [#49708454503](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49708454503), [#49710453887](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49710453887), [#49712134085](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49712134085), [#49823149776](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49823149776)

### V5.16 — Robust Hybrid frente a heurística a presupuesto idéntico

- Parámetros: 18 firmas nuevas, diez años, tres escenarios, 2 semillas forecast y 4 evaluación; 54 episodios para Robust8 y Heuristic8, 121 optimización directa.
- Hallazgo: Robust8 recuperó 99,41% de incremento medio VAN de búsqueda directa con 55,37% menos episodios. Diferencia de utilidad normalizada vs heurística: -0,00000972 (IC -0,00010430 a +0,00006882); no concluyente.
- Límite: Tiempos atribuidos, no latencia de despliegue independiente; muestra pequeña.
- Ejecuciones: [#49823389113](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49823389113)

### V5.17 — Calibración financiera, ranking y ventas M5

- Parámetros: 12 nuevas firmas sintéticas y 12 con perfiles M5, semilla 518026/518126; tres escenarios, 2/4 forecast/evaluación; scores financieros, TOPSIS, racing y fusión.
- Hallazgo: Comparaciones a presupuesto igual en informes separados; diferencia entre datos sintéticos y proxy de ventas se conserva. No se identifica causalmente todos los efectos del uso de M5.
- Límite: Sin calibración de resultados industriales; racing no garantiza probabilidad de selección.
- Ejecuciones: [#49949293275](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49949293275)

### V5.18–V5.24 — Sensibilidad, topología, secuencias y recuperación

- Parámetros: Dominio de 1–20 almacenes y años experimental, redes de cardinalidad variable, secuencias anuales, 24 train/12 validación/18 test; tres semillas generador y entrenamiento, 2 forecast/4 evaluación; seis casos temporales.
- Hallazgo: V5.24 falló en la consolidación y recuperó un caso usando modelos congelados (no reentrenó). Se documentan commits V5.18–V5.24, reporte temporal y evaluación recuperada.
- Límite: Comparación temporal y estática usa esfuerzo distinto; casos confunden horizonte y topología; no extrapolar.
- Ejecuciones: [#49966117760](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49966117760), [#49970913208](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49970913208)

### V5.25 — MEGA: campeonato calibrado de algoritmos

- Parámetros: 1.000 firmas: 600/200/200, máximo 32 candidatos, tres escenarios y planificación anual. 200 test; 54 episodios para Hybrid8. Dominios de años y sitios variables, 50 casos M5; 40 de dominio histórico estricto.
- Hallazgo: Hybrid8 calibrado: VAN incremental medio USD 3.687.383; aprendido Gradient Boosting8: USD 3.571.140. Ventaja calibrado 0,00647 pp en utilidad normalizada ajustada por riesgo (IC 0,00146 a 0,01238 pp). Directa: USD 3.740.917 con 168,69 episodios; calibrado conserva 98,57% del VAN medio directo. Cero inviabilidad o incumplimiento en estos tres métodos.
- Límite: Test de desarrollo independiente del ajuste; no usa semilla final reservada 54026 ni evidencia de campo. No garantiza que calibrado domine todos los ML.
- Ejecuciones: [#49969345682](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49969345682), [#49969454360](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/49969454360)

### V5.26–V5.27 — Mecanismos RFID vs manual

- Parámetros: V5.26 fallido. V5.27: 8 firmas, volumen ×1/4/16 (24 celdas), tres años, dos escenarios y dos semillas; reconciliación observable, flotas pagadas, etiqueta de proveedor.
- Hallazgo: Separa hipótesis de escala, lectura, verificación y costo; no se puede atribuir un efecto combinado a un solo factor. El reporte de V5.27 registra comparaciones emparejadas.
- Límite: Ocho firmas por estrato; no causalidad industrial. Etiquetado de proveedor desplaza costo.
- Ejecuciones: [#50159608726](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/50159608726), [#50161596793](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/50161596793)

### V5.28 — Restricción de contratación

- Parámetros: 1.000 firmas, tres almacenes, tres años, dos escenarios, una semilla de evento por escenario; L0 libre, L1 20%, L2 10%, L3 5%, L4 0%; 246.720 celdas candidato-escenario.
- Hallazgo: RFID 136→67 selecciones de L0 a L4; manual 609→647. La carga humana de reconteo R2 explica parte de la desventaja. No se respaldó que congelar contrataciones favorezca automáticamente RFID.
- Límite: Elección ex post, no modelo predictivo; cuotas de ingeniería.
- Ejecuciones: [#50210750247](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/50210750247)

### V5.29 — Factorial de verificación

- Parámetros: 1.000 firmas, cinco cuotas, protocolos P0–P4 y P3S solo en L4; 1.282.944 celdas; tres años, referencia y demanda +30%.
- Hallazgo: Quitar reconteo secundario aumenta selección RFID pero deteriora IRI. En 573 firmas con RFID fijo comparable, P3S vs P3 reduce error 0,70 unidades y mejora VAN medio USD 26.730 (IC exploratorio 1.580–55.372).
- Límite: No eliminar todos los controles; mismo hardware y cohorte condicionada, no generalización.
- Ejecuciones: [#50302215837](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/50302215837)

### V5.30 — Cierre: calidad y elección conjunta

- Parámetros: 1.000 firmas, 35 celdas por firma, 1.727.040 candidato-escenario; tres almacenes, tres años, referencia y +30%; 5 cuotas y 7 protocolos. P4 referencia estricta; P3S; Q0; Q15 (2,5%/15d); Q30 (5%/30d); Q60 (10%/60d); QHIGH (10%/30d). Exigir IRI unitario y monetario ≤ P4 en ambos escenarios.
- Hallazgo: Con L4: +USD 36.336 VAN medio (IC exploratorio 23.958–50.477), 174 empresas ganan y 826 empatan; mediana cero. IRI 4,081→3,908, IRI monetario 513,63→488,42; auditoría 5.015→4.716 horas. RFID 67→69. Ninguna política universal nueva reemplaza racionalmente P4 en todas las firmas.
- Límite: Control de calidad impuesto ex post; misma población/semillas V5.28–29; no prueba independiente ni capacidad predictiva.
- Ejecuciones: [#50569968203](https://github.com/magalarza726-del/EMPRESA-VIRTUAL/actions/runs/50569968203)

## Comparaciones

- **V4.2 — Balanced Gradient Boosting all**; muestra: 56; presupuesto: 0 simulaciones durante inferencia; resultado: 87,56% captura normalizada del oráculo; top-1 54,76%; aprobación técnica. Opción predictiva sin simulación; no comparar directamente con V5.25.

- **V5.16 — Robust8 / Heuristic8**; muestra: 18; presupuesto: 54 episodios cada uno; resultado: Diferencia normalizada -0,00000972 (IC cruza cero). IA no demuestra superioridad estadística al presupuesto igual.

- **V5.25 — Calibrated NPV8**; muestra: 200; presupuesto: 54 episodios; resultado: VAN Δ medio 3.687.383; utilidad normalizada 0,00214306; regret 0,00012362. Referencia recomendada para preselección con simulación.

- **V5.25 — Gradient Boosting8**; muestra: 200; presupuesto: 54 episodios; resultado: VAN Δ medio 3.571.140; utilidad normalizada 0,00207833; regret 0,00018835. Inferior al calibrado en comparación primaria pareada; no inferioridad universal.

- **V5.25 — Directa**; muestra: 200; presupuesto: 168,69 episodios medios; resultado: VAN Δ medio 3.740.917; utilidad normalizada 0,00214822; regret 0,00011846. Referencia costosa de búsqueda en el conjunto finito; no el oráculo omnisciente.

- **V5.30 — Elección ex post tecnología + protocolo**; muestra: 1000; presupuesto: 1.727.040 celdas en el experimento; resultado: +36.336 USD VAN vs P4 L4; 174 mejoras, 826 empates. Diagnóstico operativo; no competidor predictivo de V4.2.

## Parámetros y supuestos
- **Empresa**: sector, región/mercado, tamaño, SKU y valor/costo unitario, demanda y variabilidad histórica, presupuesto, capital, activos existentes, trabajadores, almacenes y compatibilidad. Perfiles generados; precios/USD y costos son priors sintéticos o informados por evidencia, no cotizaciones universales. Topología y horizonte cambian entre experimentos.
- **Tecnología y estrategia**: frecuencia (intervalo de observación), latencia (tiempo hasta reconciliar), cobertura (ubicaciones/SKU), exactitud, granularidad (unidad/caja/pallet), corrección, costos, capacidad, política de lectura y verificación, flota. Estrategia separada del hardware; adquisición, mantenimiento, etiquetas, capacitación, retirada, vida útil, salvamento y mano de obra pagada. Disponibilidad/compatibilidad son restricciones.
- **Operaciones**: registros ERP, demanda estimada, plazos, errores transaccionales observados, auditorías previas, productividad, plantilla y cuota. Demanda futura, inventario físico oculto, shocks, semilla o resultados contrafactuales no son predictores. El simulador sí los usa para evaluar. Picking y auditoría consumen capacidad compartida.
- **Decisión económica**: VAN incremental vs mantener, utilidad ajustada por riesgo, restricción de servicio, regret frente a oráculo finito. VAN es suma descontada de flujos simulados; TCO/LCC consideran ciclo de vida; retorno y TOPSIS son comparadores. Pesos de escenarios iguales no son probabilidades empíricas. Normalización y benchmarks varían; leer reporte original.
- **Aprendizaje**: Gradient Boosting, Extra Trees, Random Forest, Ridge, Glass, Robust, comités; scores VAN calibrados y heurísticos; candidatos finales simulados en híbridos. Separar empresas, variantes paramétricas y semillas entre train/validación/test. Congelar ganador antes de test; no reutilizar test para ajuste sin reclasificarlo.
- **Calidad (V5.30)**: IRI absoluto unitario y monetario por SKU-ubicación-día, servicio, horas de auditoría, verificaciones, restricciones de contratación. IRI monetario pondera discrepancia por costo, no pérdida realizada. Umbral 1 impide superar ambos errores respecto P4 en ambos escenarios dentro de la simulación, no garantía prospectiva.

## Limitaciones y amenazas a la validez
- Validez externa: empresas sintéticas/semisintéticas; M5 es proxy de ventas, no evidencia de costos, exactitud RFID ni resultados reales en LATAM.
- Validez interna: controles pareados y semillas comunes reducen ruido, no eliminan sesgo estructural del simulador. V5.28–V5.30 comparten cohorte y semillas; no son réplicas independientes.
- Validez de constructo: métricas cambian por etapa (porcentaje histórico, normalización por ventas, captura del oráculo, VAN, IRI). No construir una clasificación transversal con números de distinta definición.
- Validez estadística: tests pequeños en V4.x/V5.16/17; intervalos secundarios exploratorios y no ajustados por multiplicidad; ausencia de diferencia no prueba equivalencia. V5.25 no utiliza la semilla final reservada.
- Validez de inferencia: V5.30 elige con resultados futuros observados; no prueba predicción previa. Oráculo finito no garantiza óptimo de todas las tecnologías del mundo. Búsqueda temporal y estática con presupuesto distinto.
- Validez operacional: costos, capacidad, geometría y errores de lectura requieren calibración empírica. Una mejora de VAN simulado no es ahorro observado. Restringir IRI por construcción no prueba calidad industrial.
- Trazabilidad: API visible, fallos/reintentos y recuperación, artefactos expirados, primeras demostraciones manuales no registradas; falta de evidencia queda explícita. La bitácora es una reconstrucción, no una transcripción completa de cada sesión.

## Conclusiones científicas
- Sí es técnicamente posible construir un selector predictivo que no simule el futuro durante la consulta. V4.2 lo demuestra en un test sintético limitado; no demuestra validez real.
- No se ha demostrado que IA sea necesaria ni que supere todos los métodos tradicionales. En V5.25 el ranking VAN calibrado supera al aprendido bajo presupuesto idéntico; V5.16 no detecta ventaja concluyente respecto a heurística.
- Si se permite simular candidatos finalistas, el ranking calibrado es el benchmark prioritario dentro del protocolo V5.25; si no se permite, Tommy Base V4.2 equilibrado es la referencia predictiva. Son modalidades distintas.
- La tecnología apropiada depende de restricciones, mano de obra, estado inicial, cobertura, verificación y calidad. No forzar RFID, manual ni drones; en V5.30 la selección conjunta cambia el protocolo en 174 firmas y la tecnología solo en 52.
- Cerrar la fase experimental en V5.30. No extender la investigación para intentar confirmar una preferencia de método o tecnología. La validación en empresas reales, muestreo adaptativo y nuevos modelos quedan como trabajo futuro.

## Evidencia
Consulta el [historial navegable](../historial/index.html) y el [índice de auditoría](../historial/datos/auditoria.json). Los respaldos identificados por nombre y SHA-256 permanecen preservados fuera de Pages cuando no son archivos públicos.
