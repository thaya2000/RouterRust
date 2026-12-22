<div align="center">

<img src="src-tauri/icons/128x128.png" width="80" alt="RouterRust icon">

# RouterRust

**Your 4G home router in a calm Windows app.**

[**Download for Windows**](https://github.com/thaya2000/RouterRust/releases/latest/download/routerrust.exe)

<img src="docs/overview.png" width="860" alt="RouterRust overview screen with live speed graph and signal readings">

</div>

## What it does

| Area | Features |
| --- | --- |
| Overview | Connection status, signal, live speed, monthly data, mobile data switch, restart, ping |
| Speed test | Download, upload, ping and jitter |
| Devices and Wi-Fi | Block devices, QR code, name and password, security type, hidden network, channel, WPS |
| Internet and security | Network type, data limit, APN, USSD, blocked websites, port forwarding, UPnP, DMZ |
| Family | Children's devices, offline hours, allowed websites |
| Messages and system | SMS, password change, themes, Windows Hello sign-in |

The full list, including what is missing, is in [FEATURES.md](FEATURES.md).

## Use it

1. Connect your PC to your router.
2. Download and open `routerrust.exe`. The app is not signed, so if Windows warns you, press **More info**, then **Run anyway**.
3. Sign in with your router's own username and password.

It was made for a Dialog 4G router (ZTE-style "goform" web page) at `192.168.8.1`. Other models may not work.

## Known problems

- The guest network connects but may have no internet.
- Offline hours may not block the internet.

## Privacy

Your password goes to your router. It is saved only if you choose **Remember me**, and then it is stored by Windows on your PC. The speed test uses Cloudflare's servers and about 30 MB of data per run.

## Build it yourself

You need [Node.js](https://nodejs.org) and [Rust](https://rustup.rs).

```sh
npm install
npm run mock     # fake router on 127.0.0.1:8088, sign in as admin / admin-test
npm run app      # development app (only debug builds may connect to 127.0.0.1)
npm test         # Rust tests against the fake router
npm run dist     # Windows installer
```

## Credits

Router handling is ported from [RouterDeck](https://github.com/PramithaMJ/RouterDeck) (MIT, (c) Pramitha Jayasooriya). See [the licence](THIRD-PARTY-RouterDeck-LICENSE).

A personal project, not made or endorsed by Dialog or ZTE.
