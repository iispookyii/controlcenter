# Exam and Membership Application dashboards

These are separate, permissioned Control Center menus: **Exam Application** and **Membership Application**. They currently show an honest Coming soon state, not live records, counts or a connected form. Opening either page makes no external request and changes no data.

## Workflow boundaries

- **Exam Application** belongs before exam results: applications, program/batch and exam date, eligibility/payment review, duplicate applicants and missing information. It should not replace the Phase 2 result link or infer an exam result from an application.
- **Membership Application** belongs after a passed exam result: application, approval/payment, membership number, and ID preparation/dispatch status. It is not the same as Phase 2.5 membership-link email; that email is deferred and shown only as Coming soon.
- **Blogger Automation** remains responsible for result saving, existing page verification and individual page updates. No dashboard should create a Blogger page, QR or email implicitly.

## Sources and next integration step

Read-only Drive/Sheets discovery found an `EXAM APPLICATION FILES` folder, a `MEMBERSHIP APPLICATION FILES` folder, a Google Form titled `APPLICATION TO TAKE CERTIFICATION EXAMINATIONS`, and a spreadsheet named `ACTI Exam Application` whose `Sheet1` had no values in the checked range. The `ACTI_Membership_Sheet_Template` is explicitly a template and contains sample data; it is not a verified live integration. A renewal response sheet was also found but is not confirmed to be the requested Membership dashboard. None is configured as an authoritative live dashboard source.

Before connecting either dashboard, confirm the live response sheet and tab, workflow owner, status vocabulary and access roles. Prefer a read-only preview first; do not migrate sample/template rows or invent counts. Staff access remains opt-in through Admins & Permissions; super admins retain full access.
