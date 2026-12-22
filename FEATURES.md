# Router features vs RouterRust

Checked 2026-12-22 against the router's own page files (not signed in, so the router may hide some of these).
✅ in the app · 🟡 partly · ❌ not in the app.
"In the app" means built and tried on a test router, not necessarily on yours.

## Home
| Feature | App | Note |
|---|---|---|
| Connection status, data on/off | ✅ | |
| Signal, speeds, monthly data | ✅ | |
| Firmware version, internet address | ✅ | |
| IMEI, IMSI, cell ID, hardware version, memory, CPU | ❌ | Technical details |

## Quick setting
| Feature | App | Note |
|---|---|---|
| Wi-Fi name and password | ✅ | |
| APN setup | ✅ | On the Internet page |
| Wi-Fi security type, hide network | ✅ | On the Wi-Fi page |

## Device setting and Wi-Fi
| Feature | App | Note |
|---|---|---|
| Connected devices, block, allow only known | ✅ | |
| Guest network | 🟡 | App can set it up; you reported it has no internet |
| Parental control (kids devices, offline hours, allowed sites) | ✅ | Family page |
| Channel | ✅ | Band, bandwidth and country are left alone |
| WPS push button | ✅ | |

## Messages and phonebook
| Feature | App | Note |
|---|---|---|
| Read, send, delete SMS | ✅ | |
| Drafts, SMS settings, SIM messages | ❌ | |
| Phonebook | ❌ | |

## Internet (mobile)
| Feature | App | Note |
|---|---|---|
| Network type (4G/3G/auto) | ✅ | |
| Data limit warning | ✅ | |
| APN profiles | ✅ | |
| Choose network manually | ❌ | |
| Lock band or frequency | ❌ | |
| USSD codes | ✅ | |

## Firewall and advanced
| Feature | App | Note |
|---|---|---|
| Block websites (URL filter) | ✅ | |
| Port forwarding | ✅ | |
| UPnP, DMZ | ✅ | |
| Port filter, port map | ❌ | |
| Router address and DHCP | ❌ | |
| DDNS, TR-069 | ❌ | TR-069 is for the provider |

## System
| Feature | App | Note |
|---|---|---|
| Change router password | ✅ | |
| Restart | ✅ | |
| Change username | ❌ | |
| Firmware update | ❌ | |
| Factory reset, backup/restore | ❌ | |
| Time, logs, SIM PIN | ❌ | |

## Extra in RouterRust
Ping, speed test, Wi-Fi QR code, light/dark themes, Windows Hello sign-in.
All of these are in the app built on 2026-12-22.
