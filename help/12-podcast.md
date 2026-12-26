# Shows and episodes

For a podcast. A **show** keeps what every episode shares, and a new **episode** starts with all of it in place. They're in the **Podcast** menu, and by name from `Ctrl+K`, with no project open or in a podcast. From anywhere, **File → New project** offers **Podcast**, which makes a show.

## Make a show
**New show…** makes a project that is a show. It opens with **The show** below the take, and a podcast's own words: **segments** where a book has chapters, and an intro and an outro. Nothing for audiobooks is on the screen. A segment is still written into the file as a chapter, which podcast apps can skip to.

- The intro and outro music are chosen on the **Edit** tab. See *Intro, outro and breaks* below.
- **Recipe for new recordings** is one of the recipes you saved under *Clean up*. Every new recording in an episode of this show gets it, as long as it can. Noise reduction needs room tone.
- The title, who it's by and the cover are under **The show** too, and under **The episode** in an episode.
- **Music under speech** is on the **Edit** tab too, in a show and in each episode. See below.

## Make an episode
**New episode from show…** asks for the show's folder, then for a name for the episode. The episode is a new project that starts with a copy of the show's intro, outro, room tone, recipes, cover and details, and the episode's name as its title. It has no segments yet: choose **New segment**, then record or bring in audio. The show itself is never changed.

## Intro, outro and breaks
On the **Edit** tab of a show or an episode, under **Intro, outro and breaks**.

- **Choose the intro…** and **Choose the outro…** pick audio files, such as your music. They are copied, never changed, and they take the place of the one there was. The old one stays in the list of takes.
- **Length in seconds** is how much of the music plays, from 10 to 30. Longer music is cut there and faded out. Empty plays all of it. Music you choose into an empty place starts at 20 seconds.
- **Add a break sound…** picks a short clip that plays between segments, fading in and out. It plays at every place two segments meet, and **Before** *a segment* lets one place use another sound, or **No break**. Where you split one reading in two, there is no break until you choose one.
- A new episode starts with the show’s intro, outro, break sounds and lengths.
- Music in another kind of file from your voice (another sample rate, or stereo against mono) is brought to match as the episode is written.

## Music under speech
Normally the intro plays, then your voice, then the outro, each on its own. Turn on **Fade the music under the voice** and the intro's music carries on under your first words, and the outro's music starts under your last, turned down by itself. Only the music is turned down. Your voice is never changed.

- **Seconds under the voice** is how long the music runs under the voice at each end. It can't be longer than the music, and the two ends together can't use up more than half of what's spoken, so it is shortened to fit.
- **Music level under the voice (dB)** is how quiet the music is while someone speaks. A bigger minus is quieter. −18 is a good start.
- **Fade length (seconds)** is how long the music takes to go down under your voice, and to fade out at the end of the intro or come up after your last words.

Set it on the show and every new episode starts with it, then change it in an episode if that one needs something else. It's off until you turn it on. The overlap makes the episode shorter by the time it shares, and the chapter times follow your voice: the first segment's chapter starts where your first words do, and the outro where your last words end. It's tested with made-up tones. How a real piece of music sounds under a real voice is for your ears to judge.

## Music behind the talking

Choose a music file under **Music behind the talking**, or take one of the sounds. It plays under the whole of the talking, from after the intro to before the outro, and repeats if it's shorter than the episode.

- While you speak it stays low. **Under your voice by** sets how low; it's measured against your voice, so a loud song doesn't drown it.
- When you pause for more than about a second and a half, it comes up a little, and goes down again before you carry on.
- Where two segments meet and no break sound is set, it comes right up for the break length (10 seconds if you haven't set one), then the next segment starts. Untick **Bring it up between segments** to run them straight on.
- During a break sound it steps out of the way.

It's mixed when the episode is exported. Your recordings aren't changed.

## Two versions: your music, and copyright-free music
A platform such as YouTube may claim music you use, even wrongly. So each music spot can also hold a **copyright-free** pick: under the intro, the outro, the break sounds and the music behind the talking, on the **Edit** tab. **Use it** in *Sounds* can put a sound straight into one of those places.

- Under **The episode**, **Music** chooses what goes in the file: **Your music**, **Copyright-free picks**, or **Both, as two files**.
- With **Both**, you choose a name for your version, and the other is saved beside it, ending *- copyright-free music*. Each has its own show notes, since its chapter times can differ.
- A spot with no copyright-free pick has **no music** in that version. Your usual music never stands in. The app names the spots that are silent.
- The pick uses the same lengths, fades and levels as your usual music.
- A new episode starts with the show’s picks.

The app can’t check who owns a piece of music, and no platform promises never to claim one. Put only music you know you may use in those places. The app’s own sounds are made by the app.

## Sounds

The app makes a few sounds itself: chords for an intro or outro, two quiet backgrounds, chimes and a bell. You can use them anywhere. **Listen** plays one, and **Use it** puts a copy in the project.

**Add one of mine…** keeps a copy of your own music or sound, so any episode can use it. **Take it out of my sounds** moves that copy aside; episodes that already use it keep theirs. Only use music you're allowed to use.

## The episode as one file
**The episode** has what you need to publish it:

- **What this episode is about** is kept with the episode, and goes at the top of the show notes.
- **Export the episode** joins the intro, every segment, the breaks between them and the outro into one file, and sets the loudness of the whole episode together. Choose MP3, FLAC or WAV.
- **Level:** Apple Podcasts asks for about −16 LUFS, give or take 1, with peaks no higher than −1 dB. That's the first choice. Apple says nothing about mono. **Mono: −19 LUFS** is the usual custom, 3 LU lower because a mono file plays from both sides at once. It's offered first when your recordings are mono. The peak limit is the same for both.
- The segments need the same sample rate and channels.

An MP3 is encoded after its level is set, and the app checks it afterwards and encodes once more if it came out off. Lossy files can still move peaks a little, which is why the limit is −1 dB and not 0. The level is measured by the app's own meter, checked against FFmpeg on a development computer, and hasn't been checked against a podcast app.

## Show notes
**The show notes page** is plain text: the title, the show, what you wrote, and each chapter with the time it starts in the finished file. The times are where the chapters really are in the exported file. **Copy the chapter times** copies just those lines, one to a line, for a podcast host. **Copy the show notes** copies the whole page. Exporting the episode also saves the page beside the file, named like it, ending *- Show notes.txt*.

It saves a **chapters file** beside the episode too, ending *.chapters.json*. That is the form podcast apps read: upload it to your podcast host if the host asks for one. It holds each chapter’s name and where it starts in the finished file.

## Chapters, cover and notes inside the MP3
An MP3 made with **Export the episode** carries more than the sound. Inside it are the chapters (each with its name and where it starts and ends), the cover, the show's name as the album, the title, the author, *Podcast* as the kind, and what you wrote about the episode as a comment. Podcast apps that read chapters show them. Chapters are the same ones as in the show notes, with the same times.

A WAV or FLAC file doesn't carry the chapters, only the title and the other tags, so use the show notes page for those. An MP3 holds up to 255 chapters; an episode with more says so before it starts. The chapters were checked with two programs that read MP3 chapters (a library, and FFmpeg's `ffprobe`), not yet in a podcast app.
