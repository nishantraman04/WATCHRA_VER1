WATCH-RA app, version 2.0.4 (Phase 1 prototype)
================================================

What this folder is
-------------------
An app that runs in Chrome on an Android phone. Participants and the study team sign in with an
email ID; entries are saved on the phone first and copied to the study database (Google Firebase).
The demonstration version (first screen, third choice) works on one phone alone, behind a PIN, and
sends nothing: sections below that speak of "the investigator" and the PIN describe that version.
Accounts, approval of admins, enrolment and the server set-up are described in README.md.

Files
  index.html              the page
  core.js                 calculations (DAS28-CRP, band read-outs, correlations, Excel writer)
  app.js                  patient screens (timed task, weekly report, medicine log)
  inv.js                  investigator screens (enrolment, visit, band data, output)
  sw.js                   lets the app open without internet
  manifest.webmanifest    lets Chrome install it on the home screen
  icon.svg, icon-192.png, icon-512.png

A. Put it on a phone (10 minutes, once)
---------------------------------------
1. Upload this folder to any web host that gives an https address.
   Netlify Drop, GitHub Pages and Firebase Hosting are free and need no server set-up.
2. Open the address in Chrome on the Android phone.
3. Chrome menu > Add to Home screen. The app now opens like any other app, also offline.
4. Tap "Enrol a patient". Set the investigator PIN, fill the profile, set the screen size with a bank card.

B. Band data (once, by the investigator)
----------------------------------------
Fitbit data can now be read only through the Google Health API. The old Fitbit Web API was switched off on 2 Nov 2026.
1. Google Cloud console: create a project. Enable "Google Health API".
2. Google Auth Platform: user type External. Add each study Google account under Test users.
3. Data access: add the three read-only Google Health scopes
     .../auth/googlehealth.activity_and_fitness.readonly
     .../auth/googlehealth.health_metrics_and_measurements.readonly
     .../auth/googlehealth.sleep.readonly
4. Credentials: create an OAuth client ID, type Web application.
   Authorised JavaScript origins: the https address of the app (step A1).
5. In the app: Investigator > Settings > paste the client ID. Then Band data > Sign in > Pull.
If sign-in fails: use Google's OAuth 2.0 Playground with the same scopes, copy the access token,
and paste it on the Band data screen. Google's own walk-through:
https://developers.google.com/health/codelabs/make-your-first-api-call-using-oauth2-playground

NOT YET TESTED AGAINST A REAL BAND. The request and field names follow Google's published
reference, and the app was tested against a stand-in that returns data in that format.
Wear the Inspire 3 for 3 nights, then pull. If any line of the log says "refused",
copy the log (button under it) and send it for correction.

C. Output
---------
Investigator > Output > Download the Excel workbook. Sheets:
  Read_me        data dictionary
  Profile        one row per patient
  Daily          one row per patient-day: band read-outs, task read-outs, stiffness report
  Weekly         weekly report
  Visits         DAS28-CRP, flare flags, 7-day means of the digital measures before the visit
  Task_sessions  one row per task session
  Correlations   Phase 1 correlations
The backup (.json) holds everything, photos included. Backups of several patients can be pooled
on one phone or computer: Output > Pooled analysis.

Changes in version 2.0.4
------------------------
- The study team screen has a "Patient data" tab, open to every approved member of the team: the Excel workbook of
  all participants, the hand photographs, and for each participant an Excel button and the record on screen.

Changes in version 2.0.3
------------------------
- The demonstration with made-up data has a button on its home screen to go back to the first screen.
  A real record entered behind the PIN is still removed only from Settings, behind the PIN.

Changes in version 2.0.2
------------------------
- Sign-in with Google failed on a phone with "Database is closing/hidden". The cause was a fault in release 12.17 of the
  Firebase library; the app now loads release 12.19.0.
- The study owner lands on the owner screen whichever card is used to sign in.

Changes in version 2.0.1
------------------------
- New releases arrive by themselves. With internet the app takes its files fresh from the site at every opening;
  without internet it opens from the copy on the phone. Nothing has to be cleared.

Changes in version 2.0.0
------------------------
- Three ways in: participant (email ID), study team (email ID, approved by the study owner), demonstration (PIN, this phone only).
- Entries of a participant are copied to the study database. The study team opens a participant from any phone or computer.
- Enrolment of patients is locked until the study owner opens it after IEC clearance. Volunteers can be enrolled before that.
- Hand photographs are copied to the server as well. The study team downloads them from the study team screen.

Changes in version 1.1.0
------------------------
- Hand photographs are taken one hand at a time, so the patient needs no helper.
  The right hand is photographed with the phone in the left hand, and the left hand with the phone in the right.

D. Limits of this version
-------------------------
- Android and Chrome only.
- Reminders go through the phone calendar (Settings > Download the calendar file). The app does not send its own alerts.
- No weather or air-quality data. Day of week and national holidays are added automatically.
- The weekly ratings are in the investigators' own wording. They are not the licensed RA Flare Questionnaire text.
- HAQ-DI, RAID, NASA-TLX and the Kuppuswamy scale are not in the app. Use paper forms.
- Research prototype. Not a medical device. It gives no advice on treatment.

Testing
-------
tests/core_test.js   28 checks of the calculations (Spearman and t-distribution against SciPy, DAS28-CRP, band read-outs)
tests/ui_test.js     full run in a phone-sized Chrome: enrolment, task, weekly report, visit, band import and pull, workbook
tests/cloud_test.js  accounts, approval, enrolment and the server copy, against a stand-in for Firebase (not the real project)
tests/update_test.js automatic update from version 1.0.0, a later release, and opening without internet
