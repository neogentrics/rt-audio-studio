# Transcripts

The app can write out what is said in a recording, on your own computer. Nothing of yours is sent anywhere.

## The speech model
It needs one download first. There are two to choose from, both Whisper, made by OpenAI, under the Apache-2.0 licence, from huggingface.co:

- **Whisper (base)**, about 78 MB. The quicker one, and the default.
- **Whisper (small)**, about 250 MB. It makes somewhat fewer mistakes, but takes about two and a half times as long and needs about 4 GB of free memory while it writes. Close other large programs first on a computer with 8 GB or less. If it stops part way, use the standard one.

Open a recording, go to **Transcript**, pick the **Speech model**, choose **Get the speech model** and then **Download**. Each is downloaded and removed on its own: **Remove the speech model** takes off the one that is picked. To write a finished transcript out with the other one, pick it and choose **Write it out again**.

## Write it out
Choose the **Language**, or leave the app to find it, and press **Write it out**. Lines appear as it goes, each with its time. You can keep working meanwhile. **Stop** keeps what is written, and **Carry on** continues from there. Starting a recording stops it too.

It takes a while. A desktop computer may need a third of the recording's length, and a small or old laptop much longer.

## Read along
Press a word to hear from that word, or a line to hear it from its start. With the keyboard, Enter on a line does the same. If you cut the recording afterwards, the words you cut leave their lines, and the rest move with the sound.

A transcript written with version 1.11.1 or earlier has times for its lines only: choose **Write it out again** to get them for words. Sound added since, such as a retake, isn't written out until you choose **Write it out again**.

## Who said what
With a guest on the recording as a file of their own, each line starts with a name: the guest’s is the name of their track, and yours is what you type under **Your name in the transcript**. The app goes by whose file is louder at each word, so two voices at once, or one microphone picking up both people, can put a name wrong. Press the line and pick the right one under **Who said it**.

Write a recording out after its guests are in place. A transcript made earlier, or before 1.11.4, needs **Write it out again** to get names.

## Correct it
Press a word, type what was really said under the list, and press Enter or **Save the correction**. Press a line’s time to correct the whole line at once. Leave the box empty to take the word or line out. The recording isn’t changed.

**Write it out again** replaces your corrections, so it asks you to press twice.

## Save it
Choose **Save as** and then **Save as a file**:

- **Plain text**: the words, in paragraphs.
- **Subtitles (.srt)** and **Web subtitles (.vtt)**: the words with their times, for video players and podcast hosts.

The times are those of the recording itself. An exported episode with intro music in front starts its words later than that.

## Check it
A computer wrote it, and it makes mistakes, with names and unusual words most of all. Clean speech near the microphone does best. 
