"""Local prototype HTTP API for V5 integration. Bind loopback; not a public production service."""
import argparse,json,subprocess,tempfile,threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from selector42 import Selector
ROOT=Path(__file__).resolve().parents[1]
MAX_BYTES=4*1024*1024
def prepare(raw):
    if not isinstance(raw,dict) or not isinstance(raw.get("company"),dict) or not isinstance(raw.get("catalogue"),list):raise ValueError("company and catalogue required")
    if not 1<=len(raw["catalogue"])<=200:raise ValueError("Catalogue must contain 1–200 offers")
    warehouses=raw["company"].get("warehouses",[])
    if len(warehouses)!=3 or any(not 1<=len(w.get("products",[]))<=500 for w in warehouses):raise ValueError("Require 3 warehouses, 1–500 product lines per site")
    if "plans" in raw and (not isinstance(raw["plans"],list) or len(raw["plans"])>300):raise ValueError("At most 300 custom plans")
    with tempfile.TemporaryDirectory() as d:
        i=Path(d)/"input.json";o=Path(d)/"prepared.json";i.write_text(json.dumps(raw,allow_nan=False))
        p=subprocess.run(["node",str(ROOT/"scripts/v403-prepare.mjs"),str(i),str(o)],capture_output=True,text=True,timeout=45,cwd=ROOT)
        if p.returncode:raise ValueError("Input rejected by the company/catalogue validator: "+p.stderr[-900:])
        return json.loads(o.read_text())
def make_handler(selector):
    lock=threading.Lock()
    class Handler(BaseHTTPRequestHandler):
        def send_json(self,status,data):
            body=json.dumps(data,allow_nan=False).encode()
            self.send_response(status);self.send_header("Content-Type","application/json; charset=utf-8");self.send_header("Content-Length",str(len(body)));self.send_header("Cache-Control","no-store");self.end_headers();self.wfile.write(body)
        def do_GET(self):
            if self.path=="/health":self.send_json(200,{"status":"ready","version":"4.2","contractVersion":"1.1","model":selector.key,"industrialCalibration":False})
            else:self.send_json(404,{"error":"not_found"})
        def do_POST(self):
            if self.path!="/recommend":self.send_json(404,{"error":"not_found"});return
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=MAX_BYTES:self.send_json(413,{"error":"invalid_body_size"});return
                if not self.headers.get("Content-Type","").startswith("application/json"):self.send_json(415,{"error":"expected_json"});return
                raw=json.loads(self.rfile.read(n))
                with lock:
                    data=selector.recommend(prepare(raw),raw.get("riskProfile"))
                self.send_json(200,data)
            except (ValueError,KeyError,TypeError,IndexError,subprocess.TimeoutExpired) as e:
                self.send_json(400,{"error":"invalid_request","message":str(e)[:1000]})
            except Exception:
                self.send_json(500,{"error":"inference_failed"})
        def log_message(self,format,*args):pass
    return Handler
def main():
    p=argparse.ArgumentParser();p.add_argument("--base",required=True);p.add_argument("--ensemble",required=True);p.add_argument("--release");p.add_argument("--port",type=int,default=8765);a=p.parse_args()
    selector=Selector(a.base,a.ensemble,a.release)
    server=ThreadingHTTPServer(("127.0.0.1",a.port),make_handler(selector))
    print("V42_LOCAL_API",server.server_address,flush=True);server.serve_forever()
if __name__=="__main__":main()
