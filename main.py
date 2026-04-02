import io, zipfile, math, sqlite3, asyncio, logging
import xml.etree.ElementTree as ET
from collections import defaultdict
from datetime import datetime, timedelta
from typing import Optional
from pathlib import Path
from contextlib import asynccontextmanager
from io import StringIO
import csv as csv_mod
import urllib.parse

import httpx
from fastapi import FastAPI, Query, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import HTMLResponse, StreamingResponse, Response

FEEDS = [
    "https://donnees.roulez-eco.fr/opendata/jour",
    "https://donnees.roulez-eco.fr/opendata/instantane",
]
REFRESH = 1800
DB = "history.db"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger(__name__)

DEPT_NAMES = {
    "01":"Ain","02":"Aisne","03":"Allier","04":"Alpes-de-Haute-Provence",
    "05":"Hautes-Alpes","06":"Alpes-Maritimes","07":"Ardèche","08":"Ardennes",
    "09":"Ariège","10":"Aube","11":"Aude","12":"Aveyron","13":"Bouches-du-Rhône",
    "14":"Calvados","15":"Cantal","16":"Charente","17":"Charente-Maritime",
    "18":"Cher","19":"Corrèze","21":"Côte-d'Or","22":"Côtes-d'Armor",
    "23":"Creuse","24":"Dordogne","25":"Doubs","26":"Drôme","27":"Eure",
    "28":"Eure-et-Loir","29":"Finistère","2A":"Corse-du-Sud","2B":"Haute-Corse",
    "30":"Gard","31":"Haute-Garonne","32":"Gers","33":"Gironde","34":"Hérault",
    "35":"Ille-et-Vilaine","36":"Indre","37":"Indre-et-Loire","38":"Isère",
    "39":"Jura","40":"Landes","41":"Loir-et-Cher","42":"Loire",
    "43":"Haute-Loire","44":"Loire-Atlantique","45":"Loiret","46":"Lot",
    "47":"Lot-et-Garonne","48":"Lozère","49":"Maine-et-Loire","50":"Manche",
    "51":"Marne","52":"Haute-Marne","53":"Mayenne","54":"Meurthe-et-Moselle",
    "55":"Meuse","56":"Morbihan","57":"Moselle","58":"Nièvre","59":"Nord",
    "60":"Oise","61":"Orne","62":"Pas-de-Calais","63":"Puy-de-Dôme",
    "64":"Pyrénées-Atlantiques","65":"Hautes-Pyrénées","66":"Pyrénées-Orientales",
    "67":"Bas-Rhin","68":"Haut-Rhin","69":"Rhône","70":"Haute-Saône",
    "71":"Saône-et-Loire","72":"Sarthe","73":"Savoie","74":"Haute-Savoie",
    "75":"Paris","76":"Seine-Maritime","77":"Seine-et-Marne","78":"Yvelines",
    "79":"Deux-Sèvres","80":"Somme","81":"Tarn","82":"Tarn-et-Garonne",
    "83":"Var","84":"Vaucluse","85":"Vendée","86":"Vienne",
    "87":"Haute-Vienne","88":"Vosges","89":"Yonne","90":"Territoire de Belfort",
    "91":"Essonne","92":"Hauts-de-Seine","93":"Seine-Saint-Denis",
    "94":"Val-de-Marne","95":"Val-d'Oise","971":"Guadeloupe",
    "972":"Martinique","973":"Guyane","974":"La Réunion","976":"Mayotte",
}

FUEL_MAP = {"gazole":"Gazole","sp95":"SP95","sp98":"SP98",
            "e10":"E10","e85":"E85","gplc":"GPLc"}

