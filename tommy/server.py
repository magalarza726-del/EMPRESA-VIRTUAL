"""Local Spanish Tommy V5 interface and versioned recommendation API."""
import argparse,json,subprocess,tempfile,threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from projection import ROOT
from registry import Registry
from api42 import prepare
from scientific import explain
from stress_lab import stress
MAX_BYTES=4*1024*1024

def make_handler(registry):
    lock=threading.Lock()
    class Handler(BaseHTTPRequestHandler):
        def send_bytes(self,status,body,content_type):
            self.send_response(status);self.send_header("Content-Type",content_type);self.send_header("Content-Length",str(len(body)));self.send_header("Cache-Control","no-store");self.send_header("X-Content-Type-Options","nosniff");self.send_header("Content-Security-Policy","default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'");self.end_headers();self.wfile.write(body)
        def send_json(self,status,data):self.send_bytes(status,json.dumps(data,allow_nan=False).encode(),"application/json; charset=utf-8")
        def local_host(self):
            host=self.headers.get("Host","").lower()
            return host in ("127.0.0.1:"+str(self.server.server_port),"localhost:"+str(self.server.server_port))
        def do_GET(self):
            if not self.local_host():self.send_json(403,{"error":"local_only"});return
            if self.path=="/":self.send_bytes(200,(ROOT/"tommy"/"index.html").read_bytes(),"text/html; charset=utf-8")
            elif self.path=="/api/models":
                with lock:data={"version":"5.0","models":registry.catalog(),"default":registry.default()}
                self.send_json(200,data)
            elif self.path=="/api/example":
                try:
                    with tempfile.TemporaryDirectory() as d:
                        p=Path(d)/"example.json"
                        subprocess.run(["node",str(ROOT/"scripts"/"v41-example.mjs"),str(p)],check=True,timeout=30,capture_output=True,cwd=ROOT)
                        self.send_json(200,json.loads(p.read_text()))
                except Exception:self.send_json(500,{"error":"example_unavailable"})
            else:self.send_json(404,{"error":"not_found"})
        def do_POST(self):
            if not self.local_host():self.send_json(403,{"error":"local_only"});return
            origin=self.headers.get("Origin")
            if origin and origin!="http://"+self.headers.get("Host",""):self.send_json(403,{"error":"same_origin_required"});return
            if self.path not in ("/api/recommend","/api/compare","/api/explain","/api/stress"):self.send_json(404,{"error":"not_found"});return
            try:
                n=int(self.headers.get("Content-Length","0"))
                if not 0<n<=MAX_BYTES:self.send_json(413,{"error":"invalid_body_size"});return
                if not self.headers.get("Content-Type","").startswith("application/json"):self.send_json(415,{"error":"expected_json"});return
                raw=json.loads(self.rfile.read(n))
                profile=raw.get("riskProfile","balanced")
                with lock:
                    g=raw.get("generation","auto")
                    if self.path=="/api/stress":data=stress(registry,raw["companyInput"],g,profile)
                    else:
                        req=prepare(raw["companyInput"])
                        if self.path=="/api/explain":data=explain(registry,req,g,profile)
                        else:data=registry.compare(req,profile) if self.path=="/api/compare" else registry.recommend(req,g,profile)
                self.send_json(200,data)
            except (ValueError,KeyError,TypeError,IndexError,FileNotFoundError,subprocess.TimeoutExpired) as e:self.send_json(400,{"error":"invalid_request","message":str(e)[:1200]})
            except Exception:self.send_json(500,{"error":"inference_failed","message":"Check model installation and runtime logs."})
        def log_message(self,format,*args):pass
    return Handler
def main():
    p=argparse.ArgumentParser();p.add_argument("--models-root",default="models");p.add_argument("--port",type=int,default=8765);a=p.parse_args()
    registry=Registry(a.models_root)
    server=ThreadingHTTPServer(("127.0.0.1",a.port),make_handler(registry))
    print("Tommy V5.0: http://127.0.0.1:"+str(a.port),flush=True)
    server.serve_forever()
if __name__=="__main__":main()
