# Local storage

Open **Settings → Data storage** to see the active folder. Click the path to open the folder on the computer running Newstrack. **Model management** contains the LLM and JEV connections.

## What is stored

The local library includes projects, scheduled tasks, news, originals, images, candidate evidence, briefings and chat conversations, including unsent chat drafts. The server writes chats to private JSON files in `chats/`. Model connection files live alongside the library and may contain keys. Use a private folder. The files are not encrypted by Newstrack.

When upgrading, open Newstrack at the original address in each browser profile that holds chats. The app copies conversations and drafts from that browser's IndexedDB into the library, leaving the old copies intact. Existing IDs are skipped. If an import fails, use the retry control in Chat. The browser retains its import receipt, language preference and last reading position. Clearing only the receipt while retaining the original database can reimport older chats.

## Change folder

1. Wait for active work to finish. Select **Change folder** and choose a parent directory on the server computer. The native chooser needs a desktop session. It uses the system picker on macOS or Windows and Zenity on Linux.
2. Review the proposed `Newstrack` subfolder. Choose a different parent if that folder already exists. Newstrack never merges libraries.
3. Select **Copy and switch**. This copies the library, backup history and model connection files, including keys. Make sure the destination has enough free space.
4. After the copy succeeds and the new library opens, Newstrack switches to it and reloads the page. Other open tabs must reload. The original data stays in place. Future changes and scheduled jobs use the new folder only.

The startup directory defaults to `data/` next to `server.mjs`. You can set `NEWS_DESK_DATA` before the first launch to choose a different startup directory. Keep this directory and its `.newstrack-location.json` pointer after changing folders. The new folder's `.newstrack-id` identifies the library. If the selected folder disappears, scheduled jobs pause. Return it to the same path and choose **Reconnect**.

## Backup history

Expand **Backup history** to see the latest backups first. The folder icon opens the backup location. Dates for legacy JSON backups use their file modification times. These older backups contain only the information saved at the time.

Select **Back up now** to create a snapshot under `backups/` in the active folder. It includes the database, archived stories, images, candidate evidence, chats and drafts. It excludes model connection files, previous backups, logs and temporary files. History lists completed snapshots only. A snapshot may take as much space as the active data. Copy important backups to a separate disk to protect against drive failure.

The history view does not overwrite or restore live data. Keep a separate, secure copy of your model connection settings if needed.