BRANDS_DB = {
    "TotalEnergies":    {"c1":"#D50032","c2":"#FF2D2D","short":"TOTAL","type":"petrolier","shape":"circle",
        "extra":'<circle cx="32" cy="32" r="18" fill="none" stroke="rgba(255,255,255,.25)" stroke-width="2.5"/>'
                '<circle cx="32" cy="32" r="12" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="1.5"/>',
        "text_color":"#fff"},
    "TotalAccess":      {"c1":"#CC0000","c2":"#FF4444","short":"ACCESS","type":"petrolier","shape":"circle",
        "extra":'<circle cx="32" cy="32" r="18" fill="none" stroke="rgba(255,215,0,.3)" stroke-width="2"/>',
        "text_color":"#FFD700"},
    "E.Leclerc":        {"c1":"#005BAC","c2":"#0078E7","short":"LECLERC","type":"supermarche","shape":"roundrect",
        "extra":'<rect x="10" y="42" width="44" height="4" rx="2" fill="rgba(255,255,255,.2)"/>'
                '<rect x="16" y="48" width="32" height="3" rx="1.5" fill="rgba(255,255,255,.12)"/>',
        "text_color":"#fff"},
    "Carrefour":        {"c1":"#004E9A","c2":"#0070D4","short":"CARREFOUR","type":"supermarche","shape":"roundrect",
        "extra":'<path d="M26 12 L38 12 L32 22 Z" fill="rgba(255,100,100,.4)"/>'
                '<path d="M26 52 L38 52 L32 42 Z" fill="rgba(100,100,255,.3)"/>',
        "text_color":"#fff"},
    "Carrefour Market": {"c1":"#004E9A","c2":"#0070D4","short":"C.MARKET","type":"supermarche","shape":"roundrect","extra":"","text_color":"#fff"},
    "Carrefour Contact":{"c1":"#004E9A","c2":"#3399DD","short":"CONTACT","type":"supermarche","shape":"roundrect","extra":"","text_color":"#fff"},
    "Intermarché":      {"c1":"#D4541E","c2":"#FF7E3D","short":"INTER","type":"supermarche","shape":"roundrect",
        "extra":'<text x="32" y="50" text-anchor="middle" font-size="7" font-weight="700" fill="rgba(255,255,255,.5)" font-family="system-ui">MARCHÉ</text>',
        "text_color":"#fff"},
    "Auchan":           {"c1":"#6EAA25","c2":"#8ED33A","short":"AUCHAN","type":"supermarche","shape":"roundrect",
        "extra":'<circle cx="32" cy="15" r="5" fill="rgba(255,255,255,.15)"/>',"text_color":"#fff"},
    "Super U":          {"c1":"#D0021B","c2":"#FF2D40","short":"U","type":"supermarche","shape":"circle",
        "extra":'<circle cx="32" cy="32" r="20" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="3"/>',"text_color":"#fff"},
    "Système U":        {"c1":"#D0021B","c2":"#FF2D40","short":"U","type":"supermarche","shape":"circle",
        "extra":'<circle cx="32" cy="32" r="20" fill="none" stroke="rgba(255,255,255,.3)" stroke-width="3"/>',"text_color":"#fff"},
    "BP":               {"c1":"#007B33","c2":"#00A84F","short":"bp","type":"petrolier","shape":"shield",
        "extra":'<path d="M18 14 L32 8 L46 14 L46 40 L32 48 L18 40 Z" fill="none" stroke="rgba(255,215,0,.35)" stroke-width="2"/>',
        "text_color":"#FFD700"},
    "Shell":            {"c1":"#FFB612","c2":"#FDD500","short":"SHELL","type":"petrolier","shape":"roundrect",
        "extra":'<path d="M32 12 L36 22 L46 22 L38 28 L41 38 L32 32 L23 38 L26 28 L18 22 L28 22 Z" fill="rgba(212,2,29,.2)" stroke="rgba(212,2,29,.15)" stroke-width="1"/>',
        "text_color":"#D4021D"},
    "Esso":             {"c1":"#002F6C","c2":"#004494","short":"ESSO","type":"petrolier","shape":"roundrect",
        "extra":'<rect x="8" y="44" width="48" height="5" rx="2.5" fill="rgba(220,38,38,.4)"/>',"text_color":"#fff"},
    "AVIA":             {"c1":"#1A2E5A","c2":"#2D4A8C","short":"AVIA","type":"petrolier","shape":"roundrect",
        "extra":'<rect x="10" y="10" width="44" height="3" rx="1.5" fill="rgba(228,0,43,.3)"/>',"text_color":"#E4002B"},
    "Casino":           {"c1":"#CC0E1F","c2":"#FF2233","short":"CASINO","type":"supermarche","shape":"roundrect","extra":"","text_color":"#fff"},
    "Géant Casino":     {"c1":"#CC0E1F","c2":"#FF2233","short":"GÉANT","type":"supermarche","shape":"roundrect","extra":"","text_color":"#fff"},
    "Netto":            {"c1":"#FFD200","c2":"#FFEA00","short":"NETTO","type":"supermarche","shape":"roundrect",
        "extra":'<rect x="8" y="8" width="48" height="48" rx="10" fill="none" stroke="rgba(0,0,0,.15)" stroke-width="2" stroke-dasharray="4,3"/>',
        "text_color":"#1A1A1A"},
    "Dyneff":           {"c1":"#003087","c2":"#0050CC","short":"DYNEFF","type":"petrolier","shape":"roundrect","extra":"","text_color":"#fff"},
    "Agip":             {"c1":"#006338","c2":"#008C4E","short":"AGIP","type":"petrolier","shape":"roundrect",
        "extra":'<circle cx="32" cy="14" r="5" fill="rgba(255,215,0,.25)"/>',"text_color":"#FFD700"},
    "ENI":              {"c1":"#006338","c2":"#008C4E","short":"ENI","type":"petrolier","shape":"circle","extra":"","text_color":"#FFD700"},
    "Elan":             {"c1":"#004F9F","c2":"#0068D1","short":"ELAN","type":"petrolier","shape":"roundrect","extra":"","text_color":"#fff"},
    "Vito":             {"c1":"#CC0E1F","c2":"#E83040","short":"VITO","type":"petrolier","shape":"roundrect","extra":"","text_color":"#fff"},
    "Colruyt":          {"c1":"#E21B2C","c2":"#FF3344","short":"COLRUYT","type":"supermarche","shape":"roundrect","extra":"","text_color":"#fff"},
    "Costco":           {"c1":"#E31837","c2":"#FF2D4A","short":"COSTCO","type":"supermarche","shape":"roundrect",
        "extra":'<rect x="8" y="42" width="48" height="6" rx="3" fill="rgba(0,93,170,.4)"/>',"text_color":"#fff"},
    "Cora":             {"c1":"#E3001B","c2":"#FF2244","short":"CORA","type":"supermarche","shape":"roundrect","extra":"","text_color":"#fff"},
    "Monoprix":         {"c1":"#89252C","c2":"#B93038","short":"MONO","type":"supermarche","shape":"roundrect",
        "extra":'<text x="32" y="50" text-anchor="middle" font-size="6" font-weight="600" fill="rgba(245,210,110,.5)" font-family="system-ui">PRIX</text>',
        "text_color":"#F5D26E"},
    "Lidl":             {"c1":"#0050AA","c2":"#0068DD","short":"LIDL","type":"supermarche","shape":"circle",
        "extra":'<circle cx="32" cy="32" r="19" fill="none" stroke="rgba(255,0,0,.3)" stroke-width="3"/>',"text_color":"#FFF000"},
    "Simply Market":    {"c1":"#E30613","c2":"#FF3344","short":"SIMPLY","type":"supermarche","shape":"roundrect","extra":"","text_color":"#fff"},
    "Elf":              {"c1":"#003DA5","c2":"#0055DD","short":"ELF","type":"petrolier","shape":"roundrect","extra":"","text_color":"#E40046"},
    "Indépendant":      {"c1":"#3F3F46","c2":"#52525B","short":"IND.","type":"independant","shape":"roundrect",
        "extra":'<circle cx="32" cy="20" r="4" fill="rgba(255,255,255,.1)"/><rect x="28" y="26" width="8" height="14" rx="2" fill="rgba(255,255,255,.08)"/>',
        "text_color":"#d4d4d8"},
    "Autre":            {"c1":"#3F3F46","c2":"#52525B","short":"?","type":"independant","shape":"roundrect","extra":"","text_color":"#a1a1aa"},
}

