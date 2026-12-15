# Failed-student QR cleanup — separate from page deletion

QR files are never automatically removed when a failed student's Blogger page is deleted. The branch implements a separate, individually confirmed Drive trash workflow for a Phase 1 roster row. No live trash, reset, deletion or Blogger change has been authorized or verified in this branch.

## Review (read-only)

`failed_qr_review` requires a unique roster student, a saved FAILED result and a matching unique result/grade from the saved source link, one exact QR file reference, matching saved page target and Drive description, and a readable non-trashed file. The API checks Drive folder ownership and scans PNG QR contents when possible. The result can be `candidate_only`, not approval; it never changes a file. Missing or ambiguous evidence is held. The UI is under Phase 3.5 → Failed students’ pages → Check pages → Review QR.

## Separate per-file trash (only after explicit authorization)

The UI requires an individual confirmation naming the file and a separate acknowledgement that already printed QR codes may stop working and Drive trash can later become irreversible. The API rechecks the exact row, file, target and fingerprint under the shared lock; it records a durable REVIEW marker and intent, moves only that file to Drive trash, and verifies the result. A failed or uncertain operation leaves REVIEW and history; it must be inspected and explicitly reconciled, not blindly retried. The workflow does not delete the Blogger page, another student's QR or the roster.

The current implementation is covered by mocked tests only. Live cleanup still requires separate user authorization and an isolated verification. Do not treat a preview, saved target or Drive metadata alone as proof that a printed code is safe to remove.
