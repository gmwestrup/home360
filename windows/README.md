# Windows x64

Extract the ZIP. Open `Home360-Windows-x64.exe` in this folder and create your household. The app runs in its own window and listens on a random loopback port. The packaged app includes its runtime and uses SQLite. The executable is unsigned. To verify the download, compare `Get-FileHash .\Home360-Windows-x64.exe` in PowerShell against the supplied SHA-256 checksum.

## Windows backups

Close Home360. In File Explorer, enter `%APPDATA%\Home360` in the address bar and copy the entire `household` folder to protected storage. Keep the whole folder together because SQLite may have journal files. To restore, close Home360, move aside the current folder and copy your backed-up `household` folder into its place.

Use **Settings → Import Home360 v1** for a v1 Flask database. This imports data into your selected property.

## Build from source

Install Node.js 24 or newer on Windows x64, open a terminal at the project root, and run `npm ci` and `npm run package:windows`. The executable is written to `release/Home360-Windows-x64.exe`. Both editions build from the same `src/` and `server/` directories.