BRAND_KW = [
    ("totalenergies","TotalEnergies"),("total access","TotalAccess"),
    ("totalaccess","TotalAccess"),("total ","TotalEnergies"),
    ("bp ","BP"),("bp-","BP"),("shell","Shell"),("esso","Esso"),
    ("leclerc","E.Leclerc"),("e.leclerc","E.Leclerc"),
    ("carrefour market","Carrefour Market"),("carrefour contact","Carrefour Contact"),
    ("carrefour","Carrefour"),
    ("intermarche","Intermarché"),("intermarc","Intermarché"),("itm ","Intermarché"),
    ("auchan","Auchan"),
    ("hyper u","Super U"),("super u","Super U"),("u express","Super U"),
    ("systeme u","Système U"),("système u","Système U"),("magasins u","Super U"),
    ("casino","Casino"),("geant","Géant Casino"),("géant","Géant Casino"),
    ("netto","Netto"),("avia","AVIA"),("vito","Vito"),("dyneff","Dyneff"),
    ("agip","Agip"),("eni","ENI"),("elan","Elan"),("elf","Elf"),
    ("colruyt","Colruyt"),("costco","Costco"),("cora ","Cora"),("cora-","Cora"),
    ("monoprix","Monoprix"),("lidl","Lidl"),("simply","Simply Market"),
    ("independant","Indépendant"),("indépendant","Indépendant"),
]

