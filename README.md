# WATCH-RA

**Wearable Assessment and Tracking for Clinical flare prediction at Home in Rheumatoid Arthritis.**

Phase 1 prototype, version 1.1.0. A study app that runs in Chrome on an Android phone.
It has no server part. Study data stay on the phone until the investigator downloads them.

Research prototype. It is not a medical device and gives no advice on treatment.
It has not yet been tested on patients.

## What it does

**Patient**

- A 20-second tap, drag and number-typing task, twice a day. The task is drawn in millimetres
  after a one-time screen calibration, so it has the same size on every phone.
- One daily question on the duration of morning stiffness.
- A weekly report: flare, five 0 to 10 ratings, 28-joint map, worst-pain day, medicines, and a photograph of each hand (one hand at a time, so no helper is needed).
- A methotrexate and folic acid log on the dose day.

**Investigator (behind a PIN)**

- Enrolment profile and screen calibration.
- Clinic visit: tender and swollen joint counts, CRP, patient global. DAS28-CRP and flare criteria are calculated.
- Band data from a Fitbit Inspire 3 through the Google Health API (read-only; location is not requested).
- Output: one Excel workbook of 7 sheets, a full backup, the hand photographs, and the Phase 1 correlations.

## Use

Open the app at its GitHub Pages address in Chrome on an Android phone:

    https://nishantraman04.github.io/WATCHRA_VER1/

Chrome menu, then "Add to Home screen". The app then opens like any other app, also without internet.

Set-up of the band link and the limits of this version are in `README.txt`.

## Files

| File | Purpose |
|---|---|
| `index.html` | The page and its styles |
| `core.js` | Calculations: DAS28-CRP, band read-outs, correlations, Excel writer |
| `app.js` | Patient screens |
| `inv.js` | Investigator screens |
| `sw.js`, `manifest.webmanifest`, icons | Offline use and installation |
| `tests/` | Automated checks |

## Tests

    node tests/core_test.js

runs 25 checks of the calculations. The reference values in `tests/ref.json` were produced by SciPy (`tests/ref.py`).

`tests/ui_test.js` runs the whole app in a phone-sized Chrome with Playwright: enrolment, task, weekly report,
clinic visit, band import and pull, and the workbook. Serve the repository folder on port 8765 first
(`python3 -m http.server 8765`).

The link to a real band has been tested against simulated data in Google's published format only.

## Authors

Maj Nishant Raman and Maj Kanav Sharma, Dept of Internal Medicine, Armed Forces Medical College, Pune.

Copyright (c) 2026. All rights reserved. See `LICENSE`.
