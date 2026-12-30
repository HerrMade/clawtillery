# Windows Version and Lobby Update

[Deutsch](Versionen.md) · **English** · [Clawtillery](../README.en.md)

## Switching for the First Time

All players extract the complete Windows ZIP once. An older local `Clawtillery.json` belongs next to the new `ClawtilleryUE.exe`. The file contains your own teams, their appearance and your personal settings. When you update with `Tools/Update-Aktuell.ps1`, it is carried over automatically.

## Updating Outside a Match

**Without an account**, you can ask the host for the unmodified `Clawtillery-Win64.zip` file. Open **Clawtillery-Update.exe** from your current game folder and select the ZIP. This check does not need an internet connection. An old version without the separate program first gets the updater through a regular lobby update or the complete Windows ZIP.

**Through GitHub**, the updater looks for a newer test version in the public demarc7/clawtillery project when you ask it to. You need neither a GitHub account nor additional software. If the service is not accepting requests at the moment, you can open the [release page](https://github.com/demarc7/clawtillery/releases) in your browser and then select the Windows package locally.

A newer version is first prepared in a separate folder. Close all running games from this folder before installing. Only then confirm the switch. The previous version is kept next to the new one along with its profile. If an error occurs, read the message shown and keep the previous version.

## Game Night

The host starts the latest version and opens the room as usual. Only invited guests can download a newer version from the host while in the lobby. Both sides must already have the update feature. The guest selects **Download version**, waits for the check and confirms **Install and close**. Both actions work with the mouse and U. After the restart, the guest rejoins with the same invitation. The host stays in the room. If the versions are identical, the guest joins normally.

If the guest has a newer version than the host, the host must update first. Versions cannot be switched during an ongoing match. The guest does not take up a player slot during the update.

## Local Files

- The guest needs write access to the parent folder and space for another complete copy plus a 160 MiB reserve. Close other instances from this folder before installing.
- The old version and its profile remain next to the game folder as `Clawtillery-Vorher-…`. Your own additional files outside the central configuration file stay in the backup. The game never deletes them. Once the new version runs, you can remove the folder, which takes up almost 1 GB.
- The display counts the missing data before transfer compression. Unchanged blocks are copied locally. If the connection drops, the guest can start again through the invitation.
- The update does not transfer a personal profile. The lobby still sends the selected team data for the match. A canceled download does not change the current installation.
- The helper copies the local configuration only after the game has closed. If Windows blocks the folder switch, close other game instances and check the original path. If the PC is turned off exactly between the two renaming steps, the old game can still be started from the backup folder.

## Publishing

Write the GitHub release notes for each Windows release, including pre-releases, in German and English. Add the same version to the top of the [German changelog](../CHANGELOG.md) and [English changelog](../CHANGELOG.en.md). Point both README files to the new download. Under the release date, link the full tag to the GitHub release page and summarize the changes for players since the previous version. Merge the entry into the main branch together with `updates/windows.json`. Drafts and local changes are left out until they are published.

`Tools/Package-Windows.ps1 -StageOnly` creates a new version in the timestamped folder. The packaging run executes tests and then signs the inventory of the finished clean files with the local Windows key of the build account. Only then is the ZIP created and checked. Players do not need any signing software. A game host can pass on finished packages but cannot re-sign files that differ.

The private build key cannot be exported. Only the public verification key is stored in `runtime/Release.cjs`. If the key profile is lost, a new, manually distributed trusted base is required. A key change must not happen silently through the game host.

The signature protects the game inventory for the lobby update. It is not a Windows Authenticode signature of the EXE. When getting the game for the first time, use the ZIP from a trusted source. Do not pass on packages you have modified yourself as an official update.

### GitHub for Players Without an Account

In the game, use **F2 → Updates** or **F2 → U**. The window opens without a network request. The public list is only read when you click **Check for updates**. Close the game normally before installing. The check and the switch run through the components included locally.

To publish, upload the complete verified package as an asset with the exact name `Clawtillery-Win64.zip` under the tag `v<project-version>-<Build>`. An example of the format is `v0.1.0-20261227-091649`. Pre-releases count, while drafts are excluded. Only the two fixed addresses of the project are used for the list. If the API cannot be reached, `updates/windows.json` in the main branch serves as a fallback. The download always refers to the same repository and the verified tag.

After uploading, prepare the fallback by running `runtime\node\node.exe Tools\UpdateIndex.cjs Dist\<Build> sha256:<checksum>` in the project folder with the SHA-256 checksum reported by GitHub, then merge the generated `updates/windows.json` file into the main branch. The tool checks the local build ID and the ZIP hash. It does not upload any files itself. Before a public release, check the ZIP for user paths and personal files and build it from a neutrally named build folder.

## Maintenance

- `Tools/Release72.test.cjs` uses its own short-lived test keys to check the replacement, invalid signatures, cancellation, transfer errors, additional files and the rollback after a failed switch.
- `Clawtillery.Lobby.Update` checks the native dialog and the two separate consent steps.
- `Tools/Test-Grafik.ps1 -Spielordner 'D:\Spiele\Clawtillery'` measures three runs per map by default on the respective computer, with four teams on Low. The measurement data goes into its own local folder. No profiles are needed.
