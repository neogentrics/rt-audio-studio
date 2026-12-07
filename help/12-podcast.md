# Shows and episodes

For a podcast. A **show** keeps what every episode shares, and a new **episode** starts with all of it in place. They're in the **Podcast** menu, and by name from `Ctrl+K`.

## Make a show
**New show…** makes a project that is a show. It opens like any project, with **The show** below the take:

- **Choose the intro…** and **Choose the outro…** pick audio files, such as your music. They are copied, never changed, and they take the place of the intro or outro there was. The old one stays in the list of takes.
- **Recipe for new recordings** is one of the recipes you saved under *Clean up*. Every new recording in an episode of this show gets it, as long as it can. Noise reduction needs room tone.
- The cover and the title, author, narrator and series are under **The book**, as for any project.

## Make an episode
**New episode from show…** asks for the show's folder, then for a name for the episode. The episode is a new project that starts with a copy of the show's intro, outro, room tone, recipes, cover and details, and the episode's name as its title. It has no chapters yet. Make them as you would for a book: **New chapter**, then record or bring in audio. The show itself is never changed.

## The episode as one file
**The episode** has what you need to publish it:

- **What this episode is about** is kept with the episode, and goes at the top of the show notes.
- **Export the episode** joins the intro, every chapter and the outro into one file, and sets the loudness of the whole episode together. Choose MP3, FLAC or WAV.
- **Level:** Apple Podcasts asks for about −16 LUFS, give or take 1, with peaks no higher than −1 dB. That's the first choice. Apple says nothing about mono. **Mono: −19 LUFS** is the usual custom, 3 LU lower because a mono file plays from both sides at once. It's offered first when your recordings are mono. The peak limit is the same for both.
- The intro, the chapters and the outro need the same sample rate and channels. Bring in music in the same kind of file as your voice.

An MP3 is encoded after its level is set, and the app checks it afterwards and encodes once more if it came out off. Lossy files can still move peaks a little, which is why the limit is −1 dB and not 0. The level is measured by the app's own meter, checked against FFmpeg on a development computer, and hasn't been checked against a podcast app.

## Show notes
**The show notes page** is plain text: the title, the show, what you wrote, and each chapter with the time it starts in the finished file. The times are where the chapters really are in the exported file. **Copy the chapter times** copies just those lines, one to a line, for a podcast host. **Copy the show notes** copies the whole page. Exporting the episode also saves the page beside the file, named like it, ending *- Show notes.txt*.

Chapter times don't go inside the MP3 yet, so podcast apps won't show chapters on their own.
