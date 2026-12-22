"""Exercise the real Pages worker in Chromium. Never publish a test-only model."""
import gzip, hashlib, json, os, threading
from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from playwright.sync_api import sync_playwright
ROOT=Path("site").resolve()
models=ROOT/"tommy/models"
catalog_file=models/"catalog.json"
original=catalog_file.read_bytes()
catalog=json.loads(original)
available=[x for x in catalog["models"] if x["installed"]]
fixture=None
# When training is still running, exercise the complete client with a test-only constant model.
# It is removed in finally and never included in the deployed archive.
if not available:
    g="1k";fixture=models/"1k.json.gz"
    assert not fixture.exists()
    config={"profileWinners":{},"models":[]}
    profiles={}
    for profile in ("conservative","balanced","growth"):
        key=profile+"__gradient_boosting"
        config["profileWinners"][profile]={"winner":key}
        config["models"].append({"key":key,"baseKey":"gradient_boosting","members":["gradient_boosting"],"threshold":.75,"margin":0.,"serviceFloor":None,"keepOnly":False,"validationResidual":.001})
        profiles[profile]={"passed":False,"checks":{"testOnly":False}}
    constant=lambda x:{"kind":"constant","value":x}
    m={"feasible":constant(.99),"value":constant(2.),"service":constant(0.)}
    bundle={"generation":g,"config":config,"release":{"profiles":profiles},"models":{"gradient_boosting":m,"extra_trees":m},"mask":[True]*889,"lo":[-100]*889,"hi":[100]*889}
    with gzip.open(fixture,"wt",encoding="utf-8") as f:json.dump(bundle,f)
    item={"generation":g,"label":"Tommy browser test only","installed":True,"status":"review_required","profiles":profiles,"file":fixture.name,"sha256":hashlib.sha256(fixture.read_bytes()).hexdigest()}
    catalog["models"]=[item if x["generation"]==g else x for x in catalog["models"]]
    catalog_file.write_text(json.dumps(catalog))
    available=[item]
server=ThreadingHTTPServer(("127.0.0.1",0),partial(SimpleHTTPRequestHandler,directory=str(ROOT)))
thread=threading.Thread(target=server.serve_forever,daemon=True);thread.start()
try:
    with sync_playwright() as pw:
        browser=pw.chromium.launch(headless=True,args=["--no-sandbox"])
        page=browser.new_page()
        page.set_default_timeout(240000)
        page.goto(f"http://127.0.0.1:{server.server_port}/tommy/")
        page.wait_for_selector("#models .model")
        assert page.locator("#models .model").count()==4
        page.click("#example")
        page.wait_for_function("document.querySelector('#raw').value.length > 100")
        for item in available:
            page.select_option("#generation",item["generation"])
            page.click("#run")
            page.wait_for_function("!document.querySelector('#run').disabled",timeout=240000)
            assert page.locator("#status").inner_text()=="Consulta finalizada.",page.locator("#status").inner_text()
            assert page.locator("#results h3").count()==1
        page.click("#compare")
        page.wait_for_function("!document.querySelector('#compare').disabled",timeout=240000)
        assert page.locator("#results h3").count()==len(available)
        assert page.locator("#download").is_enabled()
        page.click("#explain")
        page.wait_for_function("!document.querySelector('#explain').disabled",timeout=240000)
        assert page.locator("#status").inner_text()=="Análisis finalizado.",page.locator("#status").inner_text()
        assert page.locator("#results h3").count()==2
        page.click("#stress")
        page.wait_for_function("!document.querySelector('#stress').disabled",timeout=240000)
        assert page.locator("#status").inner_text()=="Análisis finalizado.",page.locator("#status").inner_text()
        assert "combined" in page.locator("#results pre").inner_text()
        # Validate the historical archive using the exact deployed static files.
        for viewport in ({"width":1280,"height":900},{"width":390,"height":844}):
            history=browser.new_page(viewport=viewport,accept_downloads=True)
            history.goto(f"http://127.0.0.1:{server.server_port}/historial/")
            history.wait_for_selector(".run")
            assert history.locator(".stat").count()==6
            assert history.locator(".check").count()==7
            assert history.locator(".stage").count()==27
            history.fill("#search","47942684336")
            assert history.locator(".run").count()==1
            history.locator(".run button").click()
            history.wait_for_selector("#detailBody details")
            history.locator("#detailBody details summary").first.click()
            history.get_by_role("button",name="Ver aquí").first.click()
            history.wait_for_function("document.querySelector(\'#detailBody pre\').textContent.includes(\'configuration\')")
            with history.expect_download() as downloaded:
                history.get_by_role("button",name="Descargar fuente exacta (.gz)").first.click()
            assert downloaded.value.failure() is None
            history.click("#close")
            assert history.evaluate("document.documentElement.scrollWidth <= innerWidth+1")
            history.close()
        print("HISTORY_PAGES_BROWSER_OK",flush=True)
        browser.close()
    print("TOMMY_PAGES_BROWSER_OK",json.dumps({"testedGenerations":[x["generation"] for x in available],"testFixtureOnly":fixture is not None}),flush=True)
finally:
    server.shutdown();server.server_close();thread.join()
    catalog_file.write_bytes(original)
    if fixture is not None:fixture.unlink(missing_ok=True)
