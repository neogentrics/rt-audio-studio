# Common questions

## Does anything leave my computer?
No. Recording, playing back, exporting and bringing audio in all happen on your computer. The network is used to find new versions of the app (and, when you open the Recon Towers apps panel, of the other apps), and, only if you choose *Get smart noise removal*, once to download that one small file. Nothing about you or your recordings is sent either time. New versions are kept on GitHub, and the noise remover on a download service called jsDelivr. Each sees your internet address, as any website you download from does.

## How do I get a new version?
It depends on how you got the app.

- **Installed on Windows with the Setup file, or the Linux AppImage:** it updates itself. It looks shortly after it starts and every six hours, and downloads a new version while you work. Then it offers **Restart to update**. If you quit instead, the new version is installed then. It won't restart while you're recording or a file is being written.
- **The Windows Portable file, the Linux `.deb` or `.rpm`, or a Mac:** choose **Help → Check for Updates…**. If there's a new version, download it and install it over this one.

Your projects and recordings stay as they are. Version 1.0.0 can't update itself, so coming from it you install the next version by hand once.

## What changed in an update?
The first time you start a new version, a window says what changed. Close it with `Esc`. To read it again, open **About** and choose **What's new in this version**. The notes are written in English.

## What happens if the app or computer stops while I'm recording?
Sound is written to disk as you speak. Open the project again and the unfinished take is repaired and listed as *recovered*. After a forced close you can lose up to the last second. A power cut also depends on your disk.

## Has recording been proved with real microphones?
Not yet. The automatic tests use a pretend microphone, and the long test on real equipment is still to be done. Check a short take before you rely on a long one.

## What are the little i buttons?
Each one explains the control beside it. Point at it or `Tab` to it. You can turn them off in Preferences or the View menu.

## Where are my recordings?
In your project's `takes` folder, as ordinary WAV files.
