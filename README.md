# Pollen dot cloud code

Pollen sends a message as light. Text or a picture becomes a tumbling cloud of glowing particles on a screen. A camera films the cloud, and the page turns it back into the message. It does the same job as a QR code, but it moves, it carries far more, and it is made to look like a piece of art.

**Try it:** https://joseph-tsai415.github.io/pollen-dot-cloud/

## How to use it

1. Open the page on one device. In **Make**, type some text or choose a picture.
2. Open the page on a second device and go to **User**. The camera opens. Point it at the first screen.
3. When the four corner rings are found, the camera picture fades to an aiming cross. Squares fill in as the message arrives, and then the text or picture fades in.

**Scan** does the same job and also shows every reading, for testing. Press **Use live camera** there.

With one device only, press **Test on this device** in Scan. It reads the pattern through a simulated camera.

## How it works

- 8,000 particles form a lumpy cloud that tumbles one small step for each frame.
- For each step, the maker and the scanner pick the same 768 particles as data dots.
- **Position:** each data dot sits right, down, left or up of its spot. That is 2 bits a dot.
- **Colour:** each data dot is one of 4 colours you choose. That is 2 more bits a dot.
- Position and colour each carry their own packet in every frame.
- Reed-Solomon repair bytes fix wrong dots. The repair strength is a setting.
- A fountain code lets the scanner start at any moment and miss frames freely.
- Four ring anchors in the corners let the scanner find the pattern and undo camera tilt.
- Everything else is dust. It carries no data, so it is free to be art. There are three dust styles: Ink, Sketch and Stardust.

The **How it works** tab in the page explains every step, with the numbers.

## Speed

With position and colour both on and normal repair strength:

| Frames a second | Bytes a second |
| --- | --- |
| 8 | about 2,000 |
| 15 | about 3,750 |

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole page in one file. This is what the website serves. |
| `src/core.js` | The format: packets, repair bytes, the cloud, and the scanner. No page code. |
| `src/app.js` | The page: drawing the cloud, the controls, and the camera. |
| `src/page.src.html` | The layout, styles and help text. |
| `build.js` | Joins the three source files into `index.html`. |

To rebuild after a change:

```
node build.js
```

## Status

This is an experiment. It reads correctly through a simulated camera with tilt, blur, noise and colour cast. It has not been tuned on real camera footage yet, so expect glare, screen flicker and autofocus to cause trouble at first. The readings in the Scan tab show what the scanner sees.
