# WATCH-RA

**Wearable Assessment and Tracking for Clinical flare prediction at Home in Rheumatoid Arthritis.**

Phase 1 prototype, version 2.0.4. A study app that runs in Chrome on an Android phone.
Participants and the study team sign in with an email ID. Entries are saved on the phone first and
copied to the study database (Google Firebase) when there is internet. A demonstration version
works on one phone alone and sends nothing.

Research prototype. It is not a medical device and gives no advice on treatment.
It has not yet been tested on patients.

## Three ways in

| Who | How | What they get |
|---|---|---|
| **Participant** | Registers with an email ID (Google sign-in, or email ID and password) after agreeing to storage of data. | Nothing until the study team enrols the account. Then the daily task, the stiffness question and the weekly report. |
| **Study team (admin)** | Registers with an email ID. The account works only after the study owner approves it. | List of accounts, enrolment, each participant's record, clinic visits, band data, workbooks. |
| **Demonstration** | No account. A PIN set on the phone. | Version 1 of the app on one phone. Nothing goes to the server. |

- Only one account, the study owner, approves or rejects admins. This is enforced by the database rules, not by the app.
- Enrolment of patients is locked by a switch that only the owner can change. It stays locked until the
  Institutional Ethics Committee has cleared the study. Volunteers can be enrolled while it is locked.
- The email ID is stored only in the account record. The study record carries the study ID alone.
- Clinic visits and band data are written by the study team and are not shown to the participant.
- Hand photographs are copied to the server with the other entries, one document for each photograph. The study team
  downloads them for one participant or for all. A photograph above the size of one document (1 MiB) is reduced for the server copy.
- Storage: the free Firebase plan holds 1 GiB. A hand photograph takes about 0.3 to 0.7 MB, so the photographs decide how long the free plan lasts.

## Where the data are

Sign in under *Study team* (on a phone or, more convenient for analysis, in Chrome on a computer at the same address).
The study team screen has two tabs, the same for every approved member of the team:

- **Accounts**: approval of admins (owner only), the patient-enrolment switch (owner only), and enrolment of registered accounts.
- **Patient data**: the Excel workbook of all participants, the hand photographs of all participants, and for each
  participant an *Excel* button (that participant's workbook) and an *Open* button (the record on screen).

## What it does

**Patient**

- A 20-second tap, drag and number-typing task, twice a day. The task is drawn in millimetres
  after a one-time screen calibration, so it has the same size on every phone.
- One daily question on the duration of morning stiffness.
- A weekly report: flare, five 0 to 10 ratings, 28-joint map, worst-pain day, medicines, and a photograph of each hand (one hand at a time, so no helper is needed).
- A methotrexate and folic acid log on the dose day.

**Study team (signed in; behind a PIN in the demonstration version)**

- Enrolment profile. The screen calibration is done once on the participant's phone.
- Clinic visit: tender and swollen joint counts, CRP, patient global. DAS28-CRP and flare criteria are calculated.
- Band data from a Fitbit Inspire 3 through the Google Health API (read-only; location is not requested).
- Output: one Excel workbook of 7 sheets, a full backup, the hand photographs, and the Phase 1 correlations.

## Use

Open the app at its GitHub Pages address in Chrome on an Android phone:

    https://nishantraman04.github.io/WATCHRA_VER1/

Chrome menu, then "Add to Home screen". The app then opens like any other app, also without internet.

New releases arrive by themselves: with internet the app takes its files fresh from the site at every opening,
and without internet it opens from the copy stored on the phone. Nothing has to be cleared or installed again.
A phone that still holds version 1 shows the new version at the second opening after the release.

Set-up of the band link and the limits of this version are in `README.txt`.

## Server set-up (once)

The app uses the Firebase project named in `cloud.js`. In the Firebase console:

1. **Authentication, Sign-in method**: switch on *Google* and *Email/Password*.
2. **Authentication, Settings, Authorised domains**: add `nishantraman04.github.io`.
3. **Firestore Database, Rules**: paste the text of `firestore.rules`, put the owner's email ID in place of
   `OWNER_EMAIL`, and publish. The owner's email ID is kept in the rules on the server and not in this repository.
4. Open the app, choose *Study team*, and sign in with the owner's account. The owner screen appears.

Until step 3 is done the database refuses everything, or, in test mode, allows everything. Do not enrol anyone before it.

## Files

| File | Purpose |
|---|---|
| `index.html` | The page and its styles |
| `core.js` | Calculations: DAS28-CRP, band read-outs, correlations, Excel writer |
| `app.js` | Patient screens |
| `inv.js` | Study team screens for one participant |
| `sync.js` | The three ways in, sign-in, approval, enrolment, copy to and from the server |
| `cloud.js` | Link to Firebase sign-in and database |
| `firestore.rules` | Access rules of the database |
| `sw.js`, `manifest.webmanifest`, icons | Offline use, installation, and automatic update to a new release |
| `tests/` | Automated checks |

## Tests

    node tests/core_test.js

runs 28 checks of the calculations. The reference values in `tests/ref.json` were produced by SciPy (`tests/ref.py`).

`tests/ui_test.js` runs the whole app in a phone-sized Chrome with Playwright: enrolment, task, weekly report,
clinic visit, band import and pull, and the workbook. Serve the repository folder on port 8765 first
(`python3 -m http.server 8765`).

`tests/cloud_test.js` runs the accounts and the server copy in several phone-sized Chrome windows: owner,
second admin, participant, a new phone, and the demonstration version. Firebase is replaced by stand-ins
(`tests/fake_firebase`, `tests/fake_server.js`) that apply a JavaScript copy of the rules.

`tests/update_test.js` checks that a phone holding version 1.0.0 moves to the current version without clearing anything,
that a later release shows at the next opening, and that the app opens without internet.

Not yet tested:

- Sign-in and the database rules on the real Firebase project. The stand-ins check the app's own logic only.
- The link to a real band. It has been tested against simulated data in Google's published format only.

## Authors

Maj Nishant Raman and Maj Kanav Sharma, Dept of Internal Medicine, Armed Forces Medical College, Pune.

Copyright (c) 2026. All rights reserved. See `LICENSE`.
