"""File-Integrity Verification System - Flask backend (SHA-256 / SHA-512)."""
import hashlib, json, os, subprocess, sys, threading, uuid
from datetime import datetime
from flask import Flask, jsonify, render_template, request

BASE = os.path.dirname(os.path.abspath(__file__))
DATA, SAMPLES = os.path.join(BASE, "data"), os.path.join(BASE, "samples")
BASELINES, HISTORY = os.path.join(DATA, "baselines.json"), os.path.join(DATA, "history.json")
DEMO_FILE = os.path.join(SAMPLES, "demo_file.txt")
DEMO_TEXT = "Confidential report: balance = 1000\nApproved by: Admin\n"
ALGORITHMS = {"sha256": hashlib.sha256, "sha512": hashlib.sha512}
CHUNK = 1024 * 1024  # read 1 MB at a time so big files never fill memory
lock = threading.Lock()
app = Flask(__name__)

STATUS_TEXT = {"VERIFIED": "INTEGRITY VERIFIED", "MODIFIED": "FILE MODIFIED",
               "MISSING": "FILE MISSING", "NO_BASELINE": "NO BASELINE FOUND"}

# ---------- storage helpers ----------
def now(): return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def load(path):
    try:
        with open(path, "r", encoding="utf-8") as f: return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError): return []

