# Changelog

All notable changes to RT Audio Studio are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- The third-party notices list the small speech model as well as the base one (#87).

## [1.11.6] - 2026-12-26

### In short

- **Choose the speech model:** the standard one, or a larger one that makes somewhat fewer mistakes.
- **You see the cost first:** size, speed and memory are shown before anything is downloaded.

### Added

- A choice of speech model for transcripts: the standard one (Whisper base, the default) or a larger one (Whisper small, about 250 MB, Apache-2.0). Each shows its size, licence and rough speed before anything is downloaded, and is downloaded and removed on its own. The larger one takes about two and a half times as long and needs about 4 GB of free memory.

## [1.11.5] - 2026-12-26

### In short

- **A chapters file with every episode,** in the form podcast apps read.
- **It goes beside the episode,** ready to upload to your podcast host.

### Added

- Exporting an episode writes a JSON chapters file (Podcast Namespace, version 1.2.0) beside it: each chapter’s name and start time in the finished file.

## [1.11.4] - 2026-12-26

### In short

- **Who said what:** with a guest’s own file on a recording, each line of the transcript starts with a name.
- **The app’s guess can be put right:** press the line and pick who said it.

### Added

- Names from separate tracks: a guest goes by their track’s name, and you by the name you type. A line splits where the speaker changes, saved files carry the names, and you can change who said a line.

## [1.11.3] - 2026-12-26

### In short

- **Correct a transcript:** press a word, type what was really said, press Enter.
- **Your corrections are in the files you save,** and the word times stay.

### Added

- Press a word to hear it and correct it, or a line’s time to correct the whole line. Words you leave keep their times, and saved files have your corrections. Writing it out again asks twice before replacing them.

## [1.11.2] - 2026-12-26

### In short

- **Press a word in a transcript** to hear the recording from that word.
- **Cut words leave their lines,** so the text stays with what is left of the sound.

### Added

- A time for every word in a transcript. Press a word to hear from it. Transcripts written before this have times for their lines only: choose **Write it out again**.

### Changed

- Cutting part of a line now takes the cut words out of its text, and out of the files you save.
- A line’s time begins with its first word and ends with its last, which makes subtitles fit the speech more closely.
- Empty boxes show their hint in the theme’s colour (shared theme 0.14.1).

## [1.11.1] - 2026-12-26

### In short

- **Fixed: a transcript could lose words** near the end of a part of the recording.
- **One colour on each theme’s bars,** and the dark Storm theme is a plain grey.

### Fixed

- The speech model sometimes stopped writing before the sound did, and those words were lost. What it leaves is now heard again. Write a transcript out again to get them.
- The help page about transcripts was missing from 1.11.0.

### Changed

- The bars and side panel of the colour themes use one colour each. The dark Storm theme is a plain storm grey.

## [1.11.0] - 2026-12-26

### In short

- **Transcripts:** what is said in a recording, written out on your own computer.
- **Press a line to hear it,** or save it all as text or subtitles.

### Added

- **A Transcript tab.** It writes out the open recording as it now stands, a line at a time with its time. Stop it and carry on later. The lines follow your cuts.
- **Save as** plain text, SRT or WebVTT.
- **The speech model, Whisper (base), is an optional download** of about 78 MB. The app says what it is and asks first, and nothing of yours is sent anywhere.

### Changed

- Uninstalling on Windows also removes what the app downloaded for itself (the speech model and smart noise removal). Projects, recordings and settings stay.

## [1.10.3] - 2026-12-25

### In short

- **A cast list for full-cast books:** each part and who reads it.
- **Name a guest's track from it** instead of typing it again.

### Added

- **Cast**, under the book's details: parts and readers, up to 40. It's added to the words shown for the opening and closing credits.
- **Part**, on a guest's track, names the track from the cast list.

## [1.10.2] - 2026-12-25

### In short

- **Each guest's own clean-up:** noise, hum and evening out, without touching your voice.
- **Match my level:** one press makes a quiet guest as loud as you.

### Added

- **Noise reduction, hum removal and evening out for one guest at a time.** Noise is learned from a quiet moment of their own file. Their file isn't changed.
- **Match my level** sets a guest's level by how loud each of you is while talking.
- **A guest's name can be changed**, to the person or the part they read.

## [1.10.1] - 2026-12-25

### In short

- **Guests line up by themselves** when the app can tell where they belong.
- **Never a wild guess:** when it can’t tell, it says so and leaves them where they are.

### Added

- **Lining a guest up**, when their file is added and from **Line up**. Where either microphone heard the other person, the files are matched sample for sample, and a recorder that ran slightly fast or slow is allowed for. With headphones on both sides, the start is where the two talk over each other least, which is close rather than exact and needs a few minutes of conversation. It uses no AI and doesn’t listen for words.

## [1.10.0] - 2026-12-25

### In short

- **Guests:** add the file a guest recorded on their side, and it plays and exports with your recording.
- **Theirs, apart from yours:** set where it starts and how loud it is, or mute it. Neither file is changed.

### Added

- **A guest's file on your recording** (Edit, under Guests). It is turned into your recording's sample rate and channels, and heard wherever your recording is: playing, editing, chapters, episodes, exports and checks. A cut takes the same moment out of both.
- **Where each guest starts, their level and mute**, up to eight guests on a recording. **Take off** puts their file with your deleted recordings, from where it can be put back.
- **A short guide to send your guest**, in the help under Guests.

Lining the files up by itself isn't in this version: you set where each starts. Several microphones at once isn't either.

## [1.9.0] - 2026-12-25

### In short

- **Recordings you already have:** bring one in, and the teleprompter follows it on the page, by estimate.
- **Put it right:** click a paragraph as it begins, and the rest is placed around your corrections.

### Added

- **A narration made elsewhere follows on the page.** For a take with no record of where its reading was, the paragraphs of its chapter are shared over the sound by their length, and their starts are chosen among the pauses. It doesn't listen for words and uses no AI, so it is an estimate and says so.
- **Corrections.** Click the paragraph you hear beginning, or press **Next paragraph now** (N). Corrections are kept with the project and stay with their words when the take is cut. **Estimate again** forgets them.

### Fixed

- Playing back a recording after the teleprompter had been closed and opened again left the page where it was. It now follows where the reading was.

## [1.8.7] - 2026-12-25

### In short

- **A bigger Theme window:** it is the size of Preferences, and has a close button.
- **A surer update check:** it still answers when GitHub is too busy to be asked the usual way.

### Changed

- The **Theme** window is the same size as Preferences, About and Help, and has a close button.
- **What’s new** takes on the look you chose, as the other windows do.
- In the Metallic look, buttons on light colours have a darker edge, so they stand out from the bar.

### Fixed

- **Check for Updates** could say it couldn’t check when GitHub had been asked too often from your internet address. It now asks GitHub’s release page as well.

## [1.8.6] - 2026-12-24

### In short

- **Two versions of an episode:** your music, and copyright-free music, for places that might claim yours.
- **A copyright-free pick** can go in each music spot, and one press of **Export** can make both files.

### Added

- A **copyright-free pick** for the intro, the outro, the break sounds and the music behind the talking, in a show and in each episode. A new episode starts with the show's picks.
- **Music**, beside the episode's export: your music, the copyright-free picks, or both, as two files. A spot with no pick has no music in that version, and the app says which.

## [1.8.5] - 2026-12-24

### In short

- **Preferences, Help and About are one size**, taken from the app's window, the same in every Recon Towers app.
- **Your colours** shows the colour in use in each box, not a fixed blue.

### Changed

- Preferences, the Help Center and About open at one size that grows with the app's window (recon-theme v0.13.0).

### Fixed

- In **Preferences, Your colours**, a colour box you have not set shows the colour the theme is using, not a fixed blue.

## [1.8.4] - 2026-12-24

### In short

- **New colours and looks**, the same in every Recon Towers app. 14 colour families, each with a light and a dark version.
- **Light, Dark or Auto** is its own choice now.
- **The looks are drawn again**, so that each one looks like what it is called.
- **Support us on Patreon**: a button in About.

### Added

- A **Support us on Patreon** button in About. It opens the page in your web browser; nothing in the app depends on it.

### Changed

- The shared theme is now recon-theme v0.12.0. Bars, panels, pop-ups and buttons have round corners (Crystal's are cut), and
  Metallic, Neon Glow, Retro CRT, Holographic and Carbon look quite different.
- The **Theme** button and its pop-up are the suite's shared ones.
- **View → Theme** and the command palette list Light, Dark and Auto, then the colours.
- Nine colours that were hard to tell from another are gone. If yours was one, the app switches to the closest one and says
  so once.
- Buttons that could not be read in some colours and looks are fixed.

## [1.8.3] - 2026-12-24

### In short

- **Music behind the talking.** It stays low while you speak, comes up in your pauses and can fill the breaks between segments.
- **Sounds.** A few the app makes itself, plus your own, kept to use in any episode.

### Added

- **Music behind the talking** on the Edit tab of a podcast: how far under your voice it sits, and whether it comes up between segments.
- **Sounds**: chords, two quiet backgrounds, chimes and a bell made by the app. Listen, use one as an intro, outro, break or
  background, and keep your own there too.

## [1.8.2] - 2026-12-24

### In short

- **Record a part again.** Choose a chapter or segment, record it again and press **I’m finished**: the new one takes its place.
- **Takes.** Record a few, listen, and keep the one you want, or export them all.

### Added

- **Takes for this chapter** (or segment) on the Record tab: record it again, record another take, **Keep this one**, and export all of its takes as WAV files.
- The Export tab says when an episode has changed since you last exported it.

### Fixed

- Just after you stopped, **Record** looked ready but ignored a press while the take was still being saved. It is now dimmed
  until it works.

## [1.8.1] - 2026-12-24

### In short

- **Tabs that look like tabs.** The steps of the work (Record, Edit, Export and the rest) are now clearly tabs on the panel below.
- **Intro, outro and breaks.** A podcast's **Edit** tab now has them all, with a break sound you can put between segments.
- **Lengths.** Play 10 to 30 seconds of your intro and outro music, faded out where it's cut.
- **Old entries can go.** A recent project whose folder is gone now has **Remove from list** beside it.

### Added

- **Intro, outro and breaks** on the Edit tab of every show and episode, not only in a show's details.
- A length for the intro and outro (10 to 30 seconds) and for break sounds (2 to 30), or all of it.
- Break sounds between segments, fading in and out, with a choice at each place two segments meet.

### Changed

- **Music under speech** moved to the same place on the Edit tab.
- Music in another sample rate, or stereo against mono, is now brought to match your voice instead of stopping the export.

### Fixed

- The parts-of-the-work tabs looked like another row of buttons.
- Recent projects kept listing folders that no longer exist, with no way to remove them. Only the list changes: nothing on
  your computer is deleted.

## [1.8.0] - 2026-12-24

### In short

- **A teleprompter** on a second screen, with your words moving as you speak.
- **Your book, straight in.** Open a book folder or RT Story Tracker’s book file, or have a linked app send a chapter.
- **The Recon Towers apps panel** shows what is installed, linked and out of date.
- **Themes across apps.** Save your own theme once, and let linked apps change look together.

### Added

- Save your colours and font as a theme every Recon Towers app can offer, or load a theme file. With App Link on, theme, look and colour-safe can change together across linked apps that support it.
- A linked app, such as RT Story Tracker, can send a chapter straight to the teleprompter. It is shown, not saved, and **Put away** brings the project’s own words back.
- **Teleprompter.** Your words from a text, Markdown or Word file, large, in a window of their own or on a second screen. The page moves as you speak, waits when you stop, and goes back when you record a part again. With RT Markdown Reader installed, the same text file opens there.
- **Marks on the page.** Mistakes marked while recording show beside the paragraph you were reading, and choosing a chapter brings up its heading.
- **Read from your book file.** Open RT Story Tracker's encrypted book with its password, and add its chapters to the project. The password and the words are never written to disk by this app.
- **The book folder.** Open a book's shared folder with **Open project**: this app works in its `audio` folder, records on your computer first, and asks before saving a finished file outside the folder.
- **The first start.** A new copy asks once whether you’ve used the other apps, and opens your book folder if you have one.
- **The Recon Towers apps panel.** A button at the end of the toolbar shows which of the other apps are linked, open or installed, with one button for each: Open, Link or Get it. It also says when one of them has a newer version.

## [1.7.0] - 2026-12-23

### In short

- **Tabs.** A project opens as Record, Recordings, Edit, Compare, Clean up and Export, laid out for a book or a podcast.
- **A calmer start.** The microphone waits until you say you’re ready, then listens to the quiet room first.
- **Keep, record again, delete and compare.** A second reading never replaces the first.
- **Presets** for clean-up and finished files, with levels and units in plain words.
- **Noise cancelling you can see** on the meter, stereo by default, and one switch for every tip.

### Added

- **Tabs once a project is open:** Record, the recordings, Edit, Compare, Clean up, the book’s or episode’s details, and Export.
- **Switch what a project is.** A recording, an audiobook or a podcast, changed inside the project. Each has a layout of its own, and nothing is removed.
- **One switch for every tip.** Turning the i buttons off also turns off the names shown on hovering.
- **Levels in words.** The meter says Quiet, Normal or Loud, and **Show figures** adds the decibels.
- **Plain words beside units** in the finished-file choices, and no decibels in the too-quiet advice.
- **Noise cancelling you can see.** With it on, the meter rests until someone speaks and asks when it can’t tell. The recording is untouched.
- **See where a take will go.** Under Record, the chapter or segment the next take goes into.
- **A quiet microphone until you’re ready.** It listens only after **I’m ready to record**, or while it’s being tested.
- **The room first.** Before a take, the app listens to the quiet room for 5 seconds and keeps it for noise clean-up.
- **Keep, record again, delete.** Each take has the three. A second reading never replaces the first, and a deleted take can be put back.
- **Compare.** Two recordings side by side, or one as it is now against how it was recorded.
- **Stereo by default.** New projects record in stereo, and Preferences keeps the choice and the microphone.
- **Copy input details** is under Help.
- **Presets.** Clean-up presets for the kind of project and the microphone, one suggested from the microphone’s name. Export presets for books, podcasts and archives, and your own.

### Changed

- `semver` 7.8.6 and `minimatch` 11.0.10 everywhere, for two advisories.

## [1.6.4] - 2026-12-23

### In short

- **Shutting down Windows.** With something unsaved, Windows now waits while the app saves and closes.
- **Older Windows is told plainly.** The installer and the portable file name what is needed and stop before writing anything.
- **What is supported.** 64-bit Windows 10 version 22H2 or later. A copy already installed keeps working.
- **A wider Theme picker.** Colours, looks and typefaces are cards in a grid, with less scrolling.
- **Looks you can see.** Textures now show on light and near-black themes, and High Contrast outlines its buttons.

### Changed

- Signing out of or shutting down Windows with words not yet saved, or a take being recorded, holds the sign-out until the app has saved and closed.
- The installer, and the portable file, turn away Windows older than 10 version 22H2, 32-bit Windows and server editions.
- The shared theme at v0.7.2: the picker's cards, stronger textures, button outlines in High Contrast.

## [1.6.3] - 2026-12-23

### In short

- **A podcast looks like a podcast.** It shows segments, intro and outro, and none of the audiobook’s sections.
- **Close project.** File → Close project takes you back to the start screen.
- **Explanations are i buttons.** Their boxes close when you move away or click elsewhere.
- **A bigger Help Center.** It grows with the window, and the Theme button now says Theme.
- **Signing out of Linux.** What you were typing is back when you next open the app.
- **Fedora.** There is an .rpm, and the AppImage no longer needs libfuse2.

### Changed

- A podcast project says segments where a book says chapters, shows no audiobook sections or menu items, and keeps its cover and details in the show or episode panel. An audiobook has no podcast menu; a plain recording has neither. (#47)
- The small eye beside each control is now a letter i. (#43)
- The box it opens closes as soon as the pointer and keyboard have left it, or on a click anywhere else, instead of about eight seconds later. (#44)
- The Theme button has the icon the other Recon Towers apps use, with the word Theme. (#45)
- The Help Center takes the room the window has, and its list of topics scrolls on its own. (#46)

### Added

- File → Close project.
- An .rpm for Fedora beside the .deb and the AppImage. The AppImage starts on a system without libfuse2.
- A copy of what you type is kept at every key, for signing out of Linux, which closes the app without letting it save. It is put back at the next start, or beside the project if the project changed since.

## [1.6.2] - 2026-12-23

Nothing typed is lost, and a change made to your project outside the app isn't written over. Tested on Linux by the automated tests; **not tried on a Mac or on Windows by hand**.

### In short
- **What you type is kept.** Book details, chapter names and show notes save as you type, and when you close the app.
- **Changes made outside are kept.** If another program changes a project file, its version is saved beside yours, and you're told.

### Fixed
- **Typed book details were lost on closing**, on opening another project, and on restarting to update, unless Enter or *Save* had been pressed; recording a take could put the old words back over them. They're now saved a second after you stop typing, on leaving the box, and before any of those. The same goes for a chapter's name and an episode's show notes.
- **The window doesn't close over typing it can't save** (a full or read-only disk, or a drive that's gone). It stays open and says why.
- **A project file changed outside the app** (a sync service, another computer, an editor) was silently written over by the app's next save. Now the changed version is first copied beside it, as `name (changed outside date time).json`, and a message says so. The app does not merge the two.

## [1.6.1] - 2026-12-22

Four things found on the first real use of 1.6.0, on a Mac. Tested on Windows, Mac and Linux by the automated tests; **the tooltip fix is my reading of the cause and has not been tried on a Mac**.

### In short
- **The eye icons sit where they should.** Beside the start buttons they were stretched and the icon was off to a corner.
- **Tooltips no longer open by themselves.** Coming back to the window opened the box of the eye last used, and it stayed.
- **The list of chapters and takes fits its card.** Its choice of file names and *Bring in audio* ran out of it and were cut off.
- **The text grows with the window**, from the size it was on a small window up to a third larger on a big one.

### Fixed
- **The list of chapters and takes** (the card on the left of an open project) is as wide as its column and no wider: *Recording files* and *Bring in audio* ran out of it in a wide typeface and were cut off by the panel beside it, eyes and all. Its choices stack above their boxes. A test measures that nothing in it passes its edge.
- **The text grows with a bigger window.** It stays at its old size on a small window and rises smoothly to about a third larger on a big one, and the headings follow it. The layout of the panels does not change here: that is the tabbed workspace in 1.7.
- **The eyes beside Open project, New project and Import audio** were drawn as ovals with the icon in a corner, because the padding meant for the big buttons was also given to them. They are round, 24 pixels, with the icon in the middle, like every other eye. A test now measures every eye on the start screen, in the question of what a project is for, and in an open project.
- **A help box that opened with nobody near it and never closed.** After the window went to the background and came back (another app, a switch of windows), the eye that had held the keyboard got its focus back, which opened its box with the keyboard counted as "on" it, so it stayed. Now an eye lets go of the keyboard when the window goes to the background, and its box closes. Tested by making the window lose focus; **the cause is my reading of what the Mac showed and has not been tried on a Mac**.

## [1.6.0] - 2026-12-22

A calmer interface: a start screen, a project that says what it is for, one toolbar, the shared theme at v0.7.0, and a What's new window that is easy to read. Tested on Windows, Mac and Linux by the automated tests; **not tried on real gear, with a real screen reader or on a real touch screen**.

### In short
- **A start screen.** Open, new or import, with your last projects below.
- **A project says what it is for.** A recording, an audiobook or a podcast.
- **One toolbar.** It shows only what the moment needs, and the project name is in the middle.
- **Every look, everywhere.** 26 colours, nine looks and six typefaces, plus your own font.
- **What's new is easy to read.** A few plain points first, and all the notes one click away.

### Added
- **A start screen.** With no project open there is a centred card with *Open project*, *New project* and *Import audio*, and
  below them the projects you opened or started last (up to eight, newest first; a folder that has since gone is said to be
  gone). *Import audio* starts a new recording project and then asks for the file.
- **A new project asks what it is for** before it asks where to keep it: *Just a recording*, *An audiobook* or *A podcast*.
  A recording has record, edit and export, with no chapters or book tools and files named by date and time. An audiobook has
  chapters and the book's details, cover and files at once, and records chapter by chapter. A podcast is a show, with its
  intro, outro, recipe and episodes. The answer is kept in the project (`purpose` in project.json).
- Projects made before this have no purpose and keep everything they had.
- **The shared theme, recon-theme v0.7.0.** One picker (the theme button and Preferences) with colours, look and typeface chosen
  on their own: all 26 colours in their groups, all nine looks (the pop-up showed four before), and the typefaces. Six
  typefaces come with the app, under the SIL Open Font License: Atkinson Hyperlegible Next, Lexend and OpenDyslexic (made to be
  easier to read), Inter, Literata and JetBrains Mono. **Add a font…** takes a woff2, woff, ttf or otf file (5 MB, 40 fonts at most);
  it is kept in the app's own data folder, checked again there, and never uploaded. The three typefaces you had (Sans serif, Serif,
  Monospace) are still the first choices, and what you saved is kept.
- **Every look now reaches the window behind everything**, the start screen and Preferences as well as the bars and panels, in
  every colour (Glass keeps its desk). Reading text over it is measured on every colour and look.
- Crystal's blue version is a choice beside Crystal in the picker.

### Changed
- **The project screen hangs together.** The list of chapters and takes is a card like the panels beside it (in some themes it
  was dark next to pale panels). Buttons in the body are one kind, and **Record is the main one**: first in its panel, larger,
  and the only one in the theme's main colour. On a wide window the panels sit side by side, with the recording, the take and
  its edits keeping the full width. The eye icons are drawn with a ring and a heavier line so they can be seen against any
  colour.
- **The toolbar shows only what the moment needs.** With no project open it has New project, Open project and Help; with one
  open it has Import, Record, Play, Export and Help. Nothing is drawn twice: the two large New project and Open project buttons
  under the toolbar are gone once a project is open. New and Open are still in the File menu, the command palette and on
  Ctrl+N and Ctrl+O. What you chose to show in *Preferences* still decides which of these appear.
- **The project's name is in the middle of the window**, as the page heading, with no second copy of the app's name (the
  window's title bar already has it). With no project open it says "No project open". On a narrow window the name moves to a
  row of its own.
- **The What's new window is easy to read and stands out.** It keeps the theme, with a coloured heading band, larger text, short
  lines and room between them. It leads with a few plain points for each version (a short headline and one sentence each, from
  a new `### In short` list in the changelog), and *Show every change* shows all the notes, version by version, with *Show the
  short list* to go back. It grows and shrinks with the window. A version with no plain points shows its notes as they are.
  The window is now one self-contained part (`src/renderer/parts/whats-new/`) that takes its words and buttons from the page,
  so the other apps can carry it. Tested in the app from the keyboard, in four languages and in light and dark themes, and
  at two window sizes; **not tried with a real screen reader or on a real touch screen**.

### Fixed
- **The help boxes from the eye icons go away.** After pressing an eye with the mouse, its box stayed on screen however far the
  mouse went, because the press left the keyboard's focus on the eye and a focused eye was counted as still being looked at. Now
  the box goes about eight seconds after the pointer has left, and `Esc` closes it at once. A box opened and left by the
  keyboard behaves as before: it stays while the keyboard is on its eye. Tested with a real pointer in the app (moved onto
  an eye, pressed, then moved away; failed before the change); **not tried on a real touch screen or with a real screen reader**.

## [1.5.2] - 2026-12-20

External microphones and audio interfaces, and the first things for 1.6: a What's new window, recording chapter by chapter,
and the Check for ACX. Tested on Windows, Mac and Linux by the automated tests, with made-up recordings, a pretend microphone
and an installer built on the test computer; **none of it has been tried on real gear** (a real audio interface or microphone,
a real screen reader, the Windows installer over an app that is open on someone's computer) **or in a real ACX submission**.
The one real-release check is in CI: the last release's Setup is installed and this version's installed over it.

### In short
- **Better with microphones and audio interfaces.** A microphone on one input of an interface is no longer recorded too quietly.
- **Test this microphone.** A button that tries the microphone and tells you what it heard.
- **What's new.** This window, shown once after each update.
- **Record chapter by chapter.** Each recording is saved under the chapter's name.
- **Check for ACX.** Checks finished files against ACX's audio rules before you submit.

### Added
- **Input**: Automatic, Input 1, Input 2 or Both mixed, for a mono take from a device with more than one input.
- **Test this microphone**: tries the chosen microphone seven ways and shows what each way heard on each input, with a button
  to copy the results.
- **Copy input details**, and the sample rate and number of inputs under the meter.
- A message when a microphone refuses the settings asked for, or opens and then sends no sound.
- **What's new**, a window shown once after each update, with the release notes of every version since the one you last saw
  (the newest four at most). The notes are the ones the app already carries and are written in English; the window itself is
  in all four languages. It can be read, scrolled and closed from the keyboard, and *What's new in this version* in *About*
  opens it again at any time, with a button for the full list online. A first install shows nothing. Tested on the app run
  from its source; not tried with a real screen reader.
- **Record chapter by chapter, or podcast style.** A new *Recording files* choice above the chapter list, kept with each
  project. **Chapter by chapter**, how a book starts out: what you record into a chapter is saved in a file named for it, such
  as `The River_Take-3`. **Podcast style**, how a show or an episode starts out: files are named by date and time, as before.
  Files are still never written over or renamed, so renaming a chapter leaves its earlier files as they were named. File names
  use plain letters: accents are dropped, and a chapter named in another alphabet gets `Chapter` and its number. A retake is
  named for its take's chapter. With no chapter chosen, the app says so and uses the date and time. Tested on the app run from
  its source with a pretend microphone.
- **Check for ACX**, the first of the store checks. In a book's panel, choose a folder of finished files and each one is
  read against ACX's audio rules: volume, peaks, noise floor, room tone at each end, silences, length, MP3 bit rate and
  sample rate, mono or stereo across the files, and the file name. What fails is listed with its figure and, for peaks,
  noise and silences, the time in the file. Nothing is changed. The rules are the ones on ACX's audio requirements page,
  read on 9 and again on 20 December 2026, and the report says so and links to it. File names follow ACX's own pages:
  plain US letters and figures, with spaces, hyphens and underscores let through because ACX's example names have them.
  ACX gives no way to measure two things, so these are **our reading, dated 20 December 2026**, and the report says so:
  quiet is below -45 dB, and the peak is the highest sample. ACX recommends 1 to 5 seconds of room tone at each end and
  says it must not exceed 5; a file under 1 second is reported as short of the recommendation. Not checked: who narrates,
  what the credits and section headers say, one chapter to a file, and the cover. Tested on made-up recordings and the
  app's own export; **not yet proved by a real ACX submission**.

### Changed
- **The build is checked for updating from the last release.** On Windows, the last release's Setup is installed, then the new
  Setup over it, for one person and for everyone: same folder, old program replaced, settings kept, one entry in Add/Remove
  Programs, and the app starts. This runs only in CI.
- **A book's exported file names are plain ASCII in every language**, as ACX asks (standard US letters and figures): accents are
  folded (`Creditos iniciales`, `Horprobe`), apostrophes dropped (`Generique douverture`), other marks turned into a space, and
  a chapter name in letters with no plain form is numbered (`Chapter 4`). The names inside the files' tags keep their accents.
  The check for ACX finds the credits and the sample by name with the accents folded the same way.

### Fixed
- A microphone plugged into one input of an audio interface was recorded at half its level or less, because a mono take was
  the average of that input and the empty one. A mono take is now made from the input the sound is coming in on, and the
  meter, the check before a take and the take all use that same sound.
- A chosen microphone that was unplugged was silently replaced by the system's default. It now stays chosen, shows as not
  connected, and comes back by itself when it's plugged in again.
- The chosen microphone was forgotten when the app was closed.
- "Too quiet" was said of ordinary laptop microphones. The warning now starts below −42 dB instead of −30 dB.
- **A closed output can no longer upset an update check.** The update library writes its notes to the console, and when
  whatever started the app has gone away that write throws "write EPIPE". The library now gets a logger that never throws,
  as RT Markdown Reader's does, and the app's own update notes go through it too.
- **The Windows installer no longer fails on a running app.** Setup and the uninstaller say the app is open and offer Retry (which
  asks it to close) or Cancel; an app with a window is never closed by force. If the old uninstaller fails, Setup offers to
  install over it in place of an error code. Restart to update now quits the app first and starts the installer once it has
  quit, still never while recording or writing a file. The same fix as RT Markdown Reader's. It was written and tested in
  that app; **it has not been run over this app while it is open**.

## [1.5.1] - 2026-12-15

A fix for the looks. On 1.5.0, Crystal, Glass, Metallic and Solid finished only the top toolbar and the theme pop-up; the main
area, panels, cards, dialogs, list rows, buttons and menus got nothing, and the theme pop-up had a scroll box inside each group.
This release makes each look reach every surface and shows the themes as one plain wrapped list, as RT Markdown Reader does.

### In short
- **The looks now cover the whole window**, not only the top bar.
- **The theme list is one plain list**, easier to choose from.

### Fixed
- **The looks reach the whole window.** The shared theme finishes a part by its class name, and this app's cards, buttons in the
  panels, list rows and Preferences tabs had names of their own, so they got no finish. They now carry the suite's names
  (`popover`, `tb-btn`, `tab`, with `row-selected` for the chosen row under Crystal), set in this app's own `look-parts.js` and
  kept right as the screen changes. The shared theme files are untouched. The desk behind the panels stays the theme's own
  flat colour under every look, as it does in RT Markdown Reader.
- **The theme pop-up is one plain wrapped list**, with a heading and two columns of swatch-and-name buttons for each group and
  no scroll box inside another. The pop-up scrolls as a whole only when the window is too small. (Preferences already used
  RT Markdown Reader's list of themes, so it did not change.)
- **Glass over a colour of your own**: cards and dialogs stay solid when you choose a panel or desk colour, so their words stay
  readable.

### Changed
- **Preferences is in sections**, as RT Story Tracker's and RT Markdown Reader's are: *Appearance*, *Your colours*, *Toolbar*,
  *General* and *App Link* down the left, and one on show at a time, instead of one long list. The up and down arrow keys
  move between the sections and `Tab` goes into the one on show. `Esc` or a click outside the window closes it, and the window
  takes the size it needs, or the whole window when that is small, with the section scrolling by itself. The tabs are named
  and explained and are in all four languages. Customize Theme, and the settings the Help guides link to, open the section
  that holds them. Tested with the keyboard and a simulated pointer on all three systems; not tried with a real screen reader.

### Documentation
- **Store rules read at the source** (9 December 2026): the figures for ACX, Google Play Books, Apple Books, Voices by INaudio and Kobo, each with its address and what is still unconfirmed, in `docs/design/store-rules-read-2026-12-09.md`. Nothing in the app changed; the store checks are still planned for 1.6.0.

**Also in 1.5.1**
- **Preferences is in sections**, like RT Story Tracker's and RT Markdown Reader's: Appearance, Your colours, Toolbar, General and App Link.
- **Five more looks:** Neon Glow, Matte, Retro CRT, Holographic and Carbon (shared theme v0.6.0).

## [1.5.0] - 2026-12-11

Three things the suite needs before its apps can work together: App Link, the shared themes at their newest, and the one
update card. Tested on Windows, Mac and Linux by the automated tests, with made-up apps on the other end of App Link; **not
tried with a real RT Story Tracker**, and not on a Mac's Keychain or a Windows user's real key storage (the tests keep keys
without encryption, because CI's computers have none to ask). Store checks are not in this version: they are planned for 1.6.0.

### In short
- **App Link**, off until you turn it on: lets the other Recon Towers apps find this one.
- **The newest shared themes.**
- **One update notice** that looks the same in every app.

### Added
- **App Link**, off until you turn it on. The switch is in *Preferences*. While it is off nothing listens and no address is
  published; turning it on makes the app findable by the other Recon Towers apps on this computer, and turning it off stops it
  again and takes the file that said so away. An app that asks to link is shown by name and you answer in this app, each time:
  one yes never links silently, and *Not now* is what Enter chooses. Keys are kept in the system's encrypted storage and are
  never made where there is none. While it is off the app doesn't even ask the system's key storage (on a Mac, the Keychain). Preferences lists the apps found and the ones linked, with *Link* and *Unlink*. A link is
  kept by the app's id, so it survives an update of either app. This app sends and receives no documents over the link
  yet (that is planned for v1.7), and it takes no document kinds (decision 23 is still waiting for the owner).
- **Link all.** When another app's *Link all* starts this one with App Link off, it asks once, *Turn on App Link and link with
  RT Story Tracker?*, with *Turn on and link* and *Not now*. That click turns it on and answers that app's own request, once. The
  app is told it was started that way by the argument `--link-all=<the asking app's id>`. **RT Story Tracker doesn't pass it
  yet** (it starts apps with no arguments), so until it does, Link all can't switch App Link on in this app: it reports that
  this one didn't start or App Link is off, and the person turns the switch on here.
- **Crystal**, the suite's fourth look, cut and bright (recon-theme v0.5.0), in *Preferences*, the theme pop-up, *View → Look* and
  the command list. Colour-safe makes it blue.

### Changed
- **The shared themes are at v0.5.0.** Buttons now take a colour that stands apart from their bar in every theme and look,
  through the shared `buttons.css`, linked last. It covers the toolbar buttons, the dialogs' main buttons and the row of
  switches, which are every class this app shares with the suite. The many plain buttons inside panels have no such class and
  look as they did.
- **The update notice is the suite's.** The strip under the toolbar is replaced by the one card every Recon Towers app shows,
  at the bottom centre: *Version X is ready to install* with *Restart to update* and *Later*. *Later* hides it until the app
  is next started and leaves a dot on the Help button. A copy that can't replace itself (a Mac, the `.deb`, the portable file)
  shows *Version X is available* with *Open the download page* once *Check for Updates* has found one. If the app can't restart
  yet (recording, writing a file) the card says why. It never takes the keyboard.

### Fixed
- **Contrast under Crystal.** With Paper, Crystal and a custom accent, the active switch in a row of switches (for example the
  looks in Preferences) measured 2.95 to 1 because Crystal's sheen lay over it. The app now leaves the sheen off the lit
  switch when a custom accent is chosen, which keeps its words over 4.5 to 1. The contrast tests cover every theme and look.
  The same sheen is in the shared `crystal.css`, so it is being raised with the suite's themes.

## [1.4.0] - 2026-12-07

The first podcast release, and the first after 1.0.0 (there is no 1.1, 1.2 or 1.3): a show kept in episodes, each made
at one level with show notes, help on every control, a fuller tutorial, smart noise removal as an optional download, an app
that updates itself, and the suite's themes at their newest. It was tested on made-up sound and a pretend microphone. A
real microphone over two hours, and the microphone permission on a Mac, haven't been tried yet.

### Security
- **Two build tools updated**: `tar` 7.5.24 to 8.1.5, which `electron-builder` and `node-gyp` use, for the
  advisories on it, and `minimatch` 11.0.9 to 11.0.10. Neither is part of the app. The Linux packages, the package check
  and the packaged-app test pass with them, and the three systems' builds are checked on every push.

### Added
- **Smart noise removal**, an optional download: *Get smart noise removal…* in the Clean up panel says what
  it is (RNNoise, a small neural noise remover from Xiph.Org), how big it is (about 153 KB), its licence (BSD-3-Clause)
  and where it comes from, and downloads nothing until you press *Download*. The file is checked against a fixed size and
  sum before it is kept, and each time it is used, and runs on your computer. Then *Smart noise removal* is an effect
  with a *strength*, after the app's own noise reduction. Tested on made-up sound only: noise between tones came down by
  about 28 dB and the tones stayed. How it sounds on a real voice and room hasn't been judged. It is the only time the
  app asks the internet for anything but a new version of itself.
- **Shows and episodes**: *Podcast → New show…* makes a project that keeps your intro, outro, cover, details,
  room tone and recipes, and *New episode from show…* starts a new project with all of that in place and no chapters, and
  never changes the show. A show can name a recipe that each new recording in its episodes gets. The intro and outro are
  copied, never changed.
- **Episode loudness**: *Export the episode* joins the intro, the chapters and the outro into one MP3, FLAC or
  WAV and sets the level of the whole thing: Apple Podcasts' −16 LUFS with peaks under −1 dB, or −19 LUFS for mono, which
  is the usual custom and not Apple's rule. Tested on made-up tones with the app's own meter: within 0.5 LU of the target
  and peaks under the limit, in mono and stereo. Not tried in a podcast app.
- **Show notes**: a plain page with the title, the show, your words about the episode, and every chapter with
  the time it starts in the finished file, with *Copy the chapter times* and *Copy the show notes*. The page is also saved
  beside the exported episode.
- **Music under speech**: the intro's music can carry on under your first words and the outro's music start
  under your last, turned down by itself. *Fade the music under the voice* is set on the show, so each new episode starts
  with it, and can be changed in an episode: how many seconds under the voice, how quiet the music is there, and how long
  the fade takes. Only the music is turned down. It's off until you turn it on, and the chapter times follow your voice.
  Tested with made-up tones: the music reaches the set level under the voice, the voice is unchanged, and the whole
  episode is still brought to its level. How real music sounds under a real voice hasn't been judged.
- **Chapters, cover and notes inside the MP3**: an episode exported as MP3 carries its chapters (name, start
  and end), the cover, the show as the album, *Podcast* as the kind, and your notes as a comment, written as ID3v2
  chapter frames, so podcast apps that read chapters show them. WAV and FLAC files carry the title and tags but not the
  chapters. Read back with two programs we didn't write, a library (music-metadata) and FFmpeg's `ffprobe`; not tried in a
  podcast app. An MP3 holds up to 255 chapters.
- **A fuller tutorial**: the tour now has 14 steps instead of 5, on a practice book of three takes of made-up
  sound. It carries on from listening through editing (mark a loud burst, cut it out, undo it), cleaning up (hum
  removal, hearing it with and without, measuring the levels), chapters (make one and put a take in it) and the finished
  files (one take, then the book's files), and ends on recording your own take. It moves on as you do each thing, and
  *Help → Tutorial* makes the practice book new each time it starts from the beginning. Tested by keyboard on all
  three systems; the sound is made up, so it teaches the controls and says nothing about your voice or room.
- **Jump** (`J`) now leaves the keyboard on the waveform, so `I`, `O`, `Space` and the arrow keys work straight away.
- **16 more themes**, from the suite's shared theme file at `recon-theme` v0.4.0: Cyber, Obsidian, Slate,
  Plum, Ocean, Azure, Evergreen, Evergreen Soft, Crimson, Scarlet, Solar, Aero, Aero Sky, Blue/Orange and two made for
  colour blindness. The theme button, *Preferences* and *View → Theme* show them in groups, with a small sample of each
  one's colours, under names in English, Spanish, French and German. The ten from before look as they did, and a theme
  you saved stays chosen. On all three systems, real text over every theme and look passes WCAG AA (4.5:1), and over
  the 16 new themes it measures 4.7:1 or more. One of the ten falls just short of 4.7: on Windows, *Record* and *Play*
  in Sepia with Metallic measure 4.69, as they did in 1.0.0.
- **Updates itself**: the installed Windows app (the Setup file) and the Linux AppImage look for a newer
  release shortly after they start and every six hours, download it in the background and offer *Restart to update*; if
  you quit instead, it's installed then. It won't restart while you're recording or a file is being written, and a
  finished version is never updated to a pre-release. The Portable file, the `.deb` and a Mac stay with *Check for
  Updates* and a download link. Every check sends the same blank ID from every copy, not the random one the updating
  library would keep on your computer. Tested against a release served from the test computer, not yet against a real
  GitHub release. 1.0.0 can't update itself, so coming from it the next version is installed by hand once.
- **Explain it**: a small eye beside most labels and controls. Point at it or `Tab` to it, and a short box
  says in plain words what the control is and does, written for someone who has never used a recording studio. It
  stays while you're on it, goes about eight seconds after you've moved away, and `Esc` closes it without closing the
  dialog or clearing the selection behind it. Once you've gone on to another control with `Tab`, `Esc` also does its
  usual job there. On to begin with, and turned off or on in *Preferences* and *View*. In English, Spanish, French
  and German; the last three haven't been reviewed by a native speaker. A test fails if a control has no explanation.
  A screen reader gets the words as each eye's description, checked in the app's accessibility tree and not yet with a
  real screen reader.

## [1.0.0] - 2026-12-01

The first release. It is the first alpha, `0.1.0-alpha.1`, with nothing added: recording that can't lose a word, editing,
cleaning up, and a book in chapters. The builds are unsigned (decision 29). A real microphone over two hours, and the
microphone permission on a Mac, haven't been tried yet.

## [0.1.0-alpha.1] - 2026-11-30

The first alpha: a test build of v1.0 to v1.3 (record, edit, clean up, a book in chapters), unsigned, for the owner and a friend. It's a GitHub pre-release and isn't announced. Step zero, the proof of the hard parts, comes first below.

### Security
- **A build tool updated:** `minimatch` 11.0.9 under `electron-builder`, for a denial-of-service advisory
  (GHSA-g3hv-75wg-m249). It isn't part of the app.

### Added
- **Installers for the first alpha** (not released): `electron-builder`, set up as in RT Markdown Reader: a Windows
  installer and a portable file, Mac disk images for Apple silicon and Intel, and a Linux AppImage and `.deb`. The MP3
  encoder stays its own folder outside the app's archive, a Mac is told what the microphone is for, and the licence and
  notices go inside. The Mac builds are unsigned, sealed with an ad-hoc signature. The AppImage leaves out the system
  libraries electron-builder adds by default, because one of them is GPL-3.
- **Checks on the built app**, on all three systems in CI: the MP3 encoder's folder is there outside the archive,
  every file as published, with nothing GPL in the app; and the built copy records a few seconds from a pretend
  microphone, exports WAV and MP3, and quits. The first of these found that packaging had dropped the encoder's README
  and rewritten its `package.json`; both are now as published. Tests now remove their temporary folders.
- **The installed file and uninstalling.** Uninstalling on Windows removes this app's installed file, and no other
  app's; replacing the app with a newer one keeps it. On a Mac or Linux, where nothing runs at removal, a file left
  behind doesn't count once nothing is at its launch path. A Windows portable file now records the file you run, not
  the temporary folder it unpacks into, and a Mac app run from macOS's temporary copy of a download records nothing.
- **Check for Updates and early builds.** An alpha is now told about a newer alpha, or the finished version, which
  GitHub's "latest release" would have hidden. A finished version is still only told about finished ones. The window
  says the app doesn't update itself, and its button opens the list of releases.
- **A release workflow**, after RT Markdown Reader's, that only the owner starts. It runs the tests first, builds all
  three systems, says whether the Windows files are signed, checks and runs each built app, and attaches the files to a
  GitHub pre-release. It refuses any version that isn't an early one, so nothing can be published while the version is
  0.0.0. It hasn't been run.
- **v1.0, first slice** (not released): projects as ordinary folders, with every take named, dated and never written over;
  choosing the microphone, with a level meter and a warning before a take that's too quiet or clipping; recording with a
  live waveform, kept through a force-close or a full disk; listening back by keyboard; export to WAV, FLAC and constant
  bit rate MP3, where an MP3 is decoded, measured and its level matched to the take when there's room; and bringing in
  WAV, FLAC, MP3 and M4A. An end-to-end test drives the app by keyboard with a pretend microphone. Real microphones
  haven't been tested.
- **v1.0, second slice** (not released): the suite's look, with the shared themes, three looks, Colour-safe and Customize
  Theme; File, Edit, View, Take and Help menus and a command palette; Preferences with an adjustable toolbar; a Help
  Center, a tutorial with a practice take, About and Check for Updates; Spanish, French and German; and the suite's
    installed file. App Link is off. Self-update and removing the installed file wait for installers.
- **v1.1, edits** (not released): delete, cut, paste (to move) and trim as a list of edits that never touches the
  recording, with undo that lasts as long as the project; a short, adjustable fade at every cut; and playback, the
  waveform and finished files all following the edits.
- **v1.1, retakes and pauses** (not released): a key that marks a mistake while you record, with a to-do list
  afterwards; going back a sentence and carrying on; retakes that drop in with the old version one press away; room
  tone for gaps, covered noises and cuts; and finding long pauses to set them to a chosen length.
- **v1.2, effects** (not released): hum removal, click and pop removal, softer P and B thumps, EQ, compressor,
  de-esser and a limiter that also holds the peaks between samples, always in that order, on top of the recording, with
  before and after at any moment. All our own signal processing, tested on made-up sound.
- **v1.2, noise and loudness** (not released): noise reduction that learns the room from the recorded room tone;
  bringing a take to a loudness in LUFS or RMS with peaks held under a limit; and a table of RMS, LUFS, highest sample
  and quietest half second, without effects and with them. No AI and nothing to download.
- **v1.2, recipes** (not released): save the effect settings under a name and use them on one take or every take, each
  of which can undo it. The optional neural noise removal download isn't built.
- **v1.3, chapters** (not released): a book's chapters in order, each with its own takes, edits and effects, moved by
  dragging or by keyboard, with running times; chapter starts marked in a long recording, and splitting and joining
  that never copy it; and recipes used on every chapter.
- **v1.3, credits, sample and chapter files** (not released): opening and closing credits as their own sections, with
  reminders of what ACX asks you to say; a retail sample of five minutes or less; and a folder of numbered chapter files
  with room tone at both ends, tagged with the book's title, author, narrator and series. Single takes are tagged too.
- **v1.3, cover and audiobook file** (not released): a cover written, with the book's details, into every finished file;
  and one `.m4b` with chapters, cover and tags, made on Windows and Mac with the system's own AAC encoder. Linux says
  why it isn't offered there.
- **An icon of its own:** a studio microphone with a sound wave either side, on the suite's rounded tile in amber, orange and rose, drawn by hand, in place of the placeholder. A README banner in the same style as the other apps', made by `npm run banner`.
- Single-key shortcuts such as `R` and `M` now work while a checkbox has the focus.
- **The plan**: a roadmap from step zero to 1.18, the decisions the owner has made, and design pages for audio libraries and
  their licences, store rules, projects and recording safety, themes, and working with the other apps.
- **Crash-safe takes**: a take writer that flushes about once a second, splits long takes into parts, never overwrites a take
  and repairs a take after a crash.
- **Meters**: peak, RMS, noise floor, loudness and true peak, checked against FFmpeg and published test cases.
- **Waveform summaries** for very long recordings, run on a ten-hour take.
- **Step zero checks** for the MP3 encoder (LAME 3.100 as WebAssembly is the choice) and for transcript speed (ONNX
  Runtime's native engine against WebAssembly).
- **A recording test** to run on your own microphone, with a report that says whether any sound was dropped.
- **Tests and CI** on Windows, Mac and Linux.
