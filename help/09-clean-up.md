# Cleaning up sound

Open a take, then switch effects on under **Clean up**. They never change the recording. Each change is saved with the take's edits, so `Ctrl+Z` undoes it, and **Remove every effect** gives back exactly what you had.

They always run in this order:

1. **Hum removal:** mains hum at 50 or 60 Hz, and its harmonics.
2. **Click and pop removal:** very short spikes, such as mouth clicks. Raise the sensitivity if some stay.
3. **Softer P and B thumps.**
4. **Noise reduction:** turns down the steady sound of your room. Record room tone first.
5. **Tone (EQ):** a rumble filter, low, middle and high.
6. **Compressor:** brings loud and soft closer together.
7. **De-esser:** softer S sounds.
8. **Loudness:** brings the whole take to a level you choose.
9. **Limiter:** keeps peaks under the level you choose.

## Noise reduction
It learns the room from your **room tone**, so record that with the same microphone, place and settings as your reading. Start gently: a large amount can make a voice sound hollow.

## Loudness
Choose **LUFS** (usual for podcasts) or **RMS** (what audiobook stores often quote), the target, and the level peaks must stay under. The whole take is measured, so a long one takes a while. If the peaks leave no room to reach the target, the app says so.

**Measure the levels** shows RMS, LUFS, the highest sample and the quietest half second, without effects and with them. These readings aren't a promise that a store will accept the file. Peaks between samples are held under the limit but aren't shown.

## Before and after
Press `A`, or choose **Hear without effects**, at any moment, also while playing. It changes only what you hear: finished files keep the effects.

The waveform shows the sound before effects. These effects have been tested on made-up sound, so listen to your own result before you use it.

## Recipes
Name your settings and choose **Save as a recipe**. **Use the recipe on this take**, or **on every take**, so a whole book sounds the same. Each take can undo it with `Ctrl+Z`. A take that can't use it, such as one recorded with other microphone settings from your room tone, is left alone and named. Noise reduction uses the project's latest room tone. Deleting a recipe takes two presses and can't be undone.