def save(path, data):
    os.makedirs(DATA, exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f: json.dump(data, f, indent=2)
    os.replace(tmp, path)  # atomic write: no half-written JSON

# ---------- file helpers ----------
def clean_path(p): return os.path.abspath(str(p).strip().strip('"'))
def same(a, b): return os.path.normcase(a) == os.path.normcase(b)

def hash_file(path, algo):
    h = ALGORITHMS[algo]()
    with open(path, "rb") as f:  # read-only: original file is never changed
        for chunk in iter(lambda: f.read(CHUNK), b""): h.update(chunk)
    return h.hexdigest()

def file_info(path):
    st = os.stat(path)
    return {"path": path, "name": os.path.basename(path),
            "extension": os.path.splitext(path)[1].lower() or "(none)",
            "size": st.st_size, "location": os.path.dirname(path),
            "modified": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S")}

def err(msg, code=400): return jsonify({"error": msg}), code

def check_input(data):
    """Return (path, algo, error_response)."""
    path, algo = data.get("path"), str(data.get("algorithm", "sha256")).lower()
    if not path or not str(path).strip(): return None, None, err("Please provide a file path.")
    if algo not in ALGORITHMS: return None, None, err("Algorithm must be sha256 or sha512.")
    return clean_path(path), algo, None

def safe_hash(path, algo):
    """Return (hash, error_message, http_code)."""
    try: return hash_file(path, algo), None, 200
    except FileNotFoundError: return None, "File not found.", 404
    except IsADirectoryError: return None, "That path is a folder, not a file.", 400
    except PermissionError: return None, "Permission denied: the file cannot be read.", 403
    except OSError as e: return None, f"Could not read file: {e.strerror}", 500

def find_baseline(records, path, algo):
    return next((r for r in records if same(r["file_path"], path) and r["algorithm"] == algo), None)

def log_history(rec, algo, baseline_hash, current_hash, status, name, path):
    with lock:
        hist = load(HISTORY)
        hist.insert(0, {"id": uuid.uuid4().hex[:8], "file_name": name, "file_path": path,
                        "checked_at": now(), "algorithm": algo, "baseline_hash": baseline_hash,
                        "current_hash": current_hash, "status": status})
        save(HISTORY, hist[:2000])

def run_verify(path, algo):
    """Core verification logic. Returns (result dict, error response or None)."""
    name = os.path.basename(path)
    with lock: records = load(BASELINES)
    rec = find_baseline(records, path, algo)
    if rec is None:
        if not os.path.isfile(path): return None, err("File not found and no baseline exists for it.", 404)
        cur, e, code = safe_hash(path, algo)
        if e: return None, err(e, code)
        log_history(None, algo, None, cur, "NO_BASELINE", name, path)
        return {"status": "NO_BASELINE", "label": STATUS_TEXT["NO_BASELINE"], "file_name": name,
                "file_path": path, "algorithm": algo, "baseline_hash": None, "current_hash": cur}, None
    if not os.path.isfile(path): status, cur = "MISSING", None
    else:
        cur, e, code = safe_hash(path, algo)
        if e and code == 404: status, cur = "MISSING", None
        elif e: return None, err(e, code)
        else: status = "VERIFIED" if cur == rec["baseline_hash"] else "MODIFIED"
    with lock:
        records = load(BASELINES)
        for r in records:
            if r["id"] == rec["id"]: r["last_status"], r["last_checked"] = status, now()
        save(BASELINES, records)
    log_history(rec, algo, rec["baseline_hash"], cur, status, rec["file_name"], path)
    return {"status": status, "label": STATUS_TEXT[status], "file_name": rec["file_name"], "file_path": path,
            "algorithm": algo, "baseline_hash": rec["baseline_hash"], "current_hash": cur, "id": rec["id"]}, None

def new_record(path, algo, h):
    info = file_info(path)
    return {"id": uuid.uuid4().hex[:8], "file_name": info["name"], "file_path": path, "file_size": info["size"],
            "algorithm": algo, "baseline_hash": h, "created_at": now(), "updated_at": None,
            "last_status": "UNCHECKED", "last_checked": None}

def filter_list(items, q, status, key):
    q = (q or "").lower().strip()
    if q: items = [i for i in items if q in i["file_name"].lower()]
    if status and status != "ALL": items = [i for i in items if i.get(key) == status]
    return items

# ---------- routes ----------
@app.get("/")
def index(): return render_template("index.html")

@app.post("/api/pick-files")
def pick_files():
    """Opens the native Windows file dialog (tkinter, built into Python) and returns chosen files."""
    code = ("import tkinter as tk,json;from tkinter import filedialog as f;r=tk.Tk();r.withdraw();"
            "r.attributes('-topmost',True);p=f.askopenfilenames(title='Select files');r.destroy();print(json.dumps(list(p)))")
    try:
        out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, timeout=600).stdout.strip()
        paths = json.loads(out.splitlines()[-1]) if out else []
    except Exception:
        return err("File dialog is unavailable. Paste the file path into the box instead.", 500)
    return jsonify({"files": collect_info([clean_path(p) for p in paths])})

def collect_info(paths):
    res = []
    for p in paths:
        try: res.append(file_info(p))
        except OSError as e: res.append({"path": p, "name": os.path.basename(p), "error": e.strerror or "Cannot access file"})
    return res

@app.post("/api/fileinfo")
def fileinfo():
    paths = (request.get_json(silent=True) or {}).get("paths", [])
    if not isinstance(paths, list) or not paths: return err("Provide a list of paths.")
    return jsonify({"files": collect_info([clean_path(p) for p in paths if str(p).strip()])})

@app.post("/api/hash")
def api_hash():
    path, algo, e = check_input(request.get_json(silent=True) or {})
    if e: return e
    h, msg, code = safe_hash(path, algo)
    if msg: return err(msg, code)
    with lock: has = find_baseline(load(BASELINES), path, algo) is not None
    return jsonify({**file_info(path), "algorithm": algo, "hash": h, "has_baseline": has})

@app.post("/api/baseline/create")
def baseline_create():
    path, algo, e = check_input(request.get_json(silent=True) or {})
    if e: return e
    h, msg, code = safe_hash(path, algo)
    if msg: return err(msg, code)
    with lock:
        records = load(BASELINES)
        old = find_baseline(records, path, algo)
        if old:  # never silently replace
            return jsonify({"error": "A baseline already exists for this file and algorithm.",
                            "exists": True, "id": old["id"]}), 409
        rec = new_record(path, algo, h)
        records.append(rec); save(BASELINES, records)
    return jsonify({"message": "Baseline saved.", "record": rec}), 201

@app.get("/api/baselines")
def baselines():
    with lock: items = load(BASELINES)
    return jsonify(filter_list(items, request.args.get("q"), request.args.get("status"), "last_status"))

@app.get("/api/baseline/<rid>")
def baseline_detail(rid):
    with lock: rec = next((r for r in load(BASELINES) if r["id"] == rid), None)
    if not rec: return err("Record not found.", 404)
    exists = os.path.isfile(rec["file_path"])
    return jsonify({**rec, "file_exists": exists, "current_info": file_info(rec["file_path"]) if exists else None})

@app.get("/api/baseline/<rid>/recalculate")
def baseline_recalc(rid):
    """Recalculate the current hash only (no history entry, baseline untouched)."""
    with lock: rec = next((r for r in load(BASELINES) if r["id"] == rid), None)
    if not rec: return err("Record not found.", 404)
    h, msg, code = safe_hash(rec["file_path"], rec["algorithm"])
    if msg: return err(msg, code)
    return jsonify({"current_hash": h, "baseline_hash": rec["baseline_hash"], "matches": h == rec["baseline_hash"]})

@app.post("/api/baseline/update/<rid>")
def baseline_update(rid):
    if not (request.get_json(silent=True) or {}).get("confirm"):
        return err("Confirmation required to update a baseline.")
    with lock:
        records = load(BASELINES)
        rec = next((r for r in records if r["id"] == rid), None)
        if not rec: return err("Record not found.", 404)
        h, msg, code = safe_hash(rec["file_path"], rec["algorithm"])
        if msg: return err(msg, code)
        rec.update(baseline_hash=h, file_size=os.path.getsize(rec["file_path"]), updated_at=now(),
                   last_status="VERIFIED", last_checked=now())
        save(BASELINES, records)
    return jsonify({"message": "Baseline updated with the file's current hash.", "record": rec})

@app.delete("/api/baseline/<rid>")
def baseline_delete(rid):
    if request.args.get("confirm") != "true": return err("Confirmation required to delete a baseline.")
    with lock:
        records = load(BASELINES)
        left = [r for r in records if r["id"] != rid]
        if len(left) == len(records): return err("Record not found.", 404)
        save(BASELINES, left)
    return jsonify({"message": "Baseline deleted (the file itself was not touched)."})

@app.post("/api/verify")
def verify():
    data = request.get_json(silent=True) or {}
    if data.get("id"):  # verify a saved record by id
        with lock: rec = next((r for r in load(BASELINES) if r["id"] == data["id"]), None)
        if not rec: return err("Record not found.", 404)
        data = {"path": rec["file_path"], "algorithm": rec["algorithm"]}
    path, algo, e = check_input(data)
    if e: return e
    result, e = run_verify(path, algo)
    return e if e else jsonify(result)

@app.get("/api/history")
def history():
    with lock: items = load(HISTORY)
    return jsonify(filter_list(items, request.args.get("q"), request.args.get("status"), "status"))

@app.get("/api/dashboard")
def dashboard():
    with lock: recs, hist = load(BASELINES), load(HISTORY)
    count = lambda s: sum(1 for r in recs if r.get("last_status") == s)
    return jsonify({"total": len(recs), "verified": count("VERIFIED"), "modified": count("MODIFIED"),
                    "missing": count("MISSING"), "unchecked": count("UNCHECKED"),
                    "checks": len(hist), "recent": hist[:8]})

# ---------- demonstration (only ever touches samples/demo_file.txt) ----------
@app.get("/api/demo")
def demo_info(): return jsonify({"path": DEMO_FILE, "exists": os.path.isfile(DEMO_FILE)})

@app.post("/api/demo/reset")
def demo_reset():
    os.makedirs(SAMPLES, exist_ok=True)
    with open(DEMO_FILE, "w", encoding="utf-8", newline="") as f: f.write(DEMO_TEXT)
    h = hash_file(DEMO_FILE, "sha256")
    with lock:
        records = [r for r in load(BASELINES) if not (same(r["file_path"], DEMO_FILE) and r["algorithm"] == "sha256")]
        records.append(new_record(DEMO_FILE, "sha256", h)); save(BASELINES, records)
    return jsonify({"path": DEMO_FILE, "hash": h, "content": DEMO_TEXT})

@app.post("/api/demo/open")
def demo_open():
    if os.name != "nt": return err("Open the file manually in any text editor: " + DEMO_FILE)
    subprocess.Popen(["notepad.exe", DEMO_FILE]); return jsonify({"message": "Opened in Notepad. Edit, save, then verify."})

@app.post("/api/demo/modify")
def demo_modify():
    if not os.path.isfile(DEMO_FILE): return err("Create the demo file first (Step 1).", 404)
    with open(DEMO_FILE, "a", encoding="utf-8", newline="") as f: f.write("Edited: balance = 9999\n")
    return jsonify({"message": "One line was added to the demo file."})

if __name__ == "__main__":
    for p in (BASELINES, HISTORY):
        if not os.path.exists(p): save(p, [])
    print("Open http://127.0.0.1:5000 in your browser")
    app.run(host="127.0.0.1", port=5000, debug=False)
