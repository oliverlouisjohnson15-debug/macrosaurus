# 56 · Add to home screen

The ask (2026-12-31): "a very clear add to home screen for anyone who has not yet done this. It's
essential people add to homescreen on both Android and Apple."

## What was wrong
1. The Home card that offered it was never rendered. Only a row in You did it.
2. That row was hidden in Chrome on iPhone, in Instagram's browser, in Samsung Internet and Firefox, and
   in Chrome whenever it hadn't offered its dialog.
3. The iPhone steps predated Safari 26, where Share sits behind •••.
4. A link opened from Gmail on Android counted as already installed (an `android-app://` referrer).
5. On an iPhone the home-screen app has its own storage, so it opened on sign-up, as if to a stranger.

## The model
1. On a phone or tablet only, once there is a plan. Never on a computer.
2. A full screen once a day until it's added. "Not now" holds it until tomorrow. It waits for setup's
   welcome, sheets and live sessions.
3. One line at the top of Home stays until it's added. It has no ✕.
4. The steps are for the browser in hand (`installWay`, `installSteps`). Android's own dialog is used
   when offered; said no to, the menu steps replace it.
5. Inside another app, the job is getting out to a real browser first.
6. "I've added it", or Android saying so, holds everything for 7 days and says what comes next. On an
   iPhone that is logging in once more, with the account named.
7. Opening it from the icon is the proof. It is saved on the account per kind of device
   (`onboarding.homeApp`), so a browser on that kind of phone stops asking.
8. A signed-out home-screen app on an iPhone opens on Log in, with Create account beside it.

Preview: `?demo&install=iphone-safari26` (also `iphone-safari`, `ipad-safari`, `iphone-ios-other`,
`iphone-inapp`, `android-prompt`, `android-chrome`, `android-samsung`, `android-firefox`, `android-inapp`).

Not checked on real phones: the wording of each browser's menu.

Sources: [MacRumors, Safari web apps](https://www.macrumors.com/how-to/save-safari-bookmark-web-app-iphone-home-screen/),
[gHacks, Chrome on iOS](https://www.ghacks.net/2023/07/17/google-chrome-for-ios-now-lets-you-add-web-apps-to-your-home-screen/),
[Android Authority](https://www.androidauthority.com/add-website-android-iphone-home-home-screen-3181682/).
