"""V5.4: inventory of observable fields. Explicitly distinguish provenance from validation."""
import json,argparse
from projection import KEYS,SCHEMA
from features import COMPANY,LABOR,WAREHOUSE,PRODUCT,EQUIPMENT
from scientific import category
UNITS={"sku":"distinct SKU","budget":"USD","workingCapital":"USD","wage":"USD/hour","price":"USD","cost":"USD","laborCost":"USD/hour","demandEstimate":"units/day","record":"units","leadTimeDays":"days","latencyDays":"days","lifeYears":"years","rangeM":"m","rackHeightM":"m","routeDistanceM":"m","fixedReadDistanceM":"m","nominalReadsPerSec":"reads/s","effectiveReadsPerSec":"reads/s","setupMinutes":"min","handlingSeconds":"s","verifySeconds":"s","trainingHoursPerWorker":"hours/worker","trainingFee":"USD","annualMaintenance":"USD/year","annualLicense":"USD/year","tagPrice":"USD/tag","scanPrice":"USD/read","coverage":"fraction","availability":"fraction","readProbability":"fraction","falsePositiveRate":"fraction","metalFraction":"fraction","liquidFraction":"fraction","occlusion":"fraction"}
def dictionary():
    fields=[]
    for group,keys in (("company",COMPANY),("labor",LABOR),("warehouse",WAREHOUSE),("product",PRODUCT),("equipment",EQUIPMENT)):
        for k in keys:
            fields.append({"id":group+"."+k,"field":k,"category":group,"unit":UNITS.get(k),"sourceCode":"v403/features.py","evidenceGrade":"unclassified","numericValue":None,"distribution":None,"source":None,"independentValidation":False,"status":"requires parameter-level provenance audit"})
    return {"version":"5.4","gradeDefinitions":{"A":"independent field measurement","B":"experimental paper with comparable conditions","C":"manufacturer specification; not field validation","D":"engineering assumption with justification","E":"uncalibrated synthetic assumption"},"notes":["Historical SUSB employment strata and derived M5 sales profiles do not calibrate individual sensor fields.","Null values are deliberately not invented. Every field needs units, distribution, source, and uncertainty verified against the generator."],"fields":fields,"projectionSchema":SCHEMA,"projection":[{"key":k,"group":category(k),"transform":"signed_log1p"} for k in KEYS]}
if __name__=="__main__":
    p=argparse.ArgumentParser();p.add_argument("--out",required=True);a=p.parse_args()
    from pathlib import Path
    Path(a.out).write_text(json.dumps(dictionary(),indent=2,allow_nan=False))