def detect_brand(adr, vil, svcs, auto=""):
    text = f"{adr} {vil} {auto} {' '.join(svcs)}".lower()
    for kw, brand in BRAND_KW:
        if kw in text: return brand
    return "Indépendant"

def get_brand_info(n):
    return BRANDS_DB.get(n, BRANDS_DB["Autre"])

_SVG_CACHE = {}

def build_logo_svg(brand_name):
    if brand_name in _SVG_CACHE:
        return _SVG_CACHE[brand_name]
    info = BRANDS_DB.get(brand_name, BRANDS_DB["Autre"])
    c1, c2, short, tc = info["c1"], info["c2"], info["short"], info["text_color"]
    shape, extra = info.get("shape","roundrect"), info.get("extra","")
    tl = len(short)
    if tl <= 1: fs, ty = 28, 36
    elif tl <= 2: fs, ty = 22, 35
    elif tl <= 3: fs, ty = 16, 35
    elif tl <= 4: fs, ty = 13, 34
    elif tl <= 5: fs, ty = 11, 34
    elif tl <= 6: fs, ty = 9.5, 34
    else: fs, ty = 7.5, 34
    if shape == "circle": bg = '<circle cx="32" cy="32" r="30" fill="url(#bg)"/>'
    elif shape == "shield": bg = '<path d="M4 14 C4 8,8 4,14 4 L50 4 C56 4,60 8,60 14 L60 40 C60 48,50 56,32 60 C14 56,4 48,4 40 Z" fill="url(#bg)"/>'
    else: bg = '<rect width="64" height="64" rx="15" fill="url(#bg)"/>'
    ov = ('<rect width="64" height="64" rx="15" fill="url(#sh)" opacity=".4"/>' if shape=="roundrect"
          else '<circle cx="32" cy="32" r="30" fill="url(#sh)" opacity=".4"/>' if shape=="circle" else '')
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="128" height="128">
<defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="{c1}"/>
<stop offset="100%" stop-color="{c2}"/></linearGradient>
<linearGradient id="sh" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="rgba(255,255,255,.12)"/>
<stop offset="50%" stop-color="rgba(255,255,255,0)"/><stop offset="100%" stop-color="rgba(0,0,0,.08)"/>
</linearGradient></defs>{bg}{ov}{extra}
<text x="32" y="{ty}" text-anchor="middle" dominant-baseline="central"
font-family="system-ui,sans-serif" font-size="{fs}" font-weight="800" fill="{tc}"
letter-spacing="{0.5 if tl<=4 else 0}">{short}</text></svg>'''
    data = svg.encode("utf-8")
    _SVG_CACHE[brand_name] = data
    return data

def safe_float(v, d=0.0):
    if v is None: return d
    v = str(v).strip()
    if not v: return d
    try: return float(v)
    except: return d

def haversine(lat1, lon1, lat2, lon2):
    R = 6371.0
    rlat1, rlat2 = math.radians(lat1), math.radians(lat2)
    dlat, dlon = math.radians(lat2-lat1), math.radians(lon2-lon1)
    a = math.sin(dlat/2)**2 + math.cos(rlat1)*math.cos(rlat2)*math.sin(dlon/2)**2
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1-a))

def dept_from_cp(cp):
    if not cp or len(cp)<2: return None
    p = cp[:2]
    if p=="20":
        try: return "2A" if int(cp)<20200 else "2B"
        except: return None
    if p=="97" and len(cp)>=3: return cp[:3]
    return p

def norm_fuel(n):
    if not n: return ""
    nl = n.strip().lower()
    for k in FUEL_MAP:
        if k in nl: return k
    return nl

def init_db():
    c = sqlite3.connect(DB)
    c.execute("""CREATE TABLE IF NOT EXISTS snapshots (
        date TEXT, dept TEXT, fuel TEXT, avg REAL, min REAL, max REAL, cnt INTEGER,
        PRIMARY KEY(date,dept,fuel))""")
    c.commit(); c.close()

def save_snap(ds):
    today = datetime.now().strftime("%Y-%m-%d")
    c = sqlite3.connect(DB)
    for dept, fuels in ds.items():
        for fuel, v in fuels.items():
            c.execute("INSERT OR REPLACE INTO snapshots VALUES(?,?,?,?,?,?,?)",
                      (today,dept,fuel,v["avg"],v["min"],v["max"],v["count"]))
    c.commit(); c.close()

def history(fuel, dept=None, days=90):
    since = (datetime.now()-timedelta(days=days)).strftime("%Y-%m-%d")
    c = sqlite3.connect(DB)
    if dept:
        rows = c.execute("SELECT date,avg,min,max FROM snapshots WHERE dept=? AND fuel=? AND date>=? ORDER BY date",(dept,fuel,since)).fetchall()
    else:
        rows = c.execute("SELECT date,ROUND(AVG(avg),3),ROUND(MIN(min),3),ROUND(MAX(max),3) FROM snapshots WHERE fuel=? AND date>=? GROUP BY date ORDER BY date",(fuel,since)).fetchall()
    c.close()
    return [{"date":r[0],"avg":r[1],"min":r[2],"max":r[3]} for r in rows]


class Store:
    def __init__(self):
        self.stations=[]; self.by_dept={}; self.national={}
        self.brands_stats={}; self.updated=None

    def _parse_xml(self, xml_bytes):
        root = ET.fromstring(xml_bytes); result = {}
        for pdv in root.iter("pdv"):
            sid = pdv.get("id","")
            lat = safe_float(pdv.get("latitude")); lon = safe_float(pdv.get("longitude"))
            if lat==0 and lon==0: continue
            if abs(lat)>900: lat/=100000
            if abs(lon)>900: lon/=100000
            cp = (pdv.get("cp") or "").strip()
            if not cp: continue
            pop = (pdv.get("pop") or "R").strip().upper()
            dept = dept_from_cp(cp)
            adr = (pdv.findtext("adresse") or "").strip()
            vil = (pdv.findtext("ville") or "").strip()
            svcs = []
            srv_el = pdv.find("services")
            if srv_el is not None: svcs = [x.text.strip() for x in srv_el.findall("service") if x.text]
            auto = (pdv.findtext("automate-24-24") or "").strip()
            bn = detect_brand(adr,vil,svcs,auto)
            bi = get_brand_info(bn)
            hw = pop=="A" or "autoroute" in adr.lower()
            prix = {}
            for px in pdv.findall("prix"):
                fuel = norm_fuel(px.get("nom",""))
                if not fuel: continue
                val = safe_float(px.get("valeur"))
                if val<=0: continue
                if val>100: val/=1000
                prix[fuel] = {"valeur":round(val,3),"maj":px.get("maj",""),"nom":FUEL_MAP.get(fuel,fuel)}
            if not prix: continue
            result[sid] = {"id":sid,"lat":lat,"lon":lon,"cp":cp,"dept":dept,"adresse":adr,
                "ville":vil,"brand":bn,"brand_color":bi["c1"],"brand_type":bi.get("type","independant"),
                "highway":hw,"services":svcs,"prix":prix}
        return result

    async def _fetch_feed(self, url):
        async with httpx.AsyncClient(timeout=120,follow_redirects=True,headers={"User-Agent":"CarburantsFR/7"}) as cl:
            r = await cl.get(url); r.raise_for_status()
        raw = r.content
        if raw[:2]==b"PK":
            with zipfile.ZipFile(io.BytesIO(raw)) as z: return z.read(z.namelist()[0])
        return raw

    async def fetch(self):
        log.info("Downloading fuel data...")
        merged = {}
        for url in FEEDS:
            try:
                xml = await self._fetch_feed(url); parsed = self._parse_xml(xml)
                log.info(f"  {url.split('/')[-1]}: {len(parsed)}")
                for sid,st in parsed.items():
                    if sid in merged:
                        for f,pd in st["prix"].items():
                            cur = merged[sid]["prix"].get(f)
                            if not cur or pd["maj"]>cur["maj"]: merged[sid]["prix"][f]=pd
                    else: merged[sid]=st
            except Exception as e: log.warning(f"  Feed fail: {e}")
        if not merged: log.error("No data!"); return
        stations = list(merged.values())
        dp = defaultdict(lambda:defaultdict(list)); bp = defaultdict(lambda:defaultdict(list))
        for s in stations:
            for fuel,pd in s["prix"].items():
                v=pd["valeur"]
                if s["dept"]: dp[s["dept"]][fuel].append(v)
                bp[s["brand"]][fuel].append(v)
        by_dept={}; all_p=defaultdict(list)
        for dept,fuels in dp.items():
            by_dept[dept]={}
            for fuel,prices in fuels.items():
                by_dept[dept][fuel]={"avg":round(sum(prices)/len(prices),3),"min":round(min(prices),3),"max":round(max(prices),3),"count":len(prices)}
                all_p[fuel].extend(prices)
        national={}
        for fuel,prices in all_p.items():
            national[fuel]={"avg":round(sum(prices)/len(prices),3),"min":round(min(prices),3),"max":round(max(prices),3),"count":len(prices)}
        brands_stats={}
        for brand,fuels in bp.items():
            bi=get_brand_info(brand); brands_stats[brand]={"color":bi["c1"],"type":bi.get("type","independant")}
            for fuel,prices in fuels.items():
                brands_stats[brand][fuel]={"avg":round(sum(prices)/len(prices),3),"min":round(min(prices),3),"max":round(max(prices),3),"count":len(prices)}
        self.stations=stations; self.by_dept=by_dept; self.national=national
        self.brands_stats=brands_stats; self.updated=datetime.now()
        save_snap(by_dept)
        for bn in bp: build_logo_svg(bn)
        log.info(f"OK {len(stations)} stations, {len(by_dept)} depts, {len(_SVG_CACHE)} logos")

store = Store()

async def _loop():
    while True:
        await asyncio.sleep(REFRESH)
        try: await store.fetch()
        except Exception as e: log.error(f"Refresh: {e}")

@asynccontextmanager
async def lifespan(_):
    init_db()
    for n in BRANDS_DB: build_logo_svg(n)
    try: await store.fetch()
    except Exception as e: log.error(f"Startup: {e}")
    t = asyncio.create_task(_loop()); yield; t.cancel()

app = FastAPI(title="Carburants France", lifespan=lifespan)
app.mount("/static", StaticFiles(directory="static"), name="static")

@app.get("/", response_class=HTMLResponse)
async def index():
    return Path("templates/index.html").read_text("utf-8")

@app.get("/api/logo/{brand_name:path}")
async def api_logo(brand_name: str):
    bn = urllib.parse.unquote(brand_name).strip()
    return Response(content=build_logo_svg(bn), media_type="image/svg+xml",
        headers={"Cache-Control":"public, max-age=604800","Content-Type":"image/svg+xml; charset=utf-8"})

@app.get("/api/status")
async def api_status():
    return {"ready":len(store.stations)>0,"stations":len(store.stations),"depts":len(store.by_dept),
            "fuels":list(store.national.keys()),"national":store.national,
            "updated":store.updated.isoformat() if store.updated else None}

@app.get("/api/departments")
async def api_depts(fuel:str="gazole"):
    r={d:f[fuel] for d,f in store.by_dept.items() if fuel in f}
    return {"fuel":fuel,"departments":r,"national":store.national.get(fuel,{}),
            "updated":store.updated.isoformat() if store.updated else None}

@app.get("/api/stations")
async def api_stations(fuel:str="gazole",dept:Optional[str]=None,search:Optional[str]=None,
    brand:Optional[str]=None,highway:Optional[bool]=None,sort:str="price_asc",
    limit:int=Query(30,ge=1,le=500),offset:int=Query(0,ge=0)):
    d=store.stations
    if dept: d=[s for s in d if s["dept"]==dept]
    if brand: d=[s for s in d if s["brand"]==brand]
    if highway is not None: d=[s for s in d if s["highway"]==highway]
    if search:
        q=search.lower()
        d=[s for s in d if q in s["ville"].lower() or q in s["adresse"].lower() or q in s["cp"] or q in s["brand"].lower()]
    d=[s for s in d if fuel in s["prix"]]
    d.sort(key=lambda s:s["prix"][fuel]["valeur"],reverse=sort=="price_desc")
    return {"total":len(d),"stations":d[offset:offset+limit]}

@app.get("/api/station/{sid}")
async def api_station(sid:str):
    for s in store.stations:
        if s["id"]==sid: return s
    raise HTTPException(404)

@app.get("/api/nearby")
async def api_nearby(lat:float,lon:float,fuel:str="gazole",
    radius:float=Query(25,ge=1,le=100),limit:int=Query(50,ge=1,le=200)):
    results=[]
    for s in store.stations:
        if fuel not in s["prix"]: continue
        d=haversine(lat,lon,s["lat"],s["lon"])
        if d<=radius:
            sc=dict(s); sc["distance_km"]=round(d,1); results.append(sc)
    results.sort(key=lambda x:x["distance_km"])
    return {"stations":results[:limit],"count":len(results),"center":{"lat":lat,"lon":lon},"radius":radius}

@app.get("/api/bounds")
async def api_bounds(fuel:str="gazole",n:float=0,s:float=0,e:float=0,w:float=0,
    limit:int=Query(200,ge=1,le=500)):
    """Stations within bounding box."""
    results=[]
    for st in store.stations:
        if fuel not in st["prix"]: continue
        if s<=st["lat"]<=n and w<=st["lon"]<=e:
            results.append(st)
    results.sort(key=lambda x:x["prix"][fuel]["valeur"])
    total=len(results)
    avg=round(sum(x["prix"][fuel]["valeur"] for x in results)/total,3) if total else 0
    mn=round(min(x["prix"][fuel]["valeur"] for x in results),3) if total else 0
    mx=round(max(x["prix"][fuel]["valeur"] for x in results),3) if total else 0
    return {"total":total,"avg":avg,"min":mn,"max":mx,"stations":results[:limit]}

@app.get("/api/heatmap")
async def api_heatmap(fuel: str = "gazole"):
    """Lat/lon/intensity for heatmap layer. Optimized sampling."""
    nat = store.national.get(fuel, {})
    avg = nat.get("avg", 1.8)
    mn = nat.get("min", avg - 0.15)
    mx = nat.get("max", avg + 0.15)
    spread = mx - mn if mx != mn else 0.3

    points = []
    for s in store.stations:
        if fuel not in s["prix"]:
            continue
        v = s["prix"][fuel]["valeur"]
        # Intensity: 0.1 (cheapest) to 1.0 (most expensive)
        intensity = max(0.1, min(1.0, (v - mn) / spread))
        points.append([round(s["lat"], 4), round(s["lon"], 4), round(intensity, 2)])

    return {"points": points, "count": len(points), "avg": avg, "min": mn, "max": mx}
@app.get("/api/geocode")
async def api_geocode(q: str = Query(..., min_length=2)):
    """Geocoding via Nominatim with robust error handling."""
    urls = [
        "https://nominatim.openstreetmap.org/search",
    ]
    for base_url in urls:
        try:
            async with httpx.AsyncClient(
                timeout=15,
                follow_redirects=True,
                verify=False,
                headers={
                    "User-Agent": "CarburantsFrance/7.0 (contact@example.com)",
                    "Accept-Language": "fr",
                    "Accept": "application/json",
                }
            ) as cl:
                r = await cl.get(base_url, params={
                    "q": q,
                    "format": "json",
                    "limit": "6",
                    "countrycodes": "fr",
                    "addressdetails": "1",
                })
                if r.status_code != 200:
                    log.warning(f"Geocode HTTP {r.status_code}")
                    continue
                data = r.json()
                results = []
                for d in data:
                    try:
                        results.append({
                            "name": d.get("display_name", ""),
                            "lat": float(d["lat"]),
                            "lon": float(d["lon"]),
                            "type": d.get("type", ""),
                        })
                    except (KeyError, ValueError):
                        continue
                if results:
                    return results
        except Exception as e:
            log.warning(f"Geocode error: {e}")
            continue
    return []

@app.get("/api/top")
async def api_top(fuel:str="gazole",kind:str="cheapest",limit:int=Query(10,ge=1,le=50)):
    d=[s for s in store.stations if fuel in s["prix"] and not s["highway"]]
    d.sort(key=lambda s:s["prix"][fuel]["valeur"],reverse=kind=="expensive")
    return {"fuel":fuel,"kind":kind,"stations":d[:limit]}

@app.get("/api/brands")
async def api_brands(fuel:str="gazole"):
    r={}
    for brand,data in store.brands_stats.items():
        if fuel in data:
            r[brand]={"avg":data[fuel]["avg"],"min":data[fuel]["min"],"max":data[fuel]["max"],
                "count":data[fuel]["count"],"color":data.get("color","#52525b"),"type":data.get("type","independant")}
    return {"fuel":fuel,"brands":r}

@app.get("/api/compare")
async def api_compare(ids:str=Query(...)):
    il=[x.strip() for x in ids.split(",") if x.strip()][:5]
    return {"stations":[s for s in store.stations if s["id"] in il]}

@app.get("/api/evolution")
async def api_evo(fuel:str="gazole",dept:Optional[str]=None,days:int=Query(90,ge=1,le=730)):
    return {"fuel":fuel,"dept":dept,"data":history(fuel,dept,days)}

@app.get("/api/dept-names")
async def api_dept_names():
    return DEPT_NAMES

@app.get("/api/export")
async def api_export(fuel:str="gazole",dept:Optional[str]=None):
    d=store.stations
    if dept: d=[s for s in d if s["dept"]==dept]
    d=[s for s in d if fuel in s["prix"]]
    buf=StringIO(); w=csv_mod.writer(buf)
    w.writerow(["ID","Ville","Adresse","CP","Dept","Marque","Autoroute","Lat","Lon","Carburant","Prix","MAJ"])
    for s in d:
        p=s["prix"][fuel]
        w.writerow([s["id"],s["ville"],s["adresse"],s["cp"],s["dept"],s["brand"],
            "Oui" if s["highway"] else "Non",s["lat"],s["lon"],FUEL_MAP.get(fuel,fuel),p["valeur"],p["maj"]])
    buf.seek(0)
    return StreamingResponse(iter([buf.getvalue()]),media_type="text/csv",
        headers={"Content-Disposition":f"attachment; filename=carburants_{fuel}_{datetime.now():%Y%m%d}.csv"})

if __name__=="__main__":
    import uvicorn
    uvicorn.run(app,host="0.0.0.0",port=8000)