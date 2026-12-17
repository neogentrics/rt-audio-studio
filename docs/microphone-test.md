# Testing microphones by hand

The automated tests use pretend devices. These checks need real ones. About ten minutes.

## Before you start

- Note the app's version (About), the macOS or Windows version, and each microphone's model.
- On a Mac, **System Settings, Privacy & Security, Microphone** must have RT Audio Studio switched on.
- Close other apps that use the microphone (Discord, Zoom) for the first run of each device. If something fails, try once more
  with them open and say which it was.

## Focusrite Scarlett (do this one first)

On the interface: the gain ring is green while you talk (red is too loud), 48V is on for a condenser microphone, note whether
Direct Monitor is on, and note which socket the microphone is in (on a Solo the XLR socket is normally input 1).

1. Open a project. Choose the Scarlett under **Microphone**, Channels **Mono**, Input **Automatic**.
2. Talk. The meter should move as much as it does in other apps, and the line under it should say how many inputs there are
   and which one is being recorded.
3. Press **Test this microphone** and keep talking for about half a minute. Press **Copy the results** and send them, whether
   it looked right or not.
4. Record ten seconds of talking and play it back. Is it the Scarlett, at a normal level, in both ears?
5. Try Input **Input 1**, **Input 2** and **Both mixed**. Say which of them hear you.
6. If any step is wrong, press **Copy input details** while talking and send that too.

## USB microphone

1. Choose it, talk, record ten seconds, play it back.
2. Unplug it while recording. The take should stop and keep what was said, the app should say the microphone isn't connected,
   and it must not carry on with the built-in one.
3. Plug it back in. It should come back by itself, still chosen.
4. Quit the app, open it again. It should still be the chosen microphone.

## AirPods or another Bluetooth headset

1. Connect them with the app already open. They should appear under **Microphone** without a restart.
2. Choose them, talk, record ten seconds. A sample rate of 16 or 24 kHz with "This is phone quality" is expected.
3. Put them in their case while recording. Same as unplugging a USB microphone.

## Built-in microphone

1. Choose it, or **System default**. Talk at a normal level from a normal distance.
2. Record should not call it too quiet. Record ten seconds and play it back.

## Permission

1. Switch RT Audio Studio off under Privacy & Security, Microphone, and open the app again. It should say the system refused
   the microphone and where to allow it. Switch it back on.
