# Contributing

In GitHub Desktop, branch from main, edit the files, review your diff, commit and **Publish branch**. Use **Create Pull Request** to open the review on GitHub. Include the behavior you changed and verification results.

## Project invariants

- Both editions use the same server and UI source. Keep their data validation and account rules consistent.
- Require a session for household data, attachments, exports and OCR. Keep uploads private. Preserve property boundaries for links between records.
- Complete and reschedule maintenance in one write. A later entry for older service must preserve the most recent completion date. Requests retried with the same completion identifier must have the same result.
- Import v1 backups without modifying their source. Reject tables outside the supported format and retain service continuity and ownership links.
- Maintain compatibility with existing data or provide a migration. Keep generated databases, exports, credentials, application logs and release files outside Git.

Run `npm run build` and `npm test` after changes. Use synthetic examples and scrub report screenshots of addresses, serial numbers, VINs, paths and household names.

