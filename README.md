<div align="center">

<img src="src-tauri/icons/128x128.png" width="96" alt="RouterRust icon">

# RouterRust

### Your 4G home router, in a calm and beautiful Windows app

[![Latest release](https://img.shields.io/github/v/release/thaya2000/RouterRust?style=flat-square&color=0f8a62&label=release)](https://github.com/thaya2000/RouterRust/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0f8a62?style=flat-square)
![Tauri](https://img.shields.io/badge/Tauri-2-0f8a62?style=flat-square&logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-backend-0f8a62?style=flat-square&logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-19-0f8a62?style=flat-square&logo=react&logoColor=white)

### [⬇ Download for Windows](https://github.com/thaya2000/RouterRust/releases/latest/download/routerrust.exe)

[Features](#-features) &nbsp;&nbsp; [Screens](#-screens) &nbsp;&nbsp; [Get started](#-get-started) &nbsp;&nbsp; [Privacy](#-privacy) &nbsp;&nbsp; [Build](#-build-from-source)

<br>

<img src="docs/overview.png" width="900" alt="Overview screen with connection path, live speed graph and signal readings">

</div>

<br>

## ✨ Features

<table>
<tr>
<td width="50%" valign="top">

**📊 Live overview**<br>
Signal, live speed, monthly data, mobile data switch, restart and ping.

</td>
<td width="50%" valign="top">

**⚡ Speed test**<br>
Download, upload, ping and jitter, with peak and lowest speeds.

</td>
</tr>
<tr>
<td valign="top">

**📶 Wi-Fi**<br>
QR code sharing, name and password, security type, hidden network, channel and WPS.

</td>
<td valign="top">

**💻 Devices**<br>
See who is connected, block a device, or allow only the ones you know.

</td>
</tr>
<tr>
<td valign="top">

**🌐 Internet and security**<br>
Network type, data limit, APN, USSD, blocked websites, port forwarding, UPnP and DMZ.

</td>
<td valign="top">

**👨‍👩‍👧 Family**<br>
Children's devices, offline hours and allowed websites.

</td>
</tr>
<tr>
<td valign="top">

**💬 Messages**<br>
Read, send and delete SMS.

</td>
<td valign="top">

**🎨 Comfort**<br>
Light and dark themes, accent colours and Windows Hello sign-in.

</td>
</tr>
</table>

The complete list, including what is not there yet, is in [FEATURES.md](FEATURES.md).

## 🖼 Screens

<table>
<tr>
<td width="50%"><img src="docs/speed.png" alt="Speed test screen"><p align="center"><b>Speed test</b></p></td>
<td width="50%"><img src="docs/wifi.png" alt="Wi-Fi screen with QR code"><p align="center"><b>Wi-Fi</b></p></td>
</tr>
<tr>
<td><img src="docs/devices.png" alt="Devices table"><p align="center"><b>Devices</b></p></td>
<td><img src="docs/family.png" alt="Weekly offline hours"><p align="center"><b>Family</b></p></td>
</tr>
</table>

<sub>All screenshots use made-up data.</sub>

## 🚀 Get started

1. Connect your PC to your router.
2. [Download](https://github.com/thaya2000/RouterRust/releases/latest/download/routerrust.exe) and open `routerrust.exe`.
3. Sign in with your router's own username and password.

> [!NOTE]
> The app is not code signed. If Windows warns you, press **More info**, then **Run anyway**.

> [!IMPORTANT]
> It was made for a Dialog 4G router with a ZTE-style (goform) web page at `192.168.8.1`. Other models may not work.

### Known problems

- The guest network connects but may have no internet.
- Offline hours may not block the internet.

## 🔒 Privacy

- Your password is sent to your router.
- It is saved only if you choose **Remember me**, and then Windows stores it on your PC.
- The speed test uses Cloudflare's servers and about 30 MB of data per run.

## 🛠 Build from source

You need [Node.js](https://nodejs.org) and [Rust](https://rustup.rs).

```sh
npm install
npm run mock     # fake router on 127.0.0.1:8088, sign in as admin / admin-test
npm run app      # development app (only debug builds may connect to 127.0.0.1)
npm test         # Rust tests against the fake router
npm run dist     # Windows installer
```

## 🙏 Credits

Router handling is ported from [RouterDeck](https://github.com/PramithaMJ/RouterDeck) by Pramitha Jayasooriya (MIT). See [the licence](THIRD-PARTY-RouterDeck-LICENSE).

<br>

<div align="center">
<sub>A personal project, not made or endorsed by Dialog or ZTE.</sub>
</div>
