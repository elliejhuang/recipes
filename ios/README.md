# My Table for iPhone

A small native app that shows the live site full screen and handles what Safari does badly:

- **Listening:** Apple's on-device speech recognition, which doesn't cut out after a pause.
- **Speaking:** the app's own voice, so replies don't need a tap first and are heard with the Silent switch on. If the phone can't say one, voice mode shows why.
- **Apple Health:** reads your weight and recent activity into About me, if you turn it on. It never writes to Health.
- **Screen:** stays on while a recipe is open in cook mode.

`MyTable/bridge.js` stands in for the browser's speech and wake-lock APIs inside the app only, so Safari behaves exactly as before. Changes to the site show up in the app without reinstalling it.

## Put it on your iPhone (free)

1. **Sign in to Xcode.** Open Xcode, then **Xcode → Settings → Accounts → + → Apple ID**. A free account is enough.
2. **Plug in your iPhone** with a cable, unlock it, and tap **Trust** if it asks.
3. **Turn on Developer Mode** on the phone: **Settings → Privacy & Security → Developer Mode**. It restarts; unlock it and tap **Turn On**. Not listed? Keep the phone plugged in and open Xcode once.
4. **In Terminal, run** `bash ~/Developer/recipe-box/ios/install.sh`. If macOS asks for your Mac password, click **Always Allow**. The first time, it stops at the end because the phone doesn't trust you yet; that's expected.
5. **First time only, trust yourself:** on the phone, **Settings → General → VPN & Device Management**, tap your Apple ID, then **Trust**.
6. **Open My Table** from the Home Screen. In voice mode, allow the microphone and speech recognition.
7. **Every 7 days**, plug in and repeat step 4. Free-account apps stop opening after 7 days; your data stays on the website.

If the script stops, it says why and what to do.

The paid Apple Developer Program ($99/year) would make each install last a year. You don't need it. If `APP_PASSCODE` is set on Vercel, the app asks for it once and remembers it for a year.

## Files

| File | What it does |
| --- | --- |
| `install.sh` | Builds, installs and opens the app on your plugged-in iPhone |
| `MyTable/MyTableApp.swift` | App entry point and the site URL |
| `MyTable/WebShell.swift` | Full-screen web view, links to other sites open in Safari, offline page |
| `MyTable/NativeBridge.swift` | Speech recognition, speaking and screen-awake on the iPhone side |
| `MyTable/HealthReader.swift` | Reads weight, workouts, exercise minutes and steps from Apple Health |
| `MyTable/MyTable.entitlements` | Asks Apple for Health access when the app is signed |
| `MyTable/bridge.js` | Injected into the page; adds `readHealth`, replaces `SpeechRecognition`, `speechSynthesis`, `navigator.wakeLock` and `window.print`, and draws the strip behind the clock |

`tests/unit/ios-bridge.test.ts` checks that `bridge.js` keeps the shapes that `src/lib/voice/use-voice.ts` expects.
