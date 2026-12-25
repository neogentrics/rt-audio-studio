# Recording

1. Choose your **Microphone**, and Mono or Stereo. With an audio interface, **Input** says which of its inputs a mono take is recorded from: **Automatic** uses the one your voice is coming in on. If a microphone is silent or very quiet here but fine elsewhere, press **Test this microphone** and talk for half a minute: it tries the microphone several ways and shows what each one heard, with a button to copy the results. **Help → Copy input details** copies what the app sees of the microphone right now. A new project records in stereo unless you choose mono, here or in **Preferences → General**; a project with recordings goes on in what they are.
2. Say a few words as you'll read them, and watch the level: **Quiet**, **Normal** or **Loud**. **Show figures** adds the decibels.
   **Cancel steady room noise on the meter** keeps the meter at rest until you speak. It changes the meter only; the recording is as the microphone heard it.
3. Press `R`, or choose **I’m ready to record**. The microphone is off until you do. The app listens to your quiet room for 5 seconds, then starts the take; stay quiet until it says it's recording. Untick **Listen to the room first** to skip that. Press `R` again to stop. **Turn the microphone off** stops it listening between takes.

The app asks the microphone for sound with echo cancellation, noise suppression and automatic gain turned off.

## The check before a take
- **Too quiet:** nothing in the last 10 seconds came through clearly (no peak reached −42 dB).
- **Clipping:** the sound hit full scale.

You can still choose **Record anyway**. A clipped peak is marked with a shape and words as well as a colour.

## If something goes wrong
If the disk fills or the microphone is unplugged, the take stops, and what reached the disk is kept. The app shows how much room is left, and asks the computer not to sleep during a take.

In Mono, a two-input interface may be mixed down from both inputs. If your take is much quieter than expected, try Stereo.

## Teleprompter
Choose **Teleprompter** under Record, or in the **View** menu, for your words in large type in a window of their own. With a second screen it opens there. **Open words…** reads a text, Markdown or Word file; a copy of the words is kept in the project, and the file is only read. With RT Markdown Reader installed, **Open in RT Markdown Reader** shows the same text or Markdown file there, to present as slides.

With App Link on, a linked app such as RT Story Tracker can also send a chapter here. The teleprompter opens with it and says who sent it. It isn’t saved in the project; **Put away** shows the project’s own words again.

While you record, the page moves as you speak and waits when you stop. Choosing a chapter brings its heading up, when the words have one with the chapter's name. Mistakes marked with `M` show as a line beside the paragraph until you tick them. Record a part again, or listen back from somewhere, and the page goes back with you. A recording made without the teleprompter, or brought in from elsewhere, is placed by estimate, which you can correct (see **Bringing audio in**). **Slower** and **Faster** match it to your reading, **A−** and **A+** change the size, **Mirror** (`M`) is for a mirror in front of a camera, and **Scroll** (`Space`) moves the page without recording.

**A book from RT Story Tracker.** **Open words…** also opens a book file (`story/book.rtbook`), or the book folder's `recon-book.json`. It asks for the book's password, and you choose how long it stays unlocked. The password is never saved, and the book's words aren't copied into the project: after closing it, you enter the password again. **Add its chapters** puts the book's chapters in the project, so choosing one brings up its words. The book file is only read.

**A book folder.** If your book has a folder shared with the other Recon Towers apps (it has a file called `recon-book.json` at the top), choose **Open project** and pick that folder. This app keeps its project in the folder's `audio` folder, and finished files in `audio/export`; it asks before saving one anywhere else. While you record, the sound is written to this computer first and moved into the book folder when you stop, so a syncing drive can't get in the way. Open a book on one computer at a time.
