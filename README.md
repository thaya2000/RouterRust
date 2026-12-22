<div align="center">

<br>

<img src="src-tauri/icons/128x128.png" width="88" alt="RouterRust icon">

# RouterRust

Your 4G home router, in a calm Windows app.

[**Download for Windows**](https://github.com/thaya2000/RouterRust/releases/latest/download/routerrust.exe)

[![Latest release](https://img.shields.io/github/v/release/thaya2000/RouterRust?style=flat-square&color=0f8a62&label=release)](https://github.com/thaya2000/RouterRust/releases/latest)
![Windows 10 and 11](https://img.shields.io/badge/Windows-10%20%7C%2011-0f8a62?style=flat-square)
![Built with Tauri](https://img.shields.io/badge/built%20with-Tauri-0f8a62?style=flat-square)

<br>

<img src="docs/overview.png" width="880" alt="RouterRust overview screen with live speed graph and signal readings">

</div>

<br>

<table>
<tr>
<td width="33%" valign="top" align="center">

**Monitor**

Signal, live speed,<br>monthly data and<br>a built-in speed test

</td>
<td width="33%" valign="top" align="center">

**Manage**

Wi-Fi, connected devices,<br>messages and<br>mobile settings

</td>
<td width="33%" valign="top" align="center">

**Protect**

Device blocking,<br>family offline hours<br>and website rules

</td>
</tr>
</table>

<p align="center"><a href="FEATURES.md">See every feature</a></p>

## Get started

1. Connect your PC to your router.
2. Download and open `routerrust.exe`.
3. Sign in with your router's own username and password.

> [!NOTE]
> The app is not code signed. If Windows warns you, press **More info**, then **Run anyway**.

## Good to know

- Made for a Dialog 4G router with a ZTE-style web page at `192.168.8.1`. Other models may not work.
- The guest network connects but may have no internet. Offline hours may not block the internet.
- Your password goes to your router. It is saved on your PC only if you choose **Remember me**.
- The speed test uses Cloudflare's servers and about 30 MB of data per run.

<details>
<summary><b>Build from source</b></summary>

<br>

You need [Node.js](https://nodejs.org) and [Rust](https://rustup.rs).

```sh
npm install
npm run mock     # fake router on 127.0.0.1:8088, sign in as admin / admin-test
npm run app      # development app (only debug builds may connect to 127.0.0.1)
npm test         # Rust tests against the fake router
npm run dist     # Windows installer
```

</details>

<br>

<div align="center">
<sub>Router handling is ported from <a href="https://github.com/PramithaMJ/RouterDeck">RouterDeck</a> by Pramitha Jayasooriya (<a href="THIRD-PARTY-RouterDeck-LICENSE">MIT</a>).<br>A personal project, not made or endorsed by Dialog or ZTE.</sub>
</div>
