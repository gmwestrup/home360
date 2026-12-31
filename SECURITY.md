# Security

Report a vulnerability privately using **Security → Report a vulnerability** on GitHub when that option is available. Otherwise contact the repository owner privately. Include the version, edition, sanitized steps to reproduce, and expected and actual behavior. Keep household records, session cookies and credentials out of reports.

The app writes records, credentials, sessions and attachments to its SQLite or PostgreSQL database. An import adds records in one transaction and cannot rewrite the selected SQLite backup. Insurance exports are separate files created by your browser or Windows app. Owner and member accounts share access to the household. An owner can add and remove members. Removing a member revokes their sessions.

- Keep the Docker web port on loopback or a trusted private network. Use an HTTPS reverse proxy and set `HOME360_SECURE_COOKIE=true` when serving over HTTPS. Keep PostgreSQL private.
- Give each member a separate password and choose a long, unique password. Windows listens on loopback. Docker requires a first-run code in addition to creating the owner password.
- Back up before upgrades and imports. Store backups, downloaded receipts and reports in a protected location. Database and attachment contents are readable to an administrator with access to the host or database volume.
- Review extracted OCR values and verify claimed purchase and replacement values before sharing a report.
- The portable Windows executable is unsigned. Compare its SHA-256 with the checksum in the download or with the release checksum.

The retained Flask version uses different access controls. Run the new release through the documented Node, Docker or Windows entry points.

