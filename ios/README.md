# My Table for iPhone

A small native app that shows the live site full screen and handles what Safari does badly:

- **Listening:** Apple's on-device speech recognition, which doesn't cut out after a pause.
- **Speaking:** the app's own voice, so replies don't need a tap first and always come out of the speaker.
- **Screen:** stays on while a recipe is open in cook mode.

The site's code doesn't change. `MyTable/bridge.js` stands in for the browser's speech and wake-lock APIs inside the app only, so Safari behaves exactly as before. Changes to the site show up in the app without reinstalling it.

## Put it on your iPhone (free)

You do this once, then the reinstall every 7 days.

1. **Sign in.** Open Xcode, go to **Settings → Accounts**, click **+**, choose **Apple ID** and sign in. A free account is enough.
2. **Open the project.** Open `ios/MyTable.xcodeproj` in Xcode.
3. **Pick your team.** Click **MyTable** in the left sidebar, then the **MyTable** target, then **Signing & Capabilities**. Set **Team** to your name (Personal Team). If Xcode says the bundle identifier is taken, change `com.elliejhuang.mytable` to anything unique, such as `com.elliejhuang.mytable2`.
4. **Connect the phone** with a cable, unlock it, and tap **Trust** if it asks. Choose your iPhone in the device menu at the top of Xcode.
5. **Turn on Developer Mode** on the phone: **Settings → Privacy & Security → Developer Mode**, then restart when asked. The setting only appears after step 4.
6. **Run.** Press **⌘R** in Xcode.
7. **Trust yourself as a developer.** The first launch is blocked. On the phone, go to **Settings → General → VPN & Device Management**, tap your Apple ID, then **Trust**. Open **My Table** from the Home Screen.
8. **Passcode:** if `APP_PASSCODE` is set on Vercel, the app asks for it once and remembers it for a year. If it isn't set, the app opens straight to your week.

The first time you use voice mode, allow the microphone and speech recognition.

## Every 7 days

Apps installed with a free account stop opening after 7 days. Plug in the phone, open the project and press **⌘R**. Your data lives on the website, so nothing is lost. A good time to do this is Sunday, when you plan the week.

The paid Apple Developer Program ($99/year) would extend each install to a year. You don't need it.

## Files

| File | What it does |
| --- | --- |
| `MyTable/MyTableApp.swift` | App entry point and the site URL |
| `MyTable/WebShell.swift` | Full-screen web view, links to other sites open in Safari, offline page |
| `MyTable/NativeBridge.swift` | Speech recognition, speaking and screen-awake on the iPhone side |
| `MyTable/bridge.js` | Injected into the page; replaces `SpeechRecognition`, `speechSynthesis` and `navigator.wakeLock` |

`tests/unit/ios-bridge.test.ts` checks that `bridge.js` keeps the shapes that `src/lib/voice/use-voice.ts` expects.
