# Cleaning up sound

Open a take, then switch effects on under **Clean up**. They never change the recording. Each change is saved with the take's edits, so `Ctrl+Z` undoes it, and **Remove every effect** gives back exactly what you had.

They always run in this order:

1. **Hum removal:** mains hum at 50 or 60 Hz, and its harmonics.
2. **Click and pop removal:** very short spikes, such as mouth clicks. Raise the sensitivity if some stay.
3. **Softer P and B thumps.**
4. **Noise reduction:** turns down the steady sound of your room. Record room tone first.
5. **Smart noise removal:** an optional download that takes out more kinds of noise (see below).
6. **Tone (EQ):** a rumble filter, low, middle and high.
7. **Compressor:** brings loud and soft closer together.
8. **De-esser:** softer S sounds.
9. **Loudness:** brings the whole take to a level you choose.
10. **Limiter:** keeps peaks under the level you choose.

## Noise reduction
It learns the room from your **room tone**, so record that with the same microphone, place and settings as your reading. Start gently: a large amount can make a voice sound hollow.

## Smart noise removal
For rooms that need more, such as a fan that changes speed, or traffic. It is a small program called RNNoise that runs on your computer, and it isn't in the app until you ask for it. Choose **Get smart noise removal…** in the Clean up panel. It says what it is, how big it is (about 153 KB), its licence (BSD-3-Clause) and where it comes from, and downloads nothing until you press **Download**. That is the only time the app asks the internet for anything but a new version of itself, and it sends nothing about you or your recordings. The app checks the file against a fixed size and sum before it keeps it, and again each time it uses it. **Remove it from this computer** deletes it.

Once it's here, switch on **Smart noise removal** and choose the **strength**: 100 is all of the cleaned sound, and less leaves some of the room, which can sound more natural. It works on one voice at a time and, like the other effects, never changes the recording. A take that uses it needs it on whichever computer exports it.

It has been tested only on made-up sound, which proves it works and lines up. How it sounds on your voice and room hasn't been judged, so listen first. Some voices come out a little thin.

## Loudness
Choose **LUFS** (usual for podcasts) or **RMS** (what audiobook stores often quote), the target, and the level peaks must stay under. The whole take is measured, so a long one takes a while. If the peaks leave no room to reach the target, the app says so.

**Measure the levels** shows RMS, LUFS, the highest sample and the quietest half second, without effects and with them. These readings aren't a promise that a store will accept the file. Peaks between samples are held under the limit but aren't shown.

## Before and after
Press `A`, or choose **Hear without effects**, at any moment, also while playing. It changes only what you hear: finished files keep the effects.

The waveform shows the sound before effects. These effects have been tested on made-up sound, so listen to your own result before you use it.

## Presets
Settings ready to use, at the top of the **Preset or recipe** list: a voice preset for the kind of project, **Laptop microphone**, **USB microphone** and **Call or interview**. The one suggested goes by the microphone's name. The app can't tell what a sound is, so choose **Call or interview** yourself. An audiobook's presets aim at -20 dB RMS with peaks under -3 dB, a podcast's at -16 LUFS. They reduce noise only when the room tone fits the take. Choose **Use the recipe on this take**, listen, and undo with `Ctrl+Z` if you don't like it.

## Recipes
Name your settings and choose **Save as a recipe**. **Use the recipe on this take**, or **on every take**, so a whole book sounds the same. Each take can undo it with `Ctrl+Z`. A take that can't use it, such as one recorded with other microphone settings from your room tone, is left alone and named. Noise reduction uses the project's latest room tone. Deleting a recipe takes two presses and can't be undone.
