# File-Integrity Verification System

A beginner-friendly cybersecurity project that detects modified, corrupted or missing files using SHA-256 and SHA-512 hashes. Runs offline on Windows 10/11 with Python and Flask only.

## Abstract
Files can change by accident (disk errors, bad downloads) or on purpose (malware, tampering). This project computes a cryptographic hash of a file, stores it as a trusted baseline, and later recomputes the hash to check whether the file is still identical. A web dashboard shows results, history and statistics.

## Problem statement
Users cannot tell by looking at a file whether a single byte has been altered. A simple, offline, reliable tool is needed to detect any change to a file's contents.

## Objectives
1. Generate SHA-256 and SHA-512 hashes of files accurately and safely (read-only, chunked).
2. Save baselines persistently in JSON.
3. Verify files against baselines and report verified, modified, missing or no baseline.
4. Keep verification history and dashboard statistics.
5. Demonstrate the avalanche effect with a safe modification demo.

## Introduction to file integrity
File integrity means a file's content is exactly what it should be. Integrity checking compares a file's present state with a known-good state.

## Cryptographic hashing
A hash function maps data of any size to a fixed-size fingerprint. Properties: deterministic, fast, one-way, collision-resistant, and the avalanche effect (a tiny change gives a completely different hash).

## SHA-256 and SHA-512
Both belong to the SHA-2 family. SHA-256 processes 512-bit blocks in 64 rounds and outputs 256 bits (64 hex characters). SHA-512 processes 1024-bit blocks in 80 rounds and outputs 512 bits (128 hex characters). MD5 and SHA-1 are deliberately not used because they are broken.

## System requirements
Windows 10/11 (also runs on Linux/macOS, except the Notepad button), Python 3.8+ with Tkinter (included in the standard Windows installer), any modern browser. No VM, Docker, cloud or internet needed after installation.

## Technologies used
HTML5, CSS3, JavaScript (frontend); Python 3 + Flask (backend); `hashlib`, `json`, `os` (standard library); JSON files for storage.

## Installation
1. Install Python from python.org (tick **Add Python to PATH**).
2. Open Command Prompt or PowerShell in the project folder.
3. Run: `pip install -r requirements.txt`

## Execution
Run `python app.py`, then open **http://127.0.0.1:5000** in your browser. Stop with Ctrl+C.

## Features
| Page | What it does |
|---|---|
| Dashboard | Totals, donut chart, recent activity; updates after every action |
| File Scanner | Select files (native dialog) or paste a path; shows name, type, size, date, location; generates SHA-256/512 hashes; copy button; save baseline |
| Baseline Manager | Search by name, filter by status, details, recalculate hash, update baseline (with confirmation), delete (with confirmation) |
| Verify Files | Verify all baselines or selected files; results: INTEGRITY VERIFIED, FILE MODIFIED, FILE MISSING, NO BASELINE FOUND |
| Verification History | Table of every check with search and status filter |
| Modification Demo | Guided 3-step demo using only `samples/demo_file.txt` |
| About Project | Theory and limitations |

Safety rules: original files are opened read-only; a baseline is never silently replaced; delete/update need confirmation (enforced by the API too); nothing is uploaded.

## Folder structure
```
File-Integrity-Verification/
  app.py              Flask backend and API
  requirements.txt
  README.md
  data/baselines.json, history.json
  templates/index.html
  static/css/style.css, static/js/script.js, static/images/
  samples/sample_file.txt   (demo_file.txt is created by the demo)
```

## API endpoints
`GET /` | `GET /api/dashboard` | `POST /api/hash` | `POST /api/baseline/create` | `GET /api/baselines` | `GET /api/baseline/<id>` | `GET /api/baseline/<id>/recalculate` | `POST /api/baseline/update/<id>` (needs `{"confirm":true}`) | `DELETE /api/baseline/<id>?confirm=true` | `POST /api/verify` | `GET /api/history` | `POST /api/pick-files`, `/api/fileinfo`, `/api/demo/*`

## How to use
1. **File Scanner** > Select files > Generate hashes > Save baseline.
2. Edit the file later (or let time pass).
3. **Verify Files** > Verify all baselines. Read the result.
4. Check **History** and **Dashboard**.

## Demonstration procedure (for presentation, about 5 minutes)
1. Open **About Project**: explain integrity, hashing, avalanche effect (1 min).
2. **File Scanner**: select `samples/sample_file.txt`, generate SHA-256, then SHA-512 (different lengths 64 vs 128). Save a SHA-256 baseline (1 min).
3. **Verify Files** > Verify all: shows INTEGRITY VERIFIED (green).
4. **Modification Demo**: Step 1 create file; Step 2 open in Notepad, change one digit, save; Step 3 verify: **FILE MODIFICATION DETECTED!** with two completely different hashes (2 min).
5. Rename or move a baselined file, verify again: FILE MISSING (orange).
6. Show **Dashboard** and **History**. Finish with the limitation below (1 min).

## Expected results
| Test | Expected |
|---|---|
| Unmodified file | INTEGRITY VERIFIED |
| Modified file | FILE MODIFIED |
| Missing file | FILE MISSING |
| File without baseline | NO BASELINE FOUND |
| SHA-256 vs SHA-512 | different hashes; 64 vs 128 hex characters |
| Large file (e.g. 1 GB) | hashed in 1 MB chunks; memory use stays small |

## Methodology
Read file in binary chunks > update hash object > hex digest > store `{id, path, size, algorithm, hash, time}` > on verify recompute and compare with `==` > log result > update statistics.

## Limitations
- Baselines live in a JSON file on the same computer. An attacker who can edit files can also edit `data/baselines.json`. This is a demonstration tool; real systems store baselines on read-only or remote systems, or sign them.
- Files are checked on demand, not in real time.
- A moved/renamed file is reported as missing (records are matched by path).
- Hashes show that a file changed, not what changed.
- The native file dialog needs Tkinter; otherwise paste the path.

## Future scope
Real-time folder monitoring, folder/recursive scanning, HMAC-signed baselines, email alerts, user login, export to PDF/CSV, a SHA-3/BLAKE2 option.

## Conclusion
The project shows that hashing gives a fast, reliable way to detect any change to a file. Even a one-character edit produces a completely different hash, which makes tampering visible.

## Viva questions and answers
1. **What is file integrity?** Assurance that a file has not been altered, accidentally or deliberately.
2. **What is a hash function?** A function that converts input of any size to a fixed-size digest.
3. **Why SHA-256 and not MD5?** MD5 (and SHA-1) have practical collision attacks; SHA-2 does not.
4. **Output sizes?** SHA-256: 256 bits (64 hex chars). SHA-512: 512 bits (128 hex chars).
5. **Can you recover a file from its hash?** No, hashing is one-way.
6. **What is the avalanche effect?** A tiny input change flips about half of the output bits.
7. **Why read in chunks?** To hash huge files without loading them into RAM.
8. **Is hashing the same as encryption?** No. Encryption is reversible with a key; hashing is not and has no key.
9. **What is a baseline?** The trusted hash recorded while the file was known to be good.
10. **Weakness of this project?** The baseline JSON can be edited by an attacker with local access; fix with signing or remote/read-only storage.
11. **What is a collision?** Two different inputs with the same hash; infeasible for SHA-2.
12. **Real-world uses?** Download verification, forensics, antivirus, Tripwire/AIDE, Git, blockchain.
13. **Why does the file show MISSING after a rename?** Records are matched by path.
14. **Is data sent to the internet?** No; Flask listens only on 127.0.0.1.
