# 52 · The smart camera

**Status: built.** The ask: "is there anything better this button could do?" The middle button said
"Snap a photo" and opened a barcode scanner.

## The model

1. One viewfinder, no modes. A barcode seen twice running reads itself and is free.
2. The shutter is for everything else. One photo is one AI call: the meal prompt plus `SNAP_LABEL_RULE`,
   and the reply says whether it saw food or a label (`isLabelRead`). A label never costs two logs.
3. The camera never waits for the barcode reader. If the reader can't load, photos still work.
4. A photo is never lost. If the read fails or finds nothing, it opens in Estimate with the photo kept.
5. The cost is on the screen: free logs left, and that barcodes are free. At none left the shutter
   offers Premium and barcodes carry on.
6. Search and Upload are one tap away.
7. Hold to talk stays. Letting go having said nothing opens the camera. A tip says so, once.

8. The buddy says what is going on in one line, and that line is the only instruction.
9. While it reads, the picture holds still and you can cancel. A late answer is dropped. A cancelled
   photo has still been sent, so it may still use a log.

10. A barcode you have saved figures for opens at once, with no signal needed.
11. A lookup gets 8 seconds. After that: "Try again" or "Scan the label".
12. An unknown barcode keeps the camera open and asks for the label. The label's figures are saved under
    that barcode, for you only, so the next scan is instant. Figures the AI estimated are not saved.
13. 2x zoom shows on the smart, barcode and label cameras where the lens has it. A found barcode buzzes
    where the browser allows it (Android).

## One screen for every camera

Canvas: "Macrosaurus camera" (private to the owner). `CameraScreen` replaces four separate black screens:

| Camera | Frame | Left | Right |
|---|---|---|---|
| Smart (middle button) | full | Upload | Search |
| Barcode | wide | Scan label | Search |
| Label | tall | Upload | |
| Meal, plate arrived, fridge | full | Upload | |

Not covered: the gym machine photo and the talk box's photo button use the phone's own camera.

Rejected: a menu of scan, photo, search and talk. It adds a tap to every log.

The app shortcut and the search field's barcode button still open the plain barcode scanner.

Not checked here: the label-or-meal answer from the live model. Tests stand in for the reply.
