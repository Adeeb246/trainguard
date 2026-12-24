# Publishing TrainGuard on Google Play

Everything the store asks for is in this folder. The steps marked **You** need your own account, money or signature.

## 1. Before anything else

- **You: ask for the timetable.** The train times come from a volunteer's project that states no licence. Send [the message in timetable-permission.md](./timetable-permission.md) and wait for a yes. Without one, don't publish.
- **You: open a Play Console account.** It costs US$25 once. Google checks your ID, and that can take a few days.

## 2. Make the signing key, once

The key proves an update comes from you. Keep the file and its password somewhere safe, such as a password manager. Never put either in this repository or in a chat.

On your computer, with Java installed:

```bash
keytool -genkeypair -v -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000
```

Turn the file into text for the next step (`upload.txt` is as secret as the key, so delete it afterwards):

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("upload.jks")) > upload.txt
```

In this repository on GitHub, open Settings, then Secrets and variables, then Actions, and add four secrets:

| Secret | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | everything in `upload.txt` |
| `ANDROID_KEYSTORE_PASSWORD` | the keystore password you chose |
| `ANDROID_KEY_ALIAS` | `upload` |
| `ANDROID_KEY_PASSWORD` | the key password (the same one, if you pressed Enter) |

In Play Console, accept Play App Signing when it offers it. Google then keeps the final key, and a lost upload key can be replaced.

## 3. Build the file Play asks for

On GitHub, open Actions, choose **Build Play Store file**, and press **Run workflow**. When it finishes, download `TrainGuard-Play-Store`. The `.aab` inside is the file to upload. Each run gets a higher version code by itself.

## 4. Fill in the listing

- Text and form answers: [play-listing.md](./play-listing.md).
- Pictures: the `graphics` folder has the 1024 × 500 banner and the phone screenshots. The icon is `icons/icon-512.png`.
- Privacy policy: https://trainguard-cyan.vercel.app/privacy.html

## 5. Closed test

New personal accounts have to run a closed test before the public release.

1. Create a closed test in Play Console and upload the `.aab`.
2. **You: invite at least 12 people.** [tester-invite.md](./tester-invite.md) has a message to send. Invite 15 or more, because the count drops if someone leaves.
3. All 12 must stay opted in for 14 days in a row.
4. Then apply for production access. Play asks what testers said and what you changed, so keep notes.
