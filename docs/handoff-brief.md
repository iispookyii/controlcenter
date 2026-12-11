# Handoff Brief — ACTI Control Center Blogger Automation

Para itong i-paste sa susunod na AI session / reviewer bilang simula. Self-contained: kasama na ang estado, ang nangyari, at ang mga hard rules.

**Branch:** `arena/440821e7-controlcenter` · base `06de494962871d242fa25e15924ca828475063da` (= `origin/main`) · HEAD `1533b99` (local commit, **hindi pa naka-push, hindi pa naka-deploy**) · petsa: 2026-12-11.

---

## KASALUKUYANG STATUS

**Nasa base commit na (committed, "operational code" pero hindi napatunayan sa production ng session na ito):**
- Buong Blogger Automation module, 11 tabs: New Batch (list → titles/QR/posters → results/e-mails → Blogger pages), Email Templates, Update Details, Passwords, Update Dates, Pictures, Pages, Activity, Drafts, Setup.
- QR (`batch_generate`, replace rules), workbook sync (read/write ang ACTI BLOGGER WORKBOOK bilang management@actinst.com), dates scheduler (Update Dates), result e-mails kasama ang member password (`EMAIL_APPEND_PASSWORD`, Del123 rule).
- Access: `requireAdmin` lang (session cookie, admin role) — **walang student enrollment/login kahit saan**, hindi ito dapat gawing requirement. Ang connected Google account ay management@actinst.com lamang; ang blog ay ang existing `acti-passers.com` — **huwag gumawa ng bagong blog**.

**Naidagdag ng session na ito (commit `1533b99`, syntax/load/render-smoke checked LANG):**
1. **Delivery log + reconciliation** para sa result e-mails: bagong tab `EMAIL LOG` sa workbook; lease `blogger_result_emails` (isang send run sabay-sabay); claim `SENDING` → send → close `SENT`/`ERROR` sa tatlong writes kada run; binabasa ng preview ang log kaya ang na-claro/na-clear na status ay "already sent (delivery log)" pa rin at **hindi na ulit mapapadala kundi tahasang "send again"** — iyon ang duplicate-email protection.
2. **Page backup/restore**: auto-copy bago ang bawat update/delete sa `blogger_run`; actions `page_backup` / `page_restore` / `GET ?view=backups`; storage sa `cc_records` (`blogger_page_backup` + `blogger_page_backup_body`) — **walang migration**; una ay kinokopya ang live page bago i-restore (kaya reversible), readback check ang sagot; UI sa Pages tab (Back up kada row, Kept copies + Restore na may confirm).
3. **Docs**: `README.md` updated; ginawang muli (wala sa repo noon) ang `docs/blogger-priority-workboard.md`, `docs/production-change-manifest.md` (eksaktong change + recovery plan), `docs/production-cutover-checklist.md` (approval gates), at ang `docs/handoff-brief.md` na ito.

**Hindi ginawa / honest labels:**
- **Hindi na-run ang anumang test** (utos noon: walang bagong test project, huwag magpatakbo ng tests). Syntax check + module load + vm render smoke ng 11 tabs lang. **Huwag i-claim na tested o production-ready.**
- **Walang** production deployment, migration, permission change, page write, e-mail, o kahit anong Google/GSM API call na ginawa. Walang env variable na idinagdag o binago.
- **Lost:** ang uncommitted staged diffs ng naunang session (`arena/c4999e60-controlcenter`) — hindi ito nasa checkout na ito at walang ganyang branch sa remote. Kung may mahahanap mang "staged" doon dati, wala na 'yon; ang base commit ang buong source of truth.
- **Unverified pa rin:** unang totoong restore sa live blog (code + readback lang ang meron), unang production e-mail send, unang production `blogger_run`.

---

## KAILANGAN NG APPROVAL BAGO ANUMANG PRODUCTION DEPLOYMENT, MIGRATION, PERMISSION CHANGE, PAGE WRITE O EMAIL

1. Basahin at aprubahan ang `docs/production-change-manifest.md` — A1 (delivery log), A2 (page copies), B1 (deploy), B2 (unang email send), B3 (unang `blogger_run`), B4 (unang restore), B5 (mga Google write na ginagawa na ng staff), B6 (optional Blogger cron — **payo: huwag muna**). Bawat item ay may eksaktong change at recovery plan doon.
2. Payagan ang **isang** pagpapatakbo ng existing tests (`node --test tests/*.test.js`) bago ang deploy.
3. Aprubahan ang deployment (B1) at bawat unang Google-touching run (B4 → B2 → B3, o kung ano ang unahin) — nakaayos sa `docs/production-cutover-checklist.md`.

## MGA HINDI GAWIN (mula sa may-ari ng project)

- Huwag gumawa ng bagong blog; gamitin ang existing ACTI Student Portal / `acti-passers.com`.
- Panatilihin ang existing management/staff access; huwag gawing requirement ang student enrollment o student login sa Control Center.
- Huwag mag-request ng staff passwords o author invitations.
- Walang bagong test project at huwag magpatakbo ng tests nang walang approval.
- Huwag mag-publish, mag-email, mag-deploy, o magsulat ng page nang hindi muna naa-approve ang eksaktong change + recovery plan.
- Huwag ulit-uliting hingan ang may-ari ng "next" — gawin muna ang lahat ng feasible, pagsamahin ang kailangan niyang gawin sa huli.

## MGA FILE SA BRANCH NA ITO

`api/blogger.js` (delivery log, lease, claim/close, backup/restore, auto-copy) · `js/blogger.js` (Pages tab copies UI, delivery-log hints) · `js/apiClient.js` (`bloggerBackups()`) · `README.md` · `docs/blogger-priority-workboard.md` · `docs/production-change-manifest.md` · `docs/production-cutover-checklist.md` · `docs/handoff-brief.md` (ito).
